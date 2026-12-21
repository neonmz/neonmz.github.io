/* ==========================================================================
 * swup.ts —— 在 swup 层复现「多语言劫持」
 *
 * Service Worker 已经能在 fetch 层把 /about/ 这类逻辑路径换成 /about/{lang}/
 * 的内容；但 SW 可能没接管（首屏、开发环境、浏览器不支持、被 bypass），
 * 而且 swup 自己的缓存在切换语言后仍然是旧的。所以这里在客户端路由层再做一遍：
 *
 *  1) content:replace（before）—— 在容器被替换前翻译新文档，避免「先默认语言后改写」
 *  2) page:load（replace）—— 逻辑路径 → 按当前语言 + fallback 选版本，
 *     内容取该版本，URL 保持不变（真正的劫持，不是重定向）
 *  3) page:view —— 兜底同步 <html lang> 与文章语言版本切换器
 *  4) i18n:change —— 语言切换后清缓存，并在必要时把当前页换成新语言版本
 *
 * 版本表来自构建期产出的 /lang-index.json（见 utils/post-i18n.ts）。
 * ========================================================================== */

import {
	type LangIndexShard,
	langIndexKey,
	langIndexShardOf,
} from "@utils/lang-index";
import { url } from "@utils/url-utils";
import { siteConfig } from "@/config";
import {
	applyLanguage,
	applyLanguageToDocument,
	getContentLanguageFromUrl,
	getCurrentLanguage,
} from "./client";
import { pickLanguage, sameLang } from "./lang-core";

/* ------------------------------ 类型 ------------------------------ */

interface LangIndexV2 {
	version: 2;
	defaultLang: string;
	fallback: string[];
	logical: string[];
	groups: Record<string, string>[];
	pages: Record<string, number>;
}

interface LoadedLangIndex {
	version: 2 | 3;
	defaultLang: string;
	fallback: string[];
	/** v2 旧版整体索引（兼容旧部署）；v3 为 null */
	legacy: LangIndexV2 | null;
	legacyLogicalSet: Set<string>;
	/** v3 分片地址（如 /lang-index/0.json） */
	shards: string[];
	shardCache: Map<number, Promise<LangIndexShard | null>>;
}

interface LangIndexLookup {
	versions: Record<string, string> | null;
	logical: boolean;
}

interface SwupPageLike {
	url: string;
	html: string;
}

interface SwupVisitLike {
	to: { url: string; document?: Document };
	meta: Record<string, unknown>;
	cache: { read: boolean; write: boolean };
}

interface PageLoadArgs {
	options?: Record<string, unknown>;
	page?: SwupPageLike;
	cache?: boolean;
}

type DefaultPageLoad = (
	visit: SwupVisitLike,
	args: PageLoadArgs,
) => Promise<SwupPageLike>;

export interface SwupLike {
	hooks: {
		before(
			hook: "content:replace",
			handler: (visit: SwupVisitLike) => void,
		): void;
		on(
			hook: "content:replace" | "page:view",
			handler: (visit: SwupVisitLike) => void,
		): void;
		replace(hook: "page:load", handler: PageLoadHandler): void;
	};
	cache: {
		get(path: string): SwupPageLike | undefined;
		clear(): void;
	};
	fetchPage(
		path: string,
		options?: Record<string, unknown>,
	): Promise<SwupPageLike>;
	navigate(path: string, options?: Record<string, unknown>): void;
}

type PageLoadHandler = (
	visit: SwupVisitLike,
	args: PageLoadArgs,
	defaultHandler: DefaultPageLoad,
) => Promise<SwupPageLike>;

/* ------------------------------ 版本表 ------------------------------ */

let indexPromise: Promise<LoadedLangIndex | null> | null = null;

function parseLangIndexPayload(payload: unknown): LoadedLangIndex | null {
	if (!payload || typeof payload !== "object") return null;
	const raw = payload as Record<string, unknown>;
	const defaultLang =
		typeof raw.defaultLang === "string" ? raw.defaultLang : "";
	const fallback = Array.isArray(raw.fallback)
		? raw.fallback.filter((item): item is string => typeof item === "string")
		: [];

	if (raw.version === 2) {
		if (
			!Array.isArray(raw.logical) ||
			!Array.isArray(raw.groups) ||
			!raw.pages ||
			typeof raw.pages !== "object"
		) {
			return null;
		}
		const legacy = raw as unknown as LangIndexV2;
		return {
			version: 2,
			defaultLang,
			fallback,
			legacy,
			legacyLogicalSet: new Set(legacy.logical.map(langIndexKey)),
			shards: [],
			shardCache: new Map(),
		};
	}

	if (raw.version === 3) {
		if (!Array.isArray(raw.shards)) return null;
		const shards = raw.shards.filter(
			(item): item is string => typeof item === "string",
		);
		return {
			version: 3,
			defaultLang,
			fallback,
			legacy: null,
			legacyLogicalSet: new Set(),
			shards,
			shardCache: new Map(),
		};
	}
	return null;
}

function loadLangIndex(): Promise<LoadedLangIndex | null> {
	indexPromise ??= fetch(url("/lang-index.json"), {
		headers: { accept: "application/json" },
	})
		.then(async (response) => {
			if (!response.ok) return null;
			return parseLangIndexPayload(await response.json());
		})
		.catch(() => null);
	return indexPromise;
}

function loadLangShard(
	index: LoadedLangIndex,
	shardIndex: number,
): Promise<LangIndexShard | null> {
	const shardPath = index.shards[shardIndex];
	if (!shardPath) return Promise.resolve(null);
	const existing = index.shardCache.get(shardIndex);
	if (existing) return existing;
	const src = /^https?:\/\//i.test(shardPath) ? shardPath : url(shardPath);
	const job = fetch(src, { headers: { accept: "application/json" } })
		.then(async (response) => {
			if (!response.ok) return null;
			const data = (await response.json()) as Partial<LangIndexShard>;
			if (
				!Array.isArray(data.logical) ||
				!Array.isArray(data.groups) ||
				!data.pages ||
				typeof data.pages !== "object"
			) {
				return null;
			}
			return {
				logical: data.logical.filter(
					(item): item is string => typeof item === "string",
				),
				groups: data.groups as Record<string, string>[],
				pages: data.pages as Record<string, number>,
			};
		})
		.catch(() => null);
	index.shardCache.set(shardIndex, job);
	return job;
}

function splitPath(value: string): { pathname: string; search: string } {
	const index = value.indexOf("?");
	if (index < 0) return { pathname: value, search: "" };
	return { pathname: value.slice(0, index), search: value.slice(index) };
}

const trimSlash = (value: string): string => value.replace(/\/+$/, "") || "/";

function sameUrlPath(a: string, b: string): boolean {
	return trimSlash(splitPath(a).pathname) === trimSlash(splitPath(b).pathname);
}

/** 读取 URL 上的 ?lang=xx 强制覆盖（不修改全局语言） */
function langFromSearch(search: string): string | null {
	if (!search) return null;
	const raw = new URLSearchParams(search).get("lang");
	const lang = raw?.trim();
	return lang ? lang : null;
}

/** 去掉 query 里的 lang 参数（保留其它参数），用于请求具体版本路径 */
function stripLangParam(search: string): string {
	if (!search) return "";
	const params = new URLSearchParams(search);
	params.delete("lang");
	const rest = params.toString();
	return rest ? `?${rest}` : "";
}

function lookupLegacyVersions(
	index: LangIndexV2,
	pathname: string,
): Record<string, string> | null {
	const direct =
		index.pages[pathname] ?? index.pages[`${trimSlash(pathname)}/`];
	if (direct !== undefined) return index.groups[direct] ?? null;
	const target = trimSlash(pathname);
	for (const [key, id] of Object.entries(index.pages)) {
		if (trimSlash(key) === target) return index.groups[id] ?? null;
	}
	return null;
}

/**
 * 在索引里查找路径所属翻译组：
 *   - v2：整张表同步查；
 *   - v3：按路径哈希定位分片按需加载；未命中时兜底扫描其它分片。
 * logical 表示该路径是否是「逻辑路径」（参与语言劫持）。
 */
async function lookupLangIndex(
	index: LoadedLangIndex,
	pathname: string,
): Promise<LangIndexLookup | null> {
	if (index.version === 2 && index.legacy) {
		const versions = lookupLegacyVersions(index.legacy, pathname);
		return {
			versions,
			logical: index.legacyLogicalSet.has(trimSlash(pathname)),
		};
	}
	if (!index.shards.length) return null;
	const key = langIndexKey(pathname);
	const count = index.shards.length;
	const checkShard = async (
		shardIndex: number,
	): Promise<LangIndexLookup | "miss" | null> => {
		const shard = await loadLangShard(index, shardIndex);
		if (!shard) return null;
		const local = shard.pages[key];
		if (local === undefined) return "miss";
		const versions = shard.groups[local] ?? null;
		if (!versions) return "miss";
		return {
			versions,
			logical: shard.logical.some((item) => langIndexKey(item) === key),
		};
	};
	const preferred = langIndexShardOf(key, count);
	const first = await checkShard(preferred);
	if (first && first !== "miss") return first;
	// 兜底：路径写法差异 / 旧缓存分片布局导致哈希不命中时顺序扫描
	for (let i = 0; i < count; i++) {
		if (i === preferred) continue;
		const hit = await checkShard(i);
		if (hit && hit !== "miss") return hit;
	}
	return null;
}

export interface LanguageVersionHit {
	/** 要请求的路径（语言版本，含原 query） */
	path: string;
	/** 选中的语言 */
	lang: string;
	/** 是否发生了回退（选中的语言 ≠ 当前 UI 语言） */
	fallback: boolean;
	/** 请求的路径是否是逻辑路径（决定切换语言时要不要改 URL） */
	logical: boolean;
}

/**
 * 解析「这个路径在当前语言下应该显示哪个版本」。
 * @param pathname 目标路径（可带 query）
 * @param lang 当前 UI 语言
 * @param onlyLogical 只对逻辑路径生效（劫持用）；否则具体版本路径也能解析（切换语言用）
 */
export async function resolveLanguageVersion(
	pathname: string,
	lang: string,
	onlyLogical = true,
): Promise<LanguageVersionHit | null> {
	const index = await loadLangIndex();
	if (!index) return null;

	const { pathname: bare, search } = splitPath(pathname);
	const lookup = await lookupLangIndex(index, bare);
	if (!lookup) return null;
	const { versions, logical } = lookup;
	if (onlyLogical && !logical) return null;
	if (!versions) return null;

	// ?lang=xx 优先级高于当前全局 UI 语言：强制显示指定版本
	const requested = langFromSearch(search) ?? lang;
	const choice = pickLanguage(Object.keys(versions), requested, {
		defaultLang: index.defaultLang || siteConfig.lang,
		fallback: index.fallback ?? [],
	});
	if (!choice) return null;

	const target = versions[choice.lang];
	if (!target) return null;

	return {
		// 具体版本请求不再携带 lang，避免缓存键重复；历史 URL 仍由 visit.to.url 保留
		path: `${target}${stripLangParam(search)}`,
		lang: choice.lang,
		fallback: choice.fallback,
		logical,
	};
}

/* ------------------------------ hooks ------------------------------ */

let registered = false;

/**
 * 注册 i18n 相关的 swup hook。重复调用是安全的（只注册一次）。
 */
export function registerSwupI18nHooks(swup: SwupLike): void {
	if (registered) return;
	registered = true;

	// ① 交换前翻译：此时新文档还没进 DOM，翻译不会被看到中间态
	swup.hooks.before("content:replace", (visit) => {
		const doc = visit.to.document;
		if (!doc) return;
		const uiLang = getCurrentLanguage();
		applyLanguageToDocument(
			doc,
			uiLang,
			getContentLanguageFromUrl(visit.to.url, uiLang),
		);
	});

	// ② 语言版本劫持：内容取语言版本，URL 保持逻辑路径
	swup.hooks.replace("page:load", async (visit, args, defaultHandler) => {
		const target = await resolveLanguageVersion(
			visit.to.url,
			getCurrentLanguage(),
		).catch(() => null);

		if (!target || sameUrlPath(target.path, visit.to.url)) {
			return defaultHandler(visit, args);
		}

		visit.meta.langVersion = target;
		try {
			const cached = visit.cache.read ? swup.cache.get(target.path) : undefined;
			const page = cached ?? (await swup.fetchPage(target.path, args?.options));
			if (!page?.html) throw new Error("empty language version");
			// url 用逻辑路径：swup 据此判断「不需要改 history」
			return { url: visit.to.url, html: page.html };
		} catch {
			// 版本取不到就退回正常流程，别把导航搞挂
			return defaultHandler(visit, args);
		}
	});

	// ③ 交换后兜底：<html lang>、文章语言版本切换器、第三方组件
	swup.hooks.on("page:view", () => {
		applyLanguage(getCurrentLanguage());
	});

	// ④ 切换语言：清掉按旧语言缓存的页面，必要时把当前页换成新语言版本
	document.addEventListener("i18n:change", (event) => {
		swup.cache.clear();
		const detail = (event as CustomEvent<{ lang?: string }>).detail;
		const lang = detail?.lang ?? getCurrentLanguage();
		void switchCurrentPageLanguage(swup, lang);
	});

	// ⑤ 首屏：URL 带 ?lang=xx（或全局语言与首屏内容不一致）时，补一次劫持
	void applyInitialLanguageVersion(swup);
}

/**
 * 首屏兜底：SW 没接管时，直接访问 /posts/xxx/?lang=en 或带全局语言
 * 仍然显示默认语言 HTML。这里对比 data-page-lang 与解析结果，不一致就重导航一次。
 */
async function applyInitialLanguageVersion(swup: SwupLike): Promise<void> {
	const current = window.location.pathname + window.location.search;
	const target = await resolveLanguageVersion(
		current,
		getCurrentLanguage(),
		true,
	).catch(() => null);
	if (!target) return;

	const shown =
		document
			.querySelector<HTMLElement>("[data-page-lang]")
			?.dataset.pageLang?.trim() ?? "";
	if (sameLang(shown, target.lang)) return;

	swup.navigate(current, { cache: false });
}

/**
 * 全局语言切换后，如果当前页存在该语言的版本，就地重新导航一次。
 * 会移除 URL 上的 ?lang=，让全局语言重新决定版本。
 */
async function switchCurrentPageLanguage(
	swup: SwupLike,
	lang: string,
): Promise<void> {
	const url = new URL(window.location.href);
	url.searchParams.delete("lang");
	const current = url.pathname + url.search;

	const target = await resolveLanguageVersion(current, lang, false).catch(
		() => null,
	);
	if (!target) {
		// 当前页没有多语言版本，但 URL 上可能残留 ?lang=，重新导航一次把它清掉
		if (url.search !== window.location.search) {
			swup.navigate(current, { cache: false });
		}
		return;
	}

	// 逻辑路径保持不变（内容由 hook 劫持）；具体版本路径则跳到新语言的版本。
	// 两种情况都用同一 URL 语义：逻辑路径原地重绘不增加历史记录。
	const next = target.logical ? current : target.path;
	// 只重绘，不写缓存：下一次导航仍会重新解析版本
	swup.navigate(next, { cache: false });
}
