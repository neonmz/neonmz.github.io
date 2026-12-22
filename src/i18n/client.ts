import defaultTranslation, { siteLanguage } from "virtual:i18n-default";
import {
	type TwikooLanguage,
	twikooLanguages,
} from "@components/twikoo/i18n/languages";
import type { Writable } from "svelte/store";
import { siteConfig } from "@/config";
import { setLanguage as swSetLanguage } from "@/sw/register";
import type I18nKey from "./i18nKey";
import {
	canonicalLang,
	languageLabel,
	pickLanguage,
	resolveLanguageTag,
	type SupportedLanguage,
	sameLang,
	supportedLanguages,
	toHtmlLang,
} from "./lang-core";
import { en } from "./languages/en";
import { translateTaxonomy } from "./taxonomy";
import type { Translation } from "./translation";

export type { SupportedLanguage };
export { supportedLanguages };

const langCodeMapTwikoo: Record<SupportedLanguage, string | undefined> = {
	zh_CN: "zh-CN",
	zh_TW: "zh-TW",
	zh_HK: "zh-HK",
	en: "en",
	ja: "ja-JP",
	ko: "ko-KR",
	es: undefined,
	th: undefined,
	vi: "vi-VN",
	tr: undefined,
	id: "id-ID",
};

/**
 * 内置翻译表：站点默认语言（由 siteConfig.lang 在构建期决定，SSR 输出也是它）+ 英文兜底。
 * 其余语言通过下方懒加载器按需下载，首屏只保留这两份。
 */
const INLINE_TRANSLATIONS: Partial<Record<SupportedLanguage, Translation>> = {
	en,
	[siteLanguage]: defaultTranslation,
};

/** 懒加载语言（其余语言由 Vite 拆成独立 chunk，切换时才下载） */
type LazyLanguage = Exclude<SupportedLanguage, "en">;
const LANGUAGE_LOADERS: Record<LazyLanguage, () => Promise<Translation>> = {
	es: () => import("./languages/es").then((m) => m.es),
	id: () => import("./languages/id").then((m) => m.id),
	ja: () => import("./languages/ja").then((m) => m.ja),
	ko: () => import("./languages/ko").then((m) => m.ko),
	th: () => import("./languages/th").then((m) => m.th),
	tr: () => import("./languages/tr").then((m) => m.tr),
	vi: () => import("./languages/vi").then((m) => m.vi),
	zh_CN: () => import("./languages/zh_CN").then((m) => m.zh_CN),
	zh_HK: () => import("./languages/zh_HK").then((m) => m.zh_HK),
	zh_TW: () => import("./languages/zh_TW").then((m) => m.zh_TW),
};

/** 已加载的翻译表（内置 + 懒加载完成后的语言） */
const translations: Partial<Record<SupportedLanguage, Translation>> = {
	...INLINE_TRANSLATIONS,
};

/** 正在进行的懒加载请求（并发调用复用同一 Promise） */
const translationRequests = new Map<
	SupportedLanguage,
	Promise<Translation | null>
>();

/** 加载失败的语言（之后回退英文；组合键/输入法刷新时不会卡在默认语言兜底） */
const failedTranslations = new Set<SupportedLanguage>();

/**
 * 确保某语言翻译表已就绪。
 * 已内置 / 已加载时同步返回已完成 Promise；懒加载失败只 warn 并回退英文。
 */
function ensureTranslation(
	lang: SupportedLanguage,
): Promise<Translation | null> {
	const loaded = translations[lang];
	if (loaded) return Promise.resolve(loaded);
	const pending = translationRequests.get(lang);
	if (pending) return pending;
	const loader = LANGUAGE_LOADERS[lang as LazyLanguage];
	if (!loader) return Promise.resolve(null);
	const request = loader()
		.then((table) => {
			translations[lang] = table;
			failedTranslations.delete(lang);
			// 词典在当前页就绪后强制通知一次：懒加载期间组件可能已用兜底表渲染过
			if (getCurrentLanguage() === lang) setUiLanguage(lang, true);
			return table;
		})
		.catch((error: unknown) => {
			failedTranslations.add(lang);
			console.warn(`[i18n] ${lang} 翻译表加载失败，回退英文`, error);
			return null;
		})
		.finally(() => {
			translationRequests.delete(lang);
		});
	translationRequests.set(lang, request);
	return request;
}

function isSupportedLanguage(lang: string | null): lang is SupportedLanguage {
	return supportedLanguages.some((item) => item.code === lang);
}

/**
 * 把任意写法的语言代码（zh-cn / zh_CN / ZH-cn）收敛到站点支持的语言上。
 * 认不出来时回落到站点默认语言，保证 translate() 不会拿到空表。
 */
export function normalizeLanguage(lang: unknown): SupportedLanguage {
	const canon = canonicalLang(lang);
	if (canon === "") return siteConfig.lang;
	for (const item of supportedLanguages) {
		if (canonicalLang(item.code) === canon) return item.code;
	}
	// 同语系兜底：zh-mo → zh_CN（zh_TW / zh_HK 已精确命中，走不到这里）
	const family = canon.split("-")[0];
	for (const item of supportedLanguages) {
		if (canonicalLang(item.code).split("-")[0] === family) return item.code;
	}
	return siteConfig.lang;
}

function readStoredLanguage(): SupportedLanguage | null {
	try {
		const stored = localStorage.getItem("language");
		return isSupportedLanguage(stored) ? stored : null;
	} catch {
		return null;
	}
}

function detectBrowserLanguage(): SupportedLanguage | null {
	if (typeof navigator === "undefined") return null;
	const languages =
		Array.isArray(navigator.languages) && navigator.languages.length > 0
			? navigator.languages
			: navigator.language
				? [navigator.language]
				: [];

	for (const tag of languages) {
		const matched = resolveLanguageTag(tag);
		if (matched) return matched;
	}
	return null;
}

function getInitialLanguage(): SupportedLanguage {
	if (typeof window === "undefined") {
		return siteConfig.lang;
	}

	const stored = readStoredLanguage();
	if (stored) return stored;

	// localStorage 未设置（或值无效）：遍历浏览器语言列表，选第一个支持的语言并写回；
	// 一个都不支持时回退 siteConfig.lang。
	const detected = detectBrowserLanguage() ?? siteConfig.lang;
	try {
		localStorage.setItem("language", detected);
	} catch {
		/* 隐私模式 / 配额不足：仅本次会话生效 */
	}
	return detected;
}

export function getCurrentLanguage(): SupportedLanguage {
	return getInitialLanguage();
}

/* ======================== 评论区独立语言 ======================== */

/**
 * 评论区语言偏好存进控制面板的 neon:prefs JSON 里。
 * 这里直接读存储而不 import @utils/prefs 的常量：后者反过来 import 本模块，
 * 保持依赖单向可以避免循环引用。
 */
const PREFS_STORAGE_KEY = "neon:prefs";

function isTwikooLanguage(value: unknown): value is TwikooLanguage {
	return (
		typeof value === "string" &&
		twikooLanguages.some((item) => item.code === value)
	);
}

/** 评论区语言偏好："auto" 表示跟随界面语言，否则是 Twikoo 自带语言的任一标识 */
export type CommentLanguagePref = TwikooLanguage | "auto";

function isCommentLanguagePref(value: unknown): value is CommentLanguagePref {
	return value === "auto" || isTwikooLanguage(value);
}

/** 读取评论区语言偏好；缺失 / 非法值一律回落 "auto" */
export function readCommentLanguagePref(): CommentLanguagePref {
	if (typeof localStorage === "undefined") return "auto";
	try {
		const raw = localStorage.getItem(PREFS_STORAGE_KEY);
		if (!raw) return "auto";
		const parsed: unknown = JSON.parse(raw);
		if (!parsed || typeof parsed !== "object") return "auto";
		const value = (parsed as Record<string, unknown>).commentLanguage;
		return isCommentLanguagePref(value) ? value : "auto";
	} catch {
		return "auto";
	}
}

/**
 * 评论区实际生效的 Twikoo 语言标识：
 * auto 时跟随界面语言（经 langCodeMapTwikoo 映射），否则用独立设置。
 * 界面语言没有对应词表（es / th / tr）时回落英文。
 */
export function resolveCommentLanguage(
	uiLang: SupportedLanguage = getCurrentLanguage(),
): string {
	const pref = readCommentLanguagePref();
	return pref === "auto" ? (langCodeMapTwikoo[uiLang] ?? "en") : pref;
}

/** 只重载评论区的语言（不改界面语言）；面板单独切换评论区语言时调用 */
function hasCommentMount(): boolean {
	return (
		typeof document !== "undefined" &&
		document.querySelector("#comments, .twikoo") !== null
	);
}

/**
 * 按需加载 Twikoo 评论区语言运行时。
 * 只在实际存在评论区挂载点时请求，避免首页/归档等页面下载评论词表。
 */
function loadTwikooLanguage(lang: string): void {
	if (!hasCommentMount()) return;
	void import("@components/twikoo/i18n")
		.then((mod) => mod.loadLanguage({ lang }))
		.catch((error: unknown) => {
			console.warn("[i18n] 评论区语言包加载失败", error);
		});
}

export function applyCommentLanguage(
	uiLang: SupportedLanguage = getCurrentLanguage(),
): void {
	if (typeof document === "undefined") return;
	// resolveCommentLanguage 已返回 Twikoo 语言标识，别再套一层映射
	loadTwikooLanguage(resolveCommentLanguage(uiLang));
}

/**
 * 读取 URL 上的 ?lang=xx 作为「内容语言」覆盖（不改全局 UI 语言）。
 * 只接受站点支持的语言；未知值回落到 fallback。
 */
export function getContentLanguageFromUrl(
	href: string,
	fallback: SupportedLanguage,
): SupportedLanguage {
	const raw = new URL(href, "https://example.com").searchParams
		.get("lang")
		?.trim();
	if (!raw) return fallback;

	const canon = canonicalLang(raw);
	const exact = supportedLanguages.find(
		(item) => canonicalLang(item.code) === canon,
	);
	if (exact) return exact.code;

	const family = canon.split("-")[0];
	const familyMatch = supportedLanguages.find(
		(item) => canonicalLang(item.code).split("-")[0] === family,
	);
	return familyMatch?.code ?? fallback;
}

let storeLanguage: SupportedLanguage = getInitialLanguage();

/**
 * 语言 store：与 Svelte `writable` 接口一致，但 set 时总是通知订阅者，
 * 使「切换语言」与「懒加载词典就绪」都能触发组件重渲染。
 */
function createLanguageStore(
	initial: SupportedLanguage,
): Writable<SupportedLanguage> {
	let value = initial;
	const subscribers = new Set<(value: SupportedLanguage) => void>();
	const store: Writable<SupportedLanguage> = {
		subscribe(run) {
			subscribers.add(run);
			run(value);
			return () => {
				subscribers.delete(run);
			};
		},
		set(next) {
			value = next;
			for (const run of subscribers) run(value);
		},
		update(updater) {
			store.set(updater(value));
		},
	};
	return store;
}

function setUiLanguage(lang: SupportedLanguage, force = false): void {
	if (!force && storeLanguage === lang) return;
	storeLanguage = lang;
	language.set(lang);
}

export const language: Writable<SupportedLanguage> =
	createLanguageStore(storeLanguage);

/** 未加载完成（或加载失败）时兜底显示的文字表：优先站点默认语言（与 SSR 一致），否则英文 */
function fallbackTranslation(): Translation {
	const inline =
		INLINE_TRANSLATIONS[siteLanguage as keyof typeof INLINE_TRANSLATIONS];
	return (
		translations[siteLanguage as keyof typeof translations] ??
		inline ??
		translations[normalizeLanguage(siteConfig.lang)] ??
		en
	);
}

export function translate(
	key: I18nKey,
	lang: SupportedLanguage = getInitialLanguage(),
): string {
	const table = translations[lang];
	if (table) return table[key] || en[key] || "";
	if (failedTranslations.has(lang)) return en[key] || "";
	return fallbackTranslation()[key] || en[key] || "";
}

/**
 * 把一棵 DOM 子树里的 i18n 标记翻译成目标语言。
 * 既用于当前文档，也用于 swup 送进来的「尚未挂载的」新文档 ——
 * 后者是关键：在容器被替换之前翻译，避免先看到默认语言再被改写。
 */
export function applyLanguageToDocument(
	root: ParentNode,
	lang: SupportedLanguage,
	contentLang: SupportedLanguage = lang,
): void {
	if (!translations[lang] && !failedTranslations.has(lang)) {
		// 词典还在加载：保留 SSR 的默认语言文本，避免写入兜底语言；加载完成后 applyLanguage 会重跑
		void ensureTranslation(lang);
		return;
	}
	for (const element of root.querySelectorAll<HTMLElement>("[data-i18n-key]")) {
		const key = element.dataset.i18nKey as I18nKey | undefined;
		if (key) {
			element.textContent = translate(key, lang);
		}
	}
	for (const element of root.querySelectorAll<HTMLElement>(
		"[data-i18n-aria-key]",
	)) {
		const key = element.dataset.i18nAriaKey as I18nKey | undefined;
		if (key) {
			element.setAttribute("aria-label", translate(key, lang));
		}
	}

	// 列表卡片和文章末尾的前后篇都属于「内容」，跟随内容语言
	applyPostCardLanguage(root, contentLang);
	applyPostNavLanguage(root, contentLang);
	applyTaxonomyLanguage(root, contentLang);
}

/** 按当前语言更新 tag / category 的显示文本，URL / 筛选键保持原文 */
export function applyTaxonomyLanguage(
	root: ParentNode,
	lang: SupportedLanguage,
): void {
	for (const element of root.querySelectorAll<HTMLElement>(
		"[data-taxonomy-kind][data-taxonomy-key]",
	)) {
		const kind = element.dataset.taxonomyKind;
		const key = element.dataset.taxonomyKey;
		if ((kind !== "tag" && kind !== "category") || !key) continue;
		element.textContent = translateTaxonomy(kind, key, lang);
	}
}

/**
 * 文章末尾上一篇 / 下一篇卡片：标题按当前语言切换，
 * 链接带上 ?lang=xx，让跳转后的文章继续显示该语言版本。
 */
export function applyPostNavLanguage(
	root: ParentNode,
	lang: SupportedLanguage,
): void {
	if (typeof window === "undefined") return;

	for (const nav of root.querySelectorAll<HTMLElement>(
		"[data-post-nav-link]",
	)) {
		let titles: Record<string, string> = {};
		try {
			titles = nav.dataset.postNavTitles
				? (JSON.parse(nav.dataset.postNavTitles) as Record<string, string>)
				: {};
		} catch {
			titles = {};
		}

		const available = Object.keys(titles);
		if (available.length > 0) {
			const choice = pickLanguage(available, lang, {
				defaultLang: siteConfig.lang,
			});
			const title = choice ? titles[choice.lang] : undefined;
			const titleEl = nav.querySelector<HTMLElement>("[data-post-nav-title]");
			if (titleEl && title) titleEl.textContent = title;
		}

		const href = nav.getAttribute("href");
		if (!href || href === "#") continue;
		const url = new URL(href, window.location.href);
		url.searchParams.set("lang", lang);
		const next = `${url.pathname}${url.search}${url.hash}`;
		if (next !== href) nav.setAttribute("href", next);
	}
}

interface PostLangText {
	lang: string;
	title: string;
	description?: string;
}

function readPostLangTexts(raw: string | undefined): PostLangText[] {
	if (!raw) return [];
	try {
		const parsed: unknown = JSON.parse(raw);
		if (!Array.isArray(parsed)) return [];
		return parsed.filter(
			(item): item is PostLangText =>
				typeof item === "object" &&
				item !== null &&
				typeof (item as PostLangText).lang === "string" &&
				typeof (item as PostLangText).title === "string",
		);
	} catch {
		return [];
	}
}

/**
 * 列表卡片的标题/描述按当前语言切换。
 * 服务端只渲染默认语言代表条目的文本，其余语言版本放在 data-post-lang-texts 里。
 */
export function applyPostCardLanguage(
	root: ParentNode,
	lang: SupportedLanguage,
): void {
	for (const card of root.querySelectorAll<HTMLElement>(
		"[data-post-lang-texts]",
	)) {
		const texts = readPostLangTexts(card.dataset.postLangTexts);
		if (texts.length === 0) continue;

		const choice = pickLanguage(
			texts.map((item) => item.lang),
			lang,
			{ defaultLang: siteConfig.lang },
		);
		if (!choice) continue;

		const text = texts.find((item) => sameLang(item.lang, choice.lang));
		if (!text) continue;

		const titleEl = card.querySelector<HTMLElement>("[data-post-title]");
		if (titleEl) titleEl.textContent = text.title;

		const descEl = card.querySelector<HTMLElement>("[data-post-description]");
		if (descEl && text.description) descEl.textContent = text.description;
	}
}

/**
 * 同步文章语言版本切换器的选中态与 fallback 提示。
 * 服务端不知道访客的语言（存在 localStorage），所以这部分只能在客户端补。
 */
export function applyPostLanguageSwitch(lang: SupportedLanguage): void {
	if (typeof document === "undefined") {
		return;
	}

	for (const switcher of document.querySelectorAll<HTMLElement>(
		"[data-post-language-switch]",
	)) {
		const available = (switcher.dataset.postLanguages ?? "")
			.split(",")
			.map((code) => code.trim())
			.filter(Boolean);
		// data-post-lang 是「当前页实际渲染的语言」，不是访客的 UI 语言
		const shown = switcher.dataset.postLang?.trim() ?? "";
		const hasCurrent = available.some((code) => sameLang(code, lang));

		for (const link of switcher.querySelectorAll<HTMLElement>("[data-lang]")) {
			const active = sameLang(link.dataset.lang ?? "", shown);
			link.dataset.active = active ? "true" : "false";
			link.setAttribute("aria-current", active ? "true" : "false");
		}

		const hint = switcher.querySelector<HTMLElement>(
			"[data-post-language-fallback]",
		);
		if (!hint) continue;
		// 当前语言没有这个文章的版本 → 提示「已回退到 xx」
		hint.hidden = hasCurrent || available.length === 0;
		const label = hint.querySelector<HTMLElement>("[data-fallback-lang]");
		if (label) {
			label.textContent = languageLabel(shown || lang);
		}
	}
}

/**
 * <html lang> 取「内容语言」而不是「UI 语言」：
 * 文章回退到别的语言时，正文语言的标注必须跟着正文走。
 */
function resolveDocumentLang(fallback: SupportedLanguage): string {
	const declared = document
		.querySelector<HTMLElement>("[data-page-lang]")
		?.dataset.pageLang?.trim();
	return declared ? toHtmlLang(declared) : toHtmlLang(fallback);
}

/** 请求序号：并发切换/应用语言时只让最后一次生效 */
let applyToken = 0;

/** 同步应用当前语言（词典必须已就绪，或加载失败走兜底） */
function applyLanguageNow(lang: SupportedLanguage): void {
	document.documentElement.lang = resolveDocumentLang(lang);
	applyLanguageToDocument(
		document,
		lang,
		getContentLanguageFromUrl(window.location.href, lang),
	);
	applyPostLanguageSwitch(lang);

	// 评论区语言可以独立于界面语言设置；auto 时经映射跟随界面语言
	loadTwikooLanguage(resolveCommentLanguage(lang));
	swSetLanguage(lang);
}

export function applyLanguage(lang: SupportedLanguage): void {
	if (typeof document === "undefined") {
		return;
	}
	const token = ++applyToken;
	if (translations[lang]) {
		setUiLanguage(lang);
		applyLanguageNow(lang);
		return;
	}
	void ensureTranslation(lang).then(() => {
		if (token !== applyToken) return;
		setUiLanguage(lang);
		applyLanguageNow(lang);
	});
}

export function setLanguage(lang: SupportedLanguage): void {
	if (typeof document === "undefined") return;
	localStorage.setItem("language", lang);
	const token = ++applyToken;
	const finish = () => {
		if (token !== applyToken) return;
		setUiLanguage(lang);
		applyLanguageNow(lang);
		// swup 的语言版本劫持依赖「当前语言」，切换后必须让缓存失效
		document.dispatchEvent(
			new CustomEvent("i18n:change", { detail: { lang } }),
		);
	};
	if (translations[lang]) {
		finish();
		return;
	}
	void ensureTranslation(lang).then(finish);
}
