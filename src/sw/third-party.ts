/// <reference lib="webworker" />
/* ==========================================================================
 * third-party.ts —— 第三方资源拦截（隐私保护）
 *
 * 控制面板的 blockThirdParty 偏好开启后，所有跨源（非本站 origin）请求都在
 * SW 里直接拦下，不再泄漏给第三方。拦截响应按请求类型返回安全的占位符：
 *   - image        → 内联 SVG「Resource blocked」占位图
 *   - document/... → 简洁 HTML 占位页
 *   - script/worker/style → 空脚本 / 空样式
 *   - empty (fetch) / manifest → JSON 占位
 *   - 其它（font/audio/video/...）→ 空 204
 *
 * 顶层导航（点击外链）不属于第三方子资源，放行；本站自有 CDN 源与
 * THIRD_PARTY_ALLOW 白名单内的源同样放行。
 * ========================================================================== */

import { thirdPartyEntryMatches } from "../types/prefs";
import { isSiteCdnOrigin } from "./cdn";
import { THIRD_PARTY_BLOCK_ALLOW, THIRD_PARTY_BLOCK_ENABLED } from "./config";
import { mark, metaGetJSON, metaPutJSON, ORIGIN } from "./core";
import { prefs } from "./prefs";
import { noteThirdPartyBlock } from "./security";

/** 占位 SVG：声明式、无脚本、无外部引用，可安全用作 <img> 响应 */
export const THIRD_PARTY_BLOCKED_IMAGE: string = [
	'<svg xmlns="http://www.w3.org/2000/svg" width="360" height="200" viewBox="0 0 360 200" role="img" aria-label="Resource blocked">',
	'<rect width="360" height="200" rx="16" fill="#111827"/>',
	'<rect x="0.5" y="0.5" width="359" height="199" rx="15.5" fill="none" stroke="#374151"/>',
	'<g fill="none" stroke="#9ca3af" stroke-width="4" stroke-linecap="round" stroke-linejoin="round">',
	'<rect x="162" y="84" width="36" height="28" rx="6"/>',
	'<path d="M170 84v-7a10 10 0 0 1 20 0v7"/>',
	"</g>",
	'<text x="180" y="140" text-anchor="middle" font-family="system-ui,-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif" font-size="17" font-weight="600" fill="#e5e7eb">Resource blocked</text>',
	'<text x="180" y="163" text-anchor="middle" font-family="system-ui,-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif" font-size="12" fill="#9ca3af">Third-party request intercepted</text>',
	"</svg>",
].join("");

const BLOCKED_HTML: string =
	'<!doctype html><html lang="en"><head><meta charset="utf-8">' +
	'<meta name="viewport" content="width=device-width,initial-scale=1">' +
	"<title>Resource blocked</title><style>" +
	"html,body{height:100%;margin:0}body{display:flex;align-items:center;justify-content:center;" +
	"background:#111827;color:#e5e7eb;font:600 16px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;text-align:center}" +
	"div{padding:24px}small{display:block;margin-top:6px;color:#9ca3af;font-weight:400;font-size:12px}" +
	"</style></head><body><div>Resource blocked<small>Third-party request intercepted</small></div></body></html>";

const BLOCKED_JS: string = "/* third-party resource blocked */\n";
const BLOCKED_CSS: string = "/* third-party resource blocked */\n";
const BLOCKED_JSON: string =
	'{"blocked":true,"reason":"third-party","placeholder":true}\n';

const ORIGIN_ALLOW = new Set<string>();
const HOST_ALLOW: string[] = [];
const HOST_SUFFIX_ALLOW: string[] = [];

for (const raw of THIRD_PARTY_BLOCK_ALLOW) {
	const value = String(raw).trim().toLowerCase();
	if (!value) continue;
	if (value.startsWith("*.")) HOST_SUFFIX_ALLOW.push(value.slice(1));
	else if (/^[a-z][a-z\d+.-]*:\/\//i.test(value)) {
		try {
			ORIGIN_ALLOW.add(new URL(value).origin);
		} catch {
			/* 忽略无效配置 */
		}
	} else {
		HOST_ALLOW.push(value.replace(/:\d+$/, ""));
	}
}

/** 用户显式放行的第三方 host / origin（不含本站 CDN，后者在 cdn 模块判定） */
export function isThirdPartyAllowed(url: URL): boolean {
	if (ORIGIN_ALLOW.has(url.origin)) return true;
	const host = url.hostname.toLowerCase();
	if (HOST_ALLOW.indexOf(host) >= 0) return true;
	if (HOST_SUFFIX_ALLOW.some((suffix) => host.endsWith(suffix))) return true;
	const allow = prefs.thirdPartyAllow;
	for (let i = 0; i < allow.length; i++) {
		if (thirdPartyEntryMatches(allow[i], url)) return true;
	}
	return false;
}

/** 拦截记录的 host 列表（meta 缓存持久化） */
const HOSTS_KEY = "/__third_party_hosts__.json";
const HOSTS_LIMIT = 100;

export interface BlockedThirdPartyHost {
	host: string;
	count: number;
	lastSeen: number;
}

let blockedHosts: Record<string, { count: number; lastSeen: number }> | null =
	null;
let blockedHostsLoading: Promise<
	Record<string, { count: number; lastSeen: number }>
> | null = null;
let persistTimer: ReturnType<typeof setTimeout> | null = null;

async function loadBlockedHosts(): Promise<
	Record<string, { count: number; lastSeen: number }>
> {
	if (blockedHosts) return blockedHosts;
	if (!blockedHostsLoading) {
		blockedHostsLoading = metaGetJSON<Record<string, unknown>>(HOSTS_KEY)
			.then((raw) => {
				const out: Record<string, { count: number; lastSeen: number }> = {};
				if (raw && typeof raw === "object") {
					for (const key of Object.keys(raw)) {
						const item = raw[key] as { count?: unknown; lastSeen?: unknown };
						const host = key.trim().toLowerCase();
						if (!host || !item || typeof item !== "object") continue;
						const count = Number(item.count);
						const lastSeen = Number(item.lastSeen);
						out[host] = {
							count: Number.isFinite(count) && count > 0 ? count : 1,
							lastSeen: Number.isFinite(lastSeen) ? lastSeen : 0,
						};
					}
				}
				blockedHosts = out;
				return out;
			})
			.catch(() => {
				blockedHosts = {};
				return blockedHosts;
			})
			.finally(() => {
				blockedHostsLoading = null;
			});
	}
	return blockedHostsLoading;
}

function trimBlockedHosts(
	hosts: Record<string, { count: number; lastSeen: number }>,
): void {
	const keys = Object.keys(hosts);
	if (keys.length <= HOSTS_LIMIT) return;
	keys.sort((a, b) => hosts[b].lastSeen - hosts[a].lastSeen);
	for (const key of keys.slice(HOSTS_LIMIT)) delete hosts[key];
}

async function persistBlockedHosts(): Promise<void> {
	if (!blockedHosts) return;
	trimBlockedHosts(blockedHosts);
	await metaPutJSON(HOSTS_KEY, blockedHosts);
}

/** 记录被拦截 URL 的 host（供控制面板展示，默认不启用） */
export async function recordBlockedHost(host: string): Promise<void> {
	const key = host.trim().toLowerCase();
	if (!key) return;
	const hosts = await loadBlockedHosts();
	const prev = hosts[key];
	hosts[key] = {
		count: (prev?.count || 0) + 1,
		lastSeen: Date.now(),
	};
	if (persistTimer) clearTimeout(persistTimer);
	persistTimer = setTimeout(() => {
		persistTimer = null;
		void persistBlockedHosts();
	}, 400);
	await persistBlockedHosts();
}

/** 当前记录的第三方 host（按最近拦截时间倒序） */
export async function getBlockedHosts(): Promise<BlockedThirdPartyHost[]> {
	const hosts = await loadBlockedHosts();
	return Object.keys(hosts)
		.map((host) => ({ host, ...hosts[host] }))
		.sort((a, b) => b.lastSeen - a.lastSeen);
}

/** 顶层页面导航（点击外链等）不属于子资源拦截范围 */
export function isTopLevelNavigation(req: Request, dest: string): boolean {
	return (
		req.mode === "navigate" &&
		(dest === "document" || req.destination === "document")
	);
}

/** 当前请求是否应被第三方资源拦截 */
export function shouldBlockThirdParty(
	url: URL,
	req: Request,
	dest: string,
): boolean {
	if (!THIRD_PARTY_BLOCK_ENABLED || !prefs.blockThirdParty) return false;
	if (url.origin === ORIGIN) return false;
	if (isSiteCdnOrigin(url.origin)) return false;
	if (!/^https?:$/.test(url.protocol)) return false;
	if (isTopLevelNavigation(req, dest)) return false;
	return !isThirdPartyAllowed(url);
}

function placeholderHeaders(contentType: string): Headers {
	return new Headers({
		"content-type": contentType,
		"cache-control": "no-store",
		"x-sw-blocked": "third-party",
		"x-sw-security": "block:third-party",
		"access-control-allow-origin": "*",
	});
}

/** 按请求类型构造占位响应 */
export function thirdPartyPlaceholder(dest: string): Response {
	switch (dest) {
		case "image":
			return new Response(THIRD_PARTY_BLOCKED_IMAGE, {
				status: 200,
				statusText: "OK",
				headers: placeholderHeaders("image/svg+xml; charset=utf-8"),
			});
		case "document":
		case "iframe":
		case "frame":
		case "embed":
		case "object":
			return new Response(BLOCKED_HTML, {
				status: 200,
				statusText: "OK",
				headers: placeholderHeaders("text/html; charset=utf-8"),
			});
		case "script":
		case "worker":
		case "sharedworker":
		case "serviceworker":
		case "audioworklet":
		case "paintworklet":
			return new Response(BLOCKED_JS, {
				status: 200,
				statusText: "OK",
				headers: placeholderHeaders("application/javascript; charset=utf-8"),
			});
		case "style":
			return new Response(BLOCKED_CSS, {
				status: 200,
				statusText: "OK",
				headers: placeholderHeaders("text/css; charset=utf-8"),
			});
		case "manifest":
		case "empty":
		case "":
			return new Response(BLOCKED_JSON, {
				status: 200,
				statusText: "OK",
				headers: placeholderHeaders("application/json; charset=utf-8"),
			});
		case "track":
			return new Response("WEBVTT\n\nNOTE third-party resource blocked\n", {
				status: 200,
				statusText: "OK",
				headers: placeholderHeaders("text/vtt; charset=utf-8"),
			});
		default:
			return new Response(null, {
				status: 204,
				statusText: "No Content",
				headers: placeholderHeaders("text/plain; charset=utf-8"),
			});
	}
}

/**
 * 拦截入口（调用前需已 await ensurePrefs()）。
 * 返回 Response 表示已拦截；null 表示放行继续正常流程。
 */
export function guardThirdParty(
	url: URL,
	req: Request,
	dest: string,
	waitUntil?: (p: Promise<unknown>) => void,
): Response | null {
	if (!shouldBlockThirdParty(url, req, dest)) return null;
	mark("blocked", 0, req.url, req.destination);
	noteThirdPartyBlock(url, dest);
	const record = recordBlockedHost(url.hostname);
	if (waitUntil) waitUntil(record);
	else void record;
	return thirdPartyPlaceholder(dest);
}
