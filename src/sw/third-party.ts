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

import {
	normalizeThirdPartyEntry,
	thirdPartyEntryMatches,
} from "../types/prefs";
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

/** 编译期白名单（THIRD_PARTY_BLOCK_ALLOW）：统一规范化后复用同一匹配器 */
const CONFIG_ALLOW: string[] = [];
for (const raw of THIRD_PARTY_BLOCK_ALLOW) {
	const normalized = normalizeThirdPartyEntry(raw);
	if (normalized) CONFIG_ALLOW.push(normalized);
}

/** 用户显式放行的第三方条目（不含本站 CDN，后者在 cdn 模块判定） */
export function isThirdPartyAllowed(url: URL): boolean {
	for (const entry of CONFIG_ALLOW) {
		if (thirdPartyEntryMatches(entry, url)) return true;
	}
	const allow = prefs.thirdPartyAllow;
	for (let i = 0; i < allow.length; i++) {
		if (thirdPartyEntryMatches(allow[i], url)) return true;
	}
	return false;
}

/* ---------------------------- 拦截记录（保留 7 天） ---------------------------- */

const HOSTS_KEY = "/__third_party_hosts__.json";
const HOSTS_LIMIT = 100;
const URLS_PER_HOST_LIMIT = 50;
const URL_MAX_LENGTH = 2048;
const PERSIST_DEBOUNCE_MS = 800;
const PRUNE_INTERVAL_MS = 60 * 60 * 1000;
/** 超过该时间未被再次拦截的记录会被丢弃（host 与其 URL 明细一起回收） */
export const BLOCKED_RETENTION_MS: number = 7 * 24 * 60 * 60 * 1000;

export interface BlockedThirdPartyHost {
	host: string;
	/** 保留窗口内的拦截总次数（有明细时等于名下各 URL 次数之和） */
	count: number;
	/** 名下有明细的 URL 条数 */
	urlCount: number;
	lastSeen: number;
}

export interface BlockedThirdPartyUrl {
	url: string;
	count: number;
	firstSeen: number;
	lastSeen: number;
}

interface StoredUrlStat {
	count: number;
	firstSeen: number;
	lastSeen: number;
}

interface StoredHostStat {
	count: number;
	firstSeen: number;
	lastSeen: number;
	urls: Record<string, StoredUrlStat>;
}

let blockedHosts: Record<string, StoredHostStat> | null = null;
let blockedHostsLoading: Promise<Record<string, StoredHostStat>> | null = null;
let persistTimer: ReturnType<typeof setTimeout> | null = null;
let pendingFlush: Promise<void> | null = null;
let persistDirty = false;
let persistChain: Promise<void> = Promise.resolve();
let lastPruneAt = 0;

function validTs(value: unknown, fallback: number): number {
	const n = Number(value);
	return Number.isFinite(n) && n > 0 ? n : fallback;
}

function trimUrlStats(urls: Record<string, StoredUrlStat>): boolean {
	const keys = Object.keys(urls);
	if (keys.length <= URLS_PER_HOST_LIMIT) return false;
	keys.sort((a, b) => urls[a].lastSeen - urls[b].lastSeen);
	for (const key of keys.slice(URLS_PER_HOST_LIMIT)) delete urls[key];
	return true;
}

function trimHostStats(hosts: Record<string, StoredHostStat>): void {
	const keys = Object.keys(hosts);
	if (keys.length <= HOSTS_LIMIT) return;
	keys.sort((a, b) => hosts[a].lastSeen - hosts[b].lastSeen);
	for (const key of keys.slice(HOSTS_LIMIT)) delete hosts[key];
}

/** 有 URL 明细时把 host 汇总字段重算为明细之和（过期 / 裁剪的计数一起丢弃） */
function recomputeHostTotals(rec: StoredHostStat): void {
	const keys = Object.keys(rec.urls);
	if (!keys.length) return;
	let count = 0;
	let firstSeen = Number.POSITIVE_INFINITY;
	let lastSeen = 0;
	for (const key of keys) {
		const stat = rec.urls[key];
		count += stat.count;
		firstSeen = Math.min(firstSeen, stat.firstSeen);
		lastSeen = Math.max(lastSeen, stat.lastSeen);
	}
	rec.count = count;
	rec.firstSeen = Number.isFinite(firstSeen) ? firstSeen : rec.firstSeen;
	rec.lastSeen = lastSeen;
}

/** 删除超过保留期的记录；返回是否有改动 */
function pruneExpired(
	hosts: Record<string, StoredHostStat>,
	now: number,
): boolean {
	const cutoff = now - BLOCKED_RETENTION_MS;
	let changed = false;
	for (const host of Object.keys(hosts)) {
		const rec = hosts[host];
		const urlKeys = Object.keys(rec.urls);
		if (urlKeys.length) {
			let urlsChanged = false;
			for (const url of urlKeys) {
				if (rec.urls[url].lastSeen < cutoff) {
					delete rec.urls[url];
					urlsChanged = true;
				}
			}
			if (!Object.keys(rec.urls).length) {
				delete hosts[host];
				changed = true;
				continue;
			}
			if (urlsChanged) {
				recomputeHostTotals(rec);
				changed = true;
			}
			continue;
		}
		// 旧格式（仅 host 计数、无 URL 明细）按其 lastSeen 整体过期
		if (rec.lastSeen < cutoff) {
			delete hosts[host];
			changed = true;
		}
	}
	return changed;
}

function normalizeStoredHost(raw: unknown, now: number): StoredHostStat | null {
	if (!raw || typeof raw !== "object") return null;
	const r = raw as Record<string, unknown>;
	const lastSeen = validTs(r.lastSeen, 0);
	if (!lastSeen || now - lastSeen > BLOCKED_RETENTION_MS) return null;
	const hasUrls = !!r.urls && typeof r.urls === "object";
	if (!hasUrls) {
		// 旧格式 { count, lastSeen }：保留为无明细的 host 记录直到过期
		const count = Number(r.count);
		return {
			count: Number.isFinite(count) && count > 0 ? Math.floor(count) : 1,
			firstSeen: validTs(r.firstSeen, lastSeen),
			lastSeen,
			urls: {},
		};
	}
	const urls: Record<string, StoredUrlStat> = {};
	for (const [url, itemRaw] of Object.entries(
		r.urls as Record<string, unknown>,
	)) {
		if (!url || !itemRaw || typeof itemRaw !== "object") continue;
		const item = itemRaw as Record<string, unknown>;
		const urlLast = validTs(item.lastSeen, lastSeen);
		if (now - urlLast > BLOCKED_RETENTION_MS) continue;
		const rawCount = Number(item.count);
		urls[url] = {
			count:
				Number.isFinite(rawCount) && rawCount > 0 ? Math.floor(rawCount) : 1,
			firstSeen: validTs(item.firstSeen, urlLast),
			lastSeen: urlLast,
		};
	}
	if (!Object.keys(urls).length) return null;
	trimUrlStats(urls);
	const rec: StoredHostStat = {
		count: 0,
		firstSeen: lastSeen,
		lastSeen,
		urls,
	};
	recomputeHostTotals(rec);
	return rec;
}

async function loadBlockedHosts(): Promise<Record<string, StoredHostStat>> {
	if (blockedHosts) return blockedHosts;
	if (!blockedHostsLoading) {
		blockedHostsLoading = metaGetJSON<Record<string, unknown>>(HOSTS_KEY)
			.then((raw) => {
				const now = Date.now();
				const out: Record<string, StoredHostStat> = {};
				if (raw && typeof raw === "object") {
					for (const [key, value] of Object.entries(raw)) {
						const host = key.trim().toLowerCase();
						if (!host) continue;
						const rec = normalizeStoredHost(value, now);
						if (rec) out[host] = rec;
					}
				}
				trimHostStats(out);
				lastPruneAt = now;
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

/** 写入 meta 缓存（合并 800ms 内的多次拦截，避免每张图都写一次盘） */
function schedulePersist(): Promise<void> {
	persistDirty = true;
	if (pendingFlush) return pendingFlush;
	pendingFlush = new Promise<void>((resolve) => {
		persistTimer = setTimeout(() => {
			persistTimer = null;
			const finish = (): void => {
				pendingFlush = null;
				if (persistDirty) void schedulePersist();
				resolve();
			};
			void flushBlockedHosts().then(finish, finish);
		}, PERSIST_DEBOUNCE_MS);
	});
	return pendingFlush;
}

async function flushBlockedHosts(): Promise<void> {
	if (persistTimer) {
		clearTimeout(persistTimer);
		persistTimer = null;
	}
	if (!persistDirty || !blockedHosts) return;
	persistDirty = false;
	const snapshot = blockedHosts;
	persistChain = persistChain
		.catch(() => undefined)
		.then(() => metaPutJSON(HOSTS_KEY, snapshot))
		.catch(() => {
			// 写失败：下次再试，避免丢掉尚未落盘的统计
			persistDirty = true;
		});
	await persistChain;
}

function maybePrune(hosts: Record<string, StoredHostStat>): boolean {
	const now = Date.now();
	if (now - lastPruneAt < PRUNE_INTERVAL_MS) return false;
	lastPruneAt = now;
	const changed = pruneExpired(hosts, now);
	if (changed) void schedulePersist();
	return changed;
}

function clampUrl(href: string): string {
	return href.length > URL_MAX_LENGTH
		? `${href.slice(0, URL_MAX_LENGTH)}…`
		: href;
}

/** 记录一次被拦截的 URL（累计到所属 host 与 URL 明细，只保留窗口内记录） */
export function recordBlockedUrl(target: URL | string): Promise<void> {
	let url: URL;
	try {
		url = typeof target === "string" ? new URL(target) : target;
	} catch {
		return Promise.resolve();
	}
	const host = url.hostname.toLowerCase();
	if (!host) return Promise.resolve();
	const href = clampUrl(url.href);
	const now = Date.now();
	return loadBlockedHosts().then((hosts) => {
		maybePrune(hosts);
		let rec = hosts[host];
		if (!rec) {
			rec = { count: 0, firstSeen: now, lastSeen: now, urls: {} };
			hosts[host] = rec;
		}
		const prevUrl = rec.urls[href];
		if (prevUrl) {
			prevUrl.count += 1;
			prevUrl.lastSeen = now;
		} else {
			rec.urls[href] = { count: 1, firstSeen: now, lastSeen: now };
			// 旧格式 host 只有总数没有明细：出现第一条 URL 明细后以明细为准
			if (Object.keys(rec.urls).length === 1) {
				rec.count = 0;
				rec.firstSeen = now;
			}
		}
		rec.count += 1;
		rec.lastSeen = now;
		if (trimUrlStats(rec.urls)) recomputeHostTotals(rec);
		trimHostStats(hosts);
		return schedulePersist();
	});
}

/** 当前记录的第三方 host（仅统计保留窗口内的记录；按最近拦截时间倒序） */
export async function getBlockedHosts(): Promise<BlockedThirdPartyHost[]> {
	const hosts = await loadBlockedHosts();
	maybePrune(hosts);
	return Object.keys(hosts)
		.map((host) => {
			const rec = hosts[host];
			return {
				host,
				count: rec.count,
				urlCount: Object.keys(rec.urls).length,
				lastSeen: rec.lastSeen,
			};
		})
		.sort((a, b) => b.lastSeen - a.lastSeen || a.host.localeCompare(b.host));
}

/** 某个 host 的完整拦截 URL 明细（按最近拦截时间倒序） */
export async function getBlockedUrls(
	hostRaw: string,
): Promise<BlockedThirdPartyUrl[]> {
	const host = String(hostRaw || "")
		.trim()
		.toLowerCase();
	if (!host) return [];
	const hosts = await loadBlockedHosts();
	maybePrune(hosts);
	const rec = hosts[host];
	if (!rec) return [];
	return Object.entries(rec.urls)
		.map(([url, stat]) => ({
			url,
			count: stat.count,
			firstSeen: stat.firstSeen,
			lastSeen: stat.lastSeen,
		}))
		.sort((a, b) => b.lastSeen - a.lastSeen || a.url.localeCompare(b.url));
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
	const record = recordBlockedUrl(url);
	if (waitUntil) waitUntil(record);
	else void record;
	return thirdPartyPlaceholder(dest);
}
