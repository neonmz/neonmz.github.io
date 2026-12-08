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

import { url } from "@utils/url-utils";
import { siteConfig } from "@/config";
import {
	applyLanguage,
	applyLanguageToDocument,
	getCurrentLanguage,
} from "./client";
import { pickLanguage } from "./lang-core";

/* ------------------------------ 类型 ------------------------------ */

interface LangIndexPayload {
	version: number;
	defaultLang: string;
	fallback: string[];
	logical: string[];
	pages: Record<string, Record<string, string>>;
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

let indexPromise: Promise<LangIndexPayload | null> | null = null;

function loadLangIndex(): Promise<LangIndexPayload | null> {
	indexPromise ??= fetch(url("/lang-index.json"), {
		headers: { accept: "application/json" },
	})
		.then(async (response) => {
			if (!response.ok) return null;
			const payload = (await response.json()) as LangIndexPayload;
			return payload && payload.version === 1 ? payload : null;
		})
		.catch(() => null);
	return indexPromise;
}

function splitPath(value: string): { pathname: string; search: string } {
	const index = value.indexOf("?");
	if (index < 0) return { pathname: value, search: "" };
	return { pathname: value.slice(0, index), search: value.slice(index) };
}

const trimSlash = (value: string): string => value.replace(/\/+$/, "") || "/";

function lookupVersions(
	pages: Record<string, Record<string, string>>,
	pathname: string,
): Record<string, string> | null {
	const exact = pages[pathname] ?? pages[`${trimSlash(pathname)}/`];
	if (exact) return exact;

	const target = trimSlash(pathname);
	for (const [key, versions] of Object.entries(pages)) {
		if (trimSlash(key) === target) return versions;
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
	const logical = index.logical.some(
		(item) => trimSlash(item) === trimSlash(bare),
	);
	if (onlyLogical && !logical) return null;

	const versions = lookupVersions(index.pages, bare);
	if (!versions) return null;

	const choice = pickLanguage(Object.keys(versions), lang, {
		defaultLang: index.defaultLang || siteConfig.lang,
		fallback: index.fallback ?? [],
	});
	if (!choice) return null;

	const target = versions[choice.lang];
	if (!target) return null;
	if (trimSlash(target) === trimSlash(bare)) return null;

	return {
		path: `${target}${search}`,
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
		applyLanguageToDocument(doc, getCurrentLanguage());
	});

	// ② 语言版本劫持：内容取语言版本，URL 保持逻辑路径
	swup.hooks.replace("page:load", async (visit, args, defaultHandler) => {
		const target = await resolveLanguageVersion(
			visit.to.url,
			getCurrentLanguage(),
		).catch(() => null);

		if (!target) return defaultHandler(visit, args);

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
		const lang =
			(event as CustomEvent<{ lang?: string }>).detail?.lang ??
			getCurrentLanguage();
		void switchCurrentPageLanguage(swup, lang);
	});
}

/**
 * 语言切换后，如果当前页存在该语言的版本，就地重新导航一次。
 * 用 replace 语义（同一 URL）→ 不产生额外历史记录。
 */
async function switchCurrentPageLanguage(
	swup: SwupLike,
	lang: string,
): Promise<void> {
	const current = window.location.pathname + window.location.search;
	const target = await resolveLanguageVersion(current, lang, false).catch(
		() => null,
	);
	if (!target) return;

	// 逻辑路径保持不变（内容由 hook 劫持）；具体版本路径则跳到新语言的版本。
	// 两种情况都用同一 URL 语义：逻辑路径原地重绘不增加历史记录。
	const next = target.logical ? current : target.path;
	// 只重绘，不写缓存：下一次导航仍会重新解析版本
	swup.navigate(next, { cache: false });
}
