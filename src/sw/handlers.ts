/// <reference lib="webworker" />
/* ==========================================================================
 * handlers.ts —— 同源请求处理主线
 * ========================================================================== */

import type { From } from "./config";
import {
	CACHEABLE_DESTINATIONS,
	ERROR_PAGE_ENABLED,
	ERROR_PAGE_IGNORE_CONTENT_TYPE_FOR_NAVIGATION,
	ERROR_PAGE_KEEP_ORIGINAL_STATUS,
	ERROR_PAGE_MAX_STATUS,
	ERROR_PAGE_MIN_STATUS,
	ERROR_PAGE_STATUSES,
	HTML_FETCH_AS_DOCUMENT,
	MANIFEST_ONLY_DESTINATIONS,
	MANIFEST_ONLY_ENABLED,
	MANIFEST_ONLY_EXCLUDE_PREFIX,
	MANIFEST_ONLY_FAIL_OPEN,
	MANIFEST_ONLY_INCLUDE_NAVIGATION,
	MANIFEST_ONLY_INCLUDE_PREFIX,
	MANIFEST_ONLY_MARK_HEADER,
	MANIFEST_ONLY_STATUS,
	MATCH_IGNORE_VARY,
	P,
	PASSTHROUGH_DESTINATIONS,
	QUEUE_TIMEOUT_MS,
	RESPECT_NO_STORE,
	statusTextFor,
} from "./config";
import {
	absUrl,
	getCache,
	isHtml,
	manifestPathOf,
	mark,
	memFeed,
	ORIGIN,
	readTtl,
	writeTtl,
} from "./core";
import { getErrorPage } from "./lang";
import {
	isDeferredRemoved,
	isManifestReady,
	manifestLookup,
	noteSatisfied,
	sync,
	triggerGroupPrefetch,
	triggerScopeRefresh,
} from "./manifest";
import {
	cacheModeFor,
	isReachable,
	markNetFail,
	markNetOk,
	priorityOf,
	queueTimeoutFor,
	scheduledFetch,
} from "./net";
import { ensurePrefs, prefs } from "./prefs";
import type { FetchCtx, ReqLike } from "./serve";
import {
	applyPragmaStatus,
	cacheKeyOf,
	cacheMatch,
	finalize,
	handleOpaque,
	navFallbackAllowed,
	offlineResponse,
} from "./serve";

const lockedArticlePath =
	/^\/(?:posts|locked)\/[a-f0-9]{16}(?:\/index\.html|\/|\.json)?$/;

/**
 * /mct/ 下的清单由页面 fetch() 加载，destination=empty 默认只走内存不落盘。
 * 这里把 JSON 当静态资源处理：Cache First + 后台按 TTL 刷新。
 */
const MCT_JSON_TTL_MS = 6 * 60 * 60 * 1000;
function isMctJson(url: URL): boolean {
	return (
		url.origin === ORIGIN &&
		url.pathname.startsWith("/mct/") &&
		url.pathname.endsWith(".json")
	);
}

export async function handleSameOrigin(
	ctx: FetchCtx,
	url: URL,
	req: Request,
): Promise<Response> {
	const t0 = Date.now();
	await ensurePrefs();
	const cache = await getCache();

	// Swup / SPA 用 fetch() 拉 HTML：destination 是 empty 但本质是页面请求
	const acceptHtml =
		HTML_FETCH_AS_DOCUMENT &&
		/text\/html/i.test(req.headers.get("accept") || "");
	const dest = acceptHtml ? "document" : String(req.destination);
	const isNavigation = req.mode === "navigate" || acceptHtml;
	const mctJsonGet = req.method === "GET" && isMctJson(url);

	/* ---------------- 清单键解析（更新生效的关键） ---------------- */
	/**
	 * 目录 URL（/posts/x/）与清单键（/posts/x/index.html）在 Cache Storage 里
	 * 是两个不同的条目。如果前台按请求 URL 写缓存、sync 按清单键写缓存，
	 * sync 更新的副本导航永远读不到 —— 表现为「更新后一直返回旧页面」。
	 * 因此清单里能解析出的请求，读写一律统一到清单键（canonical）。
	 */
	const lookup = await manifestLookup(manifestPathOf(url.href));
	const entry = lookup.entry;
	const cacheTarget = lookup.key ? new URL(absUrl(lookup.key)) : url;

	// on-request 清单：scope 被请求且该清单 ttl 超时 → 后台独立刷新这一份
	// （未命中也要触发：新发布内容的直链往往先于清单刷新到达）
	triggerScopeRefresh(lookup.key || manifestPathOf(url.href), ctx.waitUntil);

	/**
	 * group 联动预取：本次请求指向的条目属于某个 group 时，把组内其余成员
	 * 丢给后台补齐。放在响应返回之后、用 waitUntil 托管，且走后台额度
	 * （见 manifest.prefetchGroup），因此绝不会拖慢当前这次请求。
	 */
	const kickGroup = (): void => {
		if (entry?.pragmas.group)
			triggerGroupPrefetch(entry.pragmas.group, ctx.waitUntil);
	};

	const done = (res: Response, from: From): Response => {
		const ms = Date.now() - t0;
		mark(from, ms, req.url, req.destination);
		return finalize(res, url.href, from, ms);
	};

	const noStore =
		entry?.pragmas.nocache || (RESPECT_NO_STORE && req.cache === "no-store");
	const cacheMode = isManifestReady() ? cacheModeFor("normal") : "no-cache";
	const netFetch = async (priority: number): Promise<Response> =>
		scheduledFetch(
			req.url,
			priority,
			{
				// failOpen 透传窗口（清单未就位）强制 no-cache：绕过浏览器 HTTP 缓存
				// （GH Pages 对 HTML 有 max-age=600），保证写入缓存的副本是最新的，
				// 无需事后再用清单验证。清单就位后恢复默认策略（允许 304 省流量）。
				// nocache（如加密文章）也强制 no-store，避免 HTTP 缓存残留。
				cache: noStore ? "no-store" : cacheMode,
			},
			queueTimeoutFor(priority),
		);

	/* ---------------- no-store ---------------- */
	if (noStore) {
		if (!isReachable(url.origin))
			return done(unreachableResponse(), "offline-miss");
		try {
			const res = await netFetch(
				priorityOf({ request: req, clientId: ctx.clientId }),
			);
			markNetOk();
			return done(res, "network");
		} catch {
			markNetFail();
			return done(
				new Response("offline", {
					status: 503,
					statusText: "Service Unavailable",
				}),
				"error",
			);
		}
	}

	/* ---------------- 接口类：只白嫖内存，不落盘 ---------------- */
	const apiLike =
		!acceptHtml &&
		PASSTHROUGH_DESTINATIONS.indexOf(String(req.destination)) >= 0 &&
		!mctJsonGet;
	if (apiLike) {
		const m = await cacheMatch(cache, url, req as ReqLike, dest, {
			memoryOnly: true,
		});
		if (m.res) return done(m.res, m.from);
		if (!isReachable(url.origin))
			return done(unreachableResponse(), "offline-miss");
		try {
			const res = await netFetch(
				priorityOf({ request: req, clientId: ctx.clientId }),
			);
			markNetOk(url.origin);
			return done(res, "network");
		} catch {
			markNetFail();
			return done(
				new Response("offline", {
					status: 503,
					statusText: "Service Unavailable",
				}),
				"error",
			);
		}
	}

	/* ---------------- 本源不可达：一个请求都不发，直接查缓存 ---------------- */
	if (!isReachable(url.origin)) {
		const m = await cacheMatch(cache, cacheTarget, req as ReqLike, dest, {
			navFallback: prefs.offlineFallback,
		});
		const res = m.res || (await offlineResponse(req as ReqLike));
		return done(res, m.res ? m.from : "offline-miss");
	}

	/* ---------------- 在线：Cache First ---------------- */
	const hit = await cacheMatch(cache, cacheTarget, req as ReqLike, dest, {
		navFallback: navFallbackAllowed(url),
	});

	if (hit.res) {
		// 命中缓存同样算「该组被触发」：其余成员可能还没落盘
		kickGroup();
		// pragma ttl：过期后 stale-while-revalidate
		if (entry && entry.pragmas.ttl != null && !entry.pragmas.permanent) {
			const key = cacheKeyOf(cacheTarget, dest);
			const ttl = entry.pragmas.ttl;
			const expiry = await readTtl(key);
			if (expiry && expiry < Date.now()) {
				ctx.waitUntil(
					(async () => {
						try {
							const fresh = await scheduledFetch(
								cacheTarget.href,
								P.IDLE,
								{ cache: cacheModeFor("normal") },
								QUEUE_TIMEOUT_MS,
							);
							if (fresh && (fresh.ok || fresh.type === "opaque")) {
								await cache.put(key, fresh.clone());
								await writeTtl(key, ttl * 1000);
								memFeed(key, fresh, dest);
								markNetOk();
							}
						} catch {
							/* 后台刷新失败无所谓 */
						}
					})(),
				);
			}
		}
		// /mct/ 清单：用旧清单秒回，过期后后台刷新，下次切换主题就能看到新列表
		if (mctJsonGet) {
			const key = cacheKeyOf(cacheTarget, dest);
			const expiry = await readTtl(key);
			if (!expiry || expiry < Date.now()) {
				ctx.waitUntil(
					(async () => {
						try {
							const fresh = await scheduledFetch(
								cacheTarget.href,
								P.IDLE,
								{ cache: "no-cache" },
								QUEUE_TIMEOUT_MS,
							);
							if (fresh.ok) {
								await cache.put(key, fresh.clone());
								await writeTtl(key, MCT_JSON_TTL_MS);
								memFeed(key, fresh, dest);
								markNetOk();
							}
						} catch {
							/* 刷新失败就用刚返回的旧清单 */
						}
					})(),
				);
			}
		}
		if (entry && entry.pragmas.status != null) {
			return done(applyPragmaStatus(hit.res, entry.pragmas.status), hit.from);
		}
		return done(hit.res, hit.from);
	}

	/* ---------------- 未命中 → 网络 ---------------- */
	const priority = acceptHtml
		? P.CRITICAL
		: priorityOf({ request: req, clientId: ctx.clientId });
	let res: Response;
	try {
		res = await netFetch(priority);
		markNetOk(url.origin);
	} catch {
		markNetFail(url.origin);
		return done(await offlineResponse(req as ReqLike), "error");
	}

	/* ---------------- 异常 HTML → /http/{status}/{lang}/index.html ---------------- */
	if (
		ERROR_PAGE_ENABLED &&
		res.status >= ERROR_PAGE_MIN_STATUS &&
		res.status <= ERROR_PAGE_MAX_STATUS
	) {
		const allowed =
			!ERROR_PAGE_STATUSES || ERROR_PAGE_STATUSES.indexOf(res.status) >= 0;
		const htmlOk =
			isNavigation && ERROR_PAGE_IGNORE_CONTENT_TYPE_FOR_NAVIGATION
				? true
				: isHtml(res);
		if (allowed && htmlOk) {
			const page = await getErrorPage(res.status, ctx.clientId, isNavigation);
			if (page) {
				// 原响应不写缓存
				const r = new Response(page.body, {
					status: ERROR_PAGE_KEEP_ORIGINAL_STATUS ? res.status : 200,
					statusText: ERROR_PAGE_KEEP_ORIGINAL_STATUS ? res.statusText : "OK",
					headers: page.headers,
				});
				return done(r, "error-page");
			}
			return done(res, "network"); // 清单里没这个错误页 → 原样返回，不缓存
		}
	}

	/* ---------------- 写缓存 ---------------- */
	const key = cacheKeyOf(cacheTarget, dest);

	if (entry) {
		// 第 5 点：清单里的文件，前台请求下载过就记账，prefetch 不再二次下载。
		// 记账键必须是清单键（与 sync 的 manifestPathOf 对齐），目录 URL 才不漏记。
		if (!entry.pragmas.nocache && res.ok && res.type === "basic") {
			await cache.put(key, res.clone()).catch(() => undefined);
			memFeed(key, res, dest);
			if (entry.pragmas.ttl != null)
				await writeTtl(key, entry.pragmas.ttl * 1000);
		}
		if (lookup.key) noteSatisfied(lookup.key);
		kickGroup();
		if (entry.pragmas.status != null)
			return done(applyPragmaStatus(res, entry.pragmas.status), "network");
		return done(res, "network");
	}

	// 清单外同源静态资源按需缓存（cacheTarget === url，按请求 URL 键）
	if (
		prefs.cacheOutsideManifest &&
		res.ok &&
		res.type === "basic" &&
		(CACHEABLE_DESTINATIONS.has(dest) || mctJsonGet)
	) {
		await cache.put(key, res.clone()).catch(() => undefined);
		memFeed(key, res, dest);
		if (mctJsonGet) await writeTtl(key, MCT_JSON_TTL_MS);
	}
	if (acceptHtml && res.ok && res.type === "basic") {
		memFeed(cacheKeyOf(url, "document"), res, "document");
	}

	return done(res, "network");
}

/* ==================== 「清单即全部」：未登记 → 直接 404 ==================== */

/** 该同源请求是否受 manifestOnly 管控 */
export function manifestOnlyApplies(
	url: URL,
	dest: string,
	isNavigation: boolean,
): boolean {
	if (!MANIFEST_ONLY_ENABLED || url.origin !== ORIGIN) return false;

	const path = url.pathname;
	if (MANIFEST_ONLY_EXCLUDE_PREFIX?.some((p) => path.startsWith(p)))
		return false;
	if (
		MANIFEST_ONLY_INCLUDE_PREFIX &&
		!MANIFEST_ONLY_INCLUDE_PREFIX.some((p) => path.startsWith(p))
	)
		return false;
	if (isNavigation && !MANIFEST_ONLY_INCLUDE_NAVIGATION) return false;
	if (
		MANIFEST_ONLY_DESTINATIONS &&
		MANIFEST_ONLY_DESTINATIONS.indexOf(dest) < 0
	)
		return false;
	return true;
}

/**
 * 对未登记的同源请求构造 404 响应（并走错误页逻辑），完全不回源。
 * 返回 null 表示「不该拦截，调用方继续正常流程」。
 */
export async function handleManifestMiss(
	ctx: FetchCtx,
	url: URL,
	dest: string,
	isNavigation: boolean,
): Promise<Response | null> {
	if (!manifestOnlyApplies(url, dest, isNavigation)) return null;

	const key = manifestPathOf(url.href);
	let { empty, entry } = await manifestLookup(key);

	// on-request 清单：即使未命中（新内容还没进清单）也要按 scope 触发刷新，
	// 否则新发布的页面要等下一次 sync 才能从 404 里解脱
	triggerScopeRefresh(key, ctx.waitUntil);

	// 加密文章的直链可能早于后台 sync 到达：等一次共享 sync 后再查清单，
	// 避免新发布的 hashed URL 被 manifestOnly 误判 404。
	// （idea from PR #29 by Mobell / mobellling/neonmzblog）
	const locked = lockedArticlePath.test(key);
	if (!entry && locked && isReachable(ORIGIN)) {
		await sync({ mode: "install" });
		({ empty, entry } = await manifestLookup(key));
	}

	// 清单未加载 → 放行回源，否则 SW 刚装上会把全站判 404
	if (empty && MANIFEST_ONLY_FAIL_OPEN && !locked) return null;
	// 已登记 → 正常流程（缓存命中或回源下载）
	if (entry) return null;

	// 宽限期内的旧资源：清单已不登记，但老 HTML 仍引用着 —— 用缓存伺服。
	// 否则旧页面「HTML 在、JS/CSS 全 404」，页面 JS 一死就没人触发 sync，更新停摆。
	if (await isDeferredRemoved(key)) {
		const t0 = Date.now();
		const cache = await getCache();
		const orphan = await cache
			.match(absUrl(key), {
				ignoreVary: MATCH_IGNORE_VARY,
				ignoreSearch: true,
			})
			.catch(() => undefined);
		if (orphan) {
			const ms = Date.now() - t0;
			mark("orphan", ms, url.href, dest);
			return finalize(orphan, url.href, "orphan", ms);
		}
	}

	const status = MANIFEST_ONLY_STATUS;
	const t0 = Date.now();

	if (ERROR_PAGE_ENABLED) {
		const page = await getErrorPage(status, ctx.clientId, isNavigation);
		if (page) {
			const headers: [string, string][] = page.headers.slice();
			if (MANIFEST_ONLY_MARK_HEADER)
				headers.push(["X-SW-ManifestOnly", "miss"]);
			const res = new Response(page.body, {
				status: ERROR_PAGE_KEEP_ORIGINAL_STATUS ? status : 200,
				statusText: ERROR_PAGE_KEEP_ORIGINAL_STATUS
					? statusTextFor(status)
					: "OK",
				headers,
			});
			const ms = Date.now() - t0;
			mark("error-page", ms, url.href, dest);
			return finalize(res, url.href, "error-page", ms);
		}
	}

	// 清单里没有对应的错误页 → 返回裸状态码（不缓存）
	const headers = new Headers({ "content-type": "text/plain; charset=utf-8" });
	if (MANIFEST_ONLY_MARK_HEADER) headers.set("X-SW-ManifestOnly", "miss");
	const res = new Response(statusTextFor(status) || "Not Found", {
		status,
		statusText: statusTextFor(status),
		headers,
	});
	const ms = Date.now() - t0;
	mark("manifest-miss", ms, url.href, dest);
	return finalize(res, url.href, "manifest-miss", ms);
}

/** 本源不可达时的拒绝响应：不发任何请求，不让用户等超时 */
function unreachableResponse(): Response {
	return new Response("origin unreachable", {
		status: 503,
		statusText: "Service Unavailable",
	});
}

export { absUrl, handleOpaque };
