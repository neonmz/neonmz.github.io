/// <reference lib="webworker" />
/* ==========================================================================
 * handlers.ts —— 同源请求处理主线
 * ========================================================================== */

import { tryFetchFromCdn } from "./cdn";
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
	entryForUrl,
	isDeferredRemoved,
	isManifestReady,
	manifestLookup,
	noteSatisfied,
	syncManifestOnly,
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
	/^\/(?:posts|changelog|locked)\/[a-f0-9]{16}(?:\/index\.html|\/|\.json)?$/;

/**
 * 无 hash 条目（外部资源，hash 写占位符）未写 ttl= 时的默认再校验间隔。
 * 有 hash 的条目不做独立检查 —— 更新完全跟随清单（sync 按 hash diff 重下载）。
 * （通用化自原 /mct/*.json 的固定 6h TTL 逻辑）
 */
const HASHLESS_DEFAULT_TTL_SEC = 6 * 60 * 60;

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
	// fetch()/XHR 的 req.destination 是空串 ""（不是字面 "empty"），统一归一化，
	// 与 PASSTHROUGH_DESTINATIONS / 外部资源分支的匹配保持一致
	const dest = acceptHtml ? "document" : String(req.destination) || "empty";
	const isNavigation = req.mode === "navigate" || acceptHtml;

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
			triggerGroupPrefetch(
				entry.pragmas.group,
				ctx.waitUntil,
				entry.pragmas.groupTrigger,
			);
	};

	const done = (res: Response, from: From): Response => {
		const ms = Date.now() - t0;
		mark(from, ms, req.url, req.destination);
		return finalize(res, url.href, from, ms);
	};

	const noStore =
		entry?.pragmas.nocache || (RESPECT_NO_STORE && req.cache === "no-store");
	const cacheMode = isManifestReady() ? cacheModeFor("normal") : "no-cache";
	const netFetch = async (priority: number): Promise<Response> => {
		const init: RequestInit = {
			// failOpen 透传窗口（清单未就位）强制 no-cache：绕过浏览器 HTTP 缓存
			// （GH Pages 对 HTML 有 max-age=600），保证写入缓存的副本是最新的，
			// 无需事后再用清单验证。清单就位后恢复默认策略（允许 304 省流量）。
			// nocache（如加密文章）也强制 no-store，避免 HTTP 缓存残留。
			cache: noStore ? "no-store" : cacheMode,
		};
		const timeout = queueTimeoutFor(priority);
		const fromCdn = await tryFetchFromCdn(url, dest, (target) =>
			scheduledFetch(
				target,
				priority,
				{ ...init, mode: "cors", credentials: "omit" },
				timeout,
			),
		);
		if (fromCdn) return fromCdn;
		return scheduledFetch(req.url, priority, init, timeout);
	};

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
	/**
	 * 通用化的 dest=empty 清单条目处理（取代原 /mct/*.json 专用逻辑）：
	 * 清单登记的 dest=empty GET 请求不走「只白嫖内存」通道，与其它清单资源
	 * 一样落盘缓存。无 hash 条目（外部资源）按 TTL 独立再校验；有 hash 条目
	 * 跟随清单更新（hash 变化 → sync 重下载），不做独立检查。
	 */
	const emptyDestEntry =
		dest === "empty" && req.method === "GET" && entry != null;
	const apiLike =
		!acceptHtml &&
		PASSTHROUGH_DESTINATIONS.indexOf(dest) >= 0 &&
		!emptyDestEntry;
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
		// 独立 TTL 再校验（stale-while-revalidate）：
		//   - 无 hash 条目（外部资源）：更新不经过清单，按 ttl 独立检查，
		//     未写 ttl= 时用默认间隔
		//   - 有 hash 条目：跟随清单更新，不做独立检查；仅当显式写了 ttl=
		//     pragma 时保留原有的 SWR 语义
		if (entry && !entry.pragmas.permanent) {
			const ttl =
				entry.hash === ""
					? (entry.pragmas.ttl ?? HASHLESS_DEFAULT_TTL_SEC)
					: entry.pragmas.ttl;
			if (ttl != null) {
				const key = cacheKeyOf(cacheTarget, dest);
				const expiry = await readTtl(key);
				if (expiry && expiry < Date.now()) {
					ctx.waitUntil(
						(async () => {
							try {
								const init: RequestInit = {
									cache: cacheModeFor("normal"),
								};
								const fresh =
									(await tryFetchFromCdn(cacheTarget, dest, (target) =>
										scheduledFetch(
											target,
											P.IDLE,
											{ ...init, mode: "cors", credentials: "omit" },
											QUEUE_TIMEOUT_MS,
										),
									)) ||
									(await scheduledFetch(
										cacheTarget.href,
										P.IDLE,
										init,
										QUEUE_TIMEOUT_MS,
									));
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
		if (
			!entry.pragmas.nocache &&
			res.ok &&
			(res.type === "basic" || res.type === "default")
		) {
			await cache.put(key, res.clone()).catch(() => undefined);
			memFeed(key, res, dest);
			// 无 hash 条目：从现在起按 ttl（默认间隔）计时，用于独立再校验
			const ttl =
				entry.hash === ""
					? (entry.pragmas.ttl ?? HASHLESS_DEFAULT_TTL_SEC)
					: entry.pragmas.ttl;
			if (ttl != null) await writeTtl(key, ttl * 1000);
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
		(res.type === "basic" || res.type === "default") &&
		CACHEABLE_DESTINATIONS.has(dest)
	) {
		await cache.put(key, res.clone()).catch(() => undefined);
		memFeed(key, res, dest);
	}
	if (
		acceptHtml &&
		res.ok &&
		(res.type === "basic" || res.type === "default")
	) {
		memFeed(cacheKeyOf(url, "document"), res, "document");
	}

	return done(res, "network");
}

/* ==================== 外部资源：清单登记的跨源请求按需缓存 ==================== */
/**
 * 外部清单（如 /hash/extern）里登记的跨源 URL，页面用 fetch() 请求
 * （dest=empty，同 /mct/themes.json）：Cache First + 条目 ttl 后台再校验。
 * 未登记的跨源请求原样放行（SW 里 fetch(req) ≈ 浏览器直连，行为不变）。
 */
export async function handleExternalFetch(
	ctx: FetchCtx,
	url: URL,
	req: Request,
): Promise<Response> {
	const t0 = Date.now();
	const href = url.href;
	try {
		const entry = await entryForUrl(manifestPathOf(href));
		// 未登记 / 非 GET / nocache：不接管
		if (!entry || req.method !== "GET" || entry.pragmas.nocache)
			return fetch(req);

		const cache = await getCache();
		// 独立 TTL 再校验仅用于无 hash 条目（外部资源）；
		// 有 hash 条目跟随清单更新（sync 按 hash diff 重下载），不做独立检查
		const ttlMs =
			entry.hash === ""
				? (entry.pragmas.ttl ?? HASHLESS_DEFAULT_TTL_SEC) * 1000
				: 0;

		// 后台再校验：不阻塞当前响应，成功后覆盖缓存并续期
		const revalidate = async (): Promise<void> => {
			try {
				const fresh = await scheduledFetch(
					href,
					P.IDLE,
					{ cache: cacheModeFor("normal") },
					QUEUE_TIMEOUT_MS,
				);
				if (fresh?.ok && fresh.type !== "opaque") {
					await cache.put(href, fresh.clone()).catch(() => undefined);
					if (ttlMs) await writeTtl(href, ttlMs);
					markNetOk();
				}
			} catch {
				/* 后台刷新失败就用刚返回的旧副本 */
			}
		};

		const hit = await cache
			.match(href, { ignoreVary: MATCH_IGNORE_VARY })
			.catch(() => undefined);
		if (hit) {
			// 条目 ttl 过期 → stale-while-revalidate
			if (ttlMs && !entry.pragmas.permanent) {
				const expiry = await readTtl(href);
				if (!expiry || expiry < Date.now()) ctx.waitUntil(revalidate());
			}
			const ms = Date.now() - t0;
			mark("cache", ms, req.url, req.destination);
			return hit;
		}

		const priority = priorityOf({ request: req, clientId: ctx.clientId });
		const res = await scheduledFetch(
			href,
			priority,
			{ cache: cacheModeFor("normal") },
			queueTimeoutFor(priority),
		);
		markNetOk();
		// 只缓存可读响应（cors/basic）；opaque 的 body 不可读，原样放行
		if (res.ok && res.type !== "opaque") {
			await cache.put(href, res.clone()).catch(() => undefined);
			if (ttlMs) await writeTtl(href, ttlMs);
		}
		const ms = Date.now() - t0;
		mark("network", ms, req.url, req.destination);
		return res;
	} catch {
		markNetFail();
		// 离线 / 网络失败：缓存里还有副本就用它，否则标准离线响应
		const cache = await getCache();
		const hit = await cache
			.match(href, { ignoreVary: MATCH_IGNORE_VARY })
			.catch(() => undefined);
		if (hit) return hit;
		return offlineResponse(req as ReqLike);
	}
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
		await syncManifestOnly();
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
