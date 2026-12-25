/// <reference lib="webworker" />
/* ==========================================================================
 * sw.ts —— Service Worker 入口
 *
 * 由 ../packages/sw-ts 合并而来（前台优先调度 / Cache First / 分片清单（/hash/_index）增量更新 /
 * _headers 注入 / 多语言路由与错误页 / manifestOnly / 安全拦截）。
 * 构建流程见 scripts/postbuild/generate-sw.mjs 与 generate-manifest.mjs：
 *   vite（terser，配置见根目录 vite.sw.config.ts）打包本文件 → dist/sw.js（IIFE），
 *   postbuild 再生成 dist/_hash 索引清单与 _hash.<n> 子清单。
 * ========================================================================== */

import {
	LOCKED_DIRECTORY,
	LOCKED_RESOURCE_ROUTE,
} from "../utils/locked-asset-format";
import { maybeProbeCdn } from "./cdn";
import {
	CACHE_NAME,
	CLAIM_ON_ACTIVATE,
	EXTERNAL_FETCH_DESTINATIONS,
	EXTERNAL_FETCH_ENABLED,
	MANIFEST_ONLY_ENABLED,
	META_CACHE_NAME,
	OPAQUE_DESTINATIONS,
	OPAQUE_ENABLED,
	PRECACHE_FILL_MISSING_ON_ACTIVATE,
	RSS_EXCLUDE_PREFIX,
	routing,
	THIRD_PARTY_BLOCK_ENABLED,
} from "./config";
import {
	broadcast,
	getCache,
	isManifestPath,
	mark,
	ORIGIN,
	perf,
	sw,
} from "./core";
import {
	handleExternalFetch,
	handleManifestMiss,
	handleSameOrigin,
} from "./handlers";
import { ensureHeaderRules } from "./headers";
import { currentLang, prefetchErrorPages } from "./lang";
import { serveLockedAsset } from "./locked-assets";
import { handleMagicUrl, magicCommandOf } from "./magic";
import { fillMissing, onManifestChange, sync, warmMemory } from "./manifest";
import { onMessage } from "./messages";
import { priorityOf } from "./net";
import { ensurePrefs, prefs } from "./prefs";
import { handleRouting } from "./routing";
import { guard } from "./security";
import {
	handleOpaque,
	isStaticRoutesReady,
	matchesStaticPath,
	registerStaticRoutes,
	shouldBypassStatic,
} from "./serve";
import { guardThirdParty } from "./third-party";

/* ============================ 导航触发的兜底同步 ============================ */
/**
 * sw.js 与内容无关（内容清单在 /hash/_index 及各子清单），纯内容更新不会触发 install，
 * 更新只能靠运行时 sync。原版用 SW 内部 setTimeout 定时 sync —— 但 timer
 * 不延长 SW 生命周期，SW 空闲约 30s 即被浏览器终止，timer 永远等不到触发；
 * 而页面 JS 又可能因旧资源失效挂掉、发不出 sw:sync 消息，sync 就彻底停摆。
 *
 * 改为事件驱动：每次导航请求兜底触发一次（限流），生命周期由 waitUntil 保证，
 * 不依赖页面 JS 存活。页面侧的 register 仍会在注册时 / 每 60s（可见时）/ 网络恢复时
 * 主动 postMessage sw:sync，两者互补。
 */
const NAV_SYNC_INTERVAL_MS: number = 30 * 1000;
/** install 后台批次被回收后的低频补漏：别让清单不变时缺口永远没人填 */
const NAV_FILL_MISSING_INTERVAL_MS: number = 10 * 60 * 1000;
let lastNavSync = 0;
let lastNavFill = 0;

/**
 * 控制面板的偏好存在 meta 缓存里；SW 每次被唤醒都会重置模块状态，
 * 这里在入口处预读一次，让 fetch / install / activate 的同步判定能读到
 * 用户上次的选择（读不到时用构建期默认值）。
 */
void ensurePrefs();

function maybeSyncOnNavigation(event: ExtendableEvent): void {
	// CDN 测速走空闲后台额度；无 CDN 地址时 maybeProbeCdn 不发任何请求
	event.waitUntil(maybeProbeCdn().catch(() => undefined));
	// 面板里关闭「后台自动更新」后，导航不再触发 sync（手动操作仍可用）
	if (!prefs.backgroundSync) return;
	const now = Date.now();
	if (now - lastNavSync < NAV_SYNC_INTERVAL_MS) return;
	lastNavSync = now;
	event.waitUntil(
		(async () => {
			await sync({ mode: "background" }).catch(() => undefined);
			const nowFill = Date.now();
			if (nowFill - lastNavFill < NAV_FILL_MISSING_INTERVAL_MS) return;
			lastNavFill = nowFill;
			await fillMissing().catch(() => undefined);
		})(),
	);
}

async function cleanupOldCaches(): Promise<void> {
	const keep = new Set([CACHE_NAME, META_CACHE_NAME]);
	const names = await caches.keys();
	await Promise.all(
		names
			.filter(
				(n) =>
					!keep.has(n) &&
					// 本管线的旧版本
					(n.startsWith("app-static-") ||
						n.startsWith("app-meta-") ||
						// Workbox 时代的缓存（neonmz-meta/runtime/opaque-v1、workbox-precache-*）
						n.startsWith("neonmz-") ||
						n.startsWith("workbox-")),
			)
			.map((n) => caches.delete(n)),
	);
}

/* ============================ install ============================ */

sw.addEventListener("install", (event) => {
	// 必须在 install 处理器里同步调用：规则属于这个 SW 版本，装完就不能改了
	registerStaticRoutes(event);
	event.waitUntil(
		(async () => {
			await getCache();
			await ensurePrefs();
			// install 只做本地初始化，不发任何网络请求：
			// 清单存在跨版本共享的 app-meta-v1 里，旧 SW 运行时已持续同步落盘，
			// 新 SW 启动后 loadStoredSet() 直接可读，无需在 install 重新拉一遍。
			// 清单刷新与文件补齐全交给 activate 之后的后台队列（sync / fillMissing），
			// 响应头规则在 activate 与 onManifestChange 里加载。
			// 避免 install waitUntil 被网络拖住导致新 SW 长时间停在 installing、
			// 浏览器无法激活、skipWaiting 也无效（「SW 更新要几十秒才接管」）。
		})(),
	);
});

/* ============================ activate ============================ */

sw.addEventListener("activate", (event) => {
	// 激活阶段只做必须同步完成的事；后台同步 / 补齐 / 预热全部放到激活结束之后。
	// 否则 activate 的 waitUntil 会被整站后台下载拖住，SW 长时间停在 activating，
	// 浏览器会把新的导航请求（hard nav / reload）排队到激活完成才派发 fetch 事件
	// —— 表现为 soft nav 正常，但刷新 / 地址栏跳转一直卡到后台下载结束。
	event.waitUntil(
		(async () => {
			await cleanupOldCaches();
			if (CLAIM_ON_ACTIVATE) await sw.clients.claim();
			await ensurePrefs();
			await ensureHeaderRules();
		})(),
	);

	void (async () => {
		// 等偏好从 meta 缓存读回后再判断，避免读到默认值
		await ensurePrefs();
		try {
			if (prefs.backgroundSync) await sync({ mode: "background" });
		} catch {
			/* noop */
		}
		try {
			if (PRECACHE_FILL_MISSING_ON_ACTIVATE) await fillMissing();
		} catch {
			/* noop */
		}
		try {
			await prefetchErrorPages(currentLang());
		} catch {
			/* noop */
		}
		try {
			await warmMemory();
		} catch {
			/* noop */
		}
		try {
			await maybeProbeCdn();
		} catch {
			/* noop */
		}
	})();
});

/* ============================ 跨源请求（第三方拦截 / 缓存 / 透明放行） ============================ */

async function handleCrossOrigin(
	ctx: { clientId: string; waitUntil: (p: Promise<unknown>) => void },
	url: URL,
	req: Request,
	dest: string,
): Promise<Response> {
	await ensurePrefs();
	const blocked = guardThirdParty(url, req, dest, ctx.waitUntil);
	if (blocked) return blocked;
	const secure = guard({ request: req }, url, dest);
	if (secure) return secure;
	if (req.method !== "GET") return fetch(req);
	if (OPAQUE_ENABLED && OPAQUE_DESTINATIONS.indexOf(dest) >= 0) {
		return handleOpaque(
			ctx,
			url,
			priorityOf({ request: req, clientId: ctx.clientId }),
		);
	}
	if (
		EXTERNAL_FETCH_ENABLED &&
		EXTERNAL_FETCH_DESTINATIONS.indexOf(dest) >= 0
	) {
		return handleExternalFetch(ctx, url, req);
	}
	return fetch(req);
}

/* ============================ fetch ============================ */

sw.addEventListener("fetch", (event) => {
	const req = event.request;
	const url = new URL(req.url);
	if (url.origin === ORIGIN && url.pathname.startsWith(LOCKED_RESOURCE_ROUTE)) {
		if (req.method === "GET" || req.method === "HEAD")
			event.respondWith(serveLockedAsset(event, url));
		return;
	}
	if (!/^https?:$/.test(url.protocol)) return;

	// Swup / SPA 用 fetch() 拉 HTML 时 destination 是 empty，这里也要接管
	const acceptHtml = /text\/html/i.test(req.headers.get("accept") || "");
	// fetch()/XHR 的 req.destination 是空串 ""（不是字面 "empty"），统一归一化，
	// 否则 EXTERNAL_FETCH_DESTINATIONS / PASSTHROUGH_DESTINATIONS 永远匹配不上
	const dest = acceptHtml ? "document" : String(req.destination) || "empty";
	const ctx = {
		clientId: event.clientId,
		waitUntil: (p: Promise<unknown>) => event.waitUntil(p as Promise<void>),
	};

	// 跨源：先做第三方拦截（需异步读 prefs），再走安全规则 / opaque / 外部清单 / 放行。
	// 顶层导航（点击外链）不接管，直接交给浏览器。
	if (url.origin !== ORIGIN) {
		if (req.mode === "navigate" && dest === "document") return;
		if (!THIRD_PARTY_BLOCK_ENABLED && req.method !== "GET") return;
		event.respondWith(handleCrossOrigin(ctx, url, req, dest));
		return;
	}

	if (req.method !== "GET") return;
	const pathname = url.pathname;

	// RSS feed 由阅读器直接回源，不进清单也不做 SW 缓存（避免大量小文件膨胀清单）。
	if (RSS_EXCLUDE_PREFIX.some((prefix) => pathname.startsWith(prefix))) return;

	// —— magic 调试命令路径检测（/_sw/<cmd>）。是否接管由 handleMagicUrl 依据
	//    请求上下文判定（仅地址栏直输等导航请求；评论区 img / 站内链接点击等
	//    一律返回 null → 继续下面的正常流程，与普通未知路径无异，得 404）——
	const magic = magicCommandOf(pathname);

	if (isManifestPath(pathname)) return; // 清单本体（可能有多份）不走缓存策略
	if (pathname.endsWith("/sw.js")) return;
	// /locked/ 下静态 payload 按 /locked/<buildId>/<id> 隔离，每次构建 URL 必变，
	// 直接交给浏览器原生 HTTP 缓存（不经过 SW 的内存/清单缓存分支）。
	// 注意不能包含 LOCKED_RESOURCE_ROUTE（/_locked-resource/... 会话路由），它的前缀不同。
	if (pathname.startsWith(LOCKED_DIRECTORY)) return;
	if (req.headers.has("range")) return; // 分片请求（音视频）放行

	// 导航请求兜底触发一次限流 sync（不依赖页面 JS 存活）
	if (req.mode === "navigate") maybeSyncOnNavigation(event);

	// —— 安全判定：必须在缓存/网络之前，否则缓存里已有的恶意脚本会被直接命中 ——
	const blocked = guard(event, url, dest);
	if (blocked) {
		event.respondWith(blocked);
		return;
	}

	// B 档：老浏览器 —— 不可变资源完全不接管，交给浏览器原生 HTTP 缓存
	// 同源且开启 manifestOnly / routing 时不走 B 档：否则规范化与语言劫持会被原生缓存绕过
	const skipBypass =
		url.origin === ORIGIN && (MANIFEST_ONLY_ENABLED || routing.enabled);
	if (!skipBypass && shouldBypassStatic(url, dest, acceptHtml)) {
		mark("bypass", 0, req.url, req.destination);
		return; // ← 故意不 respondWith
	}

	const p: Promise<Response> = (async () => {
		// 顺序：magic 调试命令 → 规范化/语言劫持 → 404 → 缓存+网络
		// （CDN 在缓存未命中/后台刷新取网络时透明替换源站地址，缓存 key 不变）
		if (magic !== null) {
			const handled = await handleMagicUrl(req, magic);
			if (handled) return handled;
		}
		const routed = await handleRouting(ctx, url, req, dest, acceptHtml);
		if (routed) return routed;
		const miss = await handleManifestMiss(
			ctx,
			url,
			dest,
			req.mode === "navigate" || acceptHtml,
		);
		return miss || handleSameOrigin(ctx, url, req);
	})();

	event.respondWith(p);
});

/* ============================ message ============================ */

sw.addEventListener("message", (event) => {
	if (event.data?.type === "locked-resource-ping") {
		event.ports[0]?.postMessage(true);
		return;
	}
	onMessage(event);
});

/* ============================ 联动 ============================ */

// 清单变化后重载 _headers 规则（_headers 本身被清单索引）
onManifestChange(() => {
	void ensureHeaderRules();
});

export { broadcast, isStaticRoutesReady, matchesStaticPath, perf };
