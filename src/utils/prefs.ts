/**
 * 控制面板的客户端偏好：读取 / 持久化 / 立即生效 / 同步给 Service Worker。
 *
 * 存储策略：
 *  - 主题色、明暗模式、语言沿用站点原有的 key（hue / theme / language），
 *    这样 Layout 里的首屏内联脚本无需改动就能继续工作；
 *  - 其余新选项统一存在 neon:prefs 这一个 JSON 里，方便整体导出 / 导入。
 *
 * 注意：本模块不做任何「读 storage 就自动应用」的副作用，应用时机由
 * initPrefs() / updatePrefs() 显式控制，避免 SSR 与 hydration 阶段互相打架。
 */

import { DEFAULT_THEME } from "@constants/constants";
import {
	getDefaultHue,
	getHue,
	getStoredTheme,
	setHue,
	setTheme,
} from "@utils/setting-utils";
import { get, type Writable, writable } from "svelte/store";
import { twikooLanguages } from "@/components/twikoo/i18n/languages";
import { siteConfig } from "@/config";
import type { CommentLanguagePref, SupportedLanguage } from "@/i18n/client";
import {
	applyCommentLanguage,
	getCurrentLanguage,
	setLanguage,
} from "@/i18n/client";
import {
	refresh,
	setSyncInterval,
	setPrefs as swSetPrefs,
} from "@/sw/register";
import type { LIGHT_DARK_MODE } from "@/types/config";
import { DEFAULT_SW_PREFS, type SwPrefs, sanitizeSwPrefs } from "@/types/prefs";

/** 新选项的存储键；主题色 / 明暗 / 语言仍用原有键 */
export const PREFS_STORAGE_KEY = "neon:prefs";
/** 页面侧自动检查更新的默认间隔，与 src/sw/register.ts 的默认值一致 */
export const SW_SYNC_INTERVAL_MS: number = 60 * 1000;

export interface LocalPrefs {
	/** 显示随机背景图 */
	background: boolean;
	/** 背景图模糊半径（px） */
	backgroundBlur: number;
	/** 减少动效（无障碍） */
	reduceMotion: boolean;
	/** 代码块自动换行 */
	codeWrap: boolean;
	/** Mermaid 图表使用站点卡片底色（关闭后遵循 Mermaid 自带配色） */
	mermaidTransparent: boolean;
	/** MoeCounter 主题目录名 */
	moeTheme: string;
	/** MoeCounter 数字高度（px） */
	moeHeight: number;
	/** 评论区（Twikoo）语言；"auto" 表示跟随界面语言 */
	commentLanguage: CommentLanguagePref;
	/** 在控制面板侧栏显示缓存 / 调试页按钮；不影响 hash 直达 */
	showExtraPages: boolean;
	/** 在导航栏右上角显示登录入口（实验功能，默认关闭） */
	showAccountEntry: boolean;
}

export const LOCAL_DEFAULTS: LocalPrefs = {
	background: true,
	backgroundBlur: 0,
	reduceMotion: false,
	codeWrap: false,
	mermaidTransparent: true,
	moeTheme: "gelbooru",
	moeHeight: 150,
	commentLanguage: "auto",
	showExtraPages: false,
	showAccountEntry: false,
};

export type Prefs = LocalPrefs &
	SwPrefs & {
		hue: number;
		theme: LIGHT_DARK_MODE;
		language: SupportedLanguage;
	};

/* ============================ 读取 ============================ */

function readStorage(): Record<string, unknown> {
	if (typeof localStorage === "undefined") return {};
	try {
		const raw = localStorage.getItem(PREFS_STORAGE_KEY);
		if (!raw) return {};
		const parsed: unknown = JSON.parse(raw);
		return parsed && typeof parsed === "object"
			? (parsed as Record<string, unknown>)
			: {};
	} catch {
		return {};
	}
}

function sanitizeLocal(raw: unknown): Partial<LocalPrefs> {
	const out: Partial<LocalPrefs> = {};
	if (!raw || typeof raw !== "object") return out;
	const r = raw as Record<string, unknown>;
	for (const key of [
		"background",
		"reduceMotion",
		"codeWrap",
		"mermaidTransparent",
		"showExtraPages",
		"showAccountEntry",
	] as const) {
		if (typeof r[key] === "boolean") out[key] = r[key];
	}
	const blur = Number(r.backgroundBlur);
	if (Number.isFinite(blur))
		out.backgroundBlur = Math.min(30, Math.max(0, Math.round(blur)));
	const height = Number(r.moeHeight);
	if (Number.isFinite(height))
		out.moeHeight = Math.min(300, Math.max(40, Math.round(height)));
	if (typeof r.moeTheme === "string" && r.moeTheme.trim())
		out.moeTheme = r.moeTheme.trim().slice(0, 32);
	const commentLang = r.commentLanguage;
	if (commentLang === "auto") {
		out.commentLanguage = "auto";
	} else if (typeof commentLang === "string") {
		// 评论区语言用 Twikoo 自带清单，与主站语言表不是一回事
		const match = twikooLanguages.find((item) => item.code === commentLang);
		if (match) out.commentLanguage = match.code;
	}
	return out;
}

/** 读取当前全部偏好（含主题色 / 明暗 / 语言） */
export function readPrefs(): Prefs {
	const raw = readStorage();
	return {
		...LOCAL_DEFAULTS,
		...sanitizeLocal(raw),
		...DEFAULT_SW_PREFS,
		...sanitizeSwPrefs(raw),
		hue: getHue(),
		theme: getStoredTheme(),
		language: getCurrentLanguage(),
	};
}

/** 全局偏好 store：组件里用 $prefs 订阅 */
export const prefs: Writable<Prefs> = writable<Prefs>(readPrefs());

/* ============================ 写入 ============================ */

function writeStorage(p: Prefs): void {
	if (typeof localStorage === "undefined") return;
	const data: Record<string, unknown> = {
		background: p.background,
		backgroundBlur: p.backgroundBlur,
		reduceMotion: p.reduceMotion,
		codeWrap: p.codeWrap,
		mermaidTransparent: p.mermaidTransparent,
		moeTheme: p.moeTheme,
		moeHeight: p.moeHeight,
		commentLanguage: p.commentLanguage,
		showExtraPages: p.showExtraPages,
		showAccountEntry: p.showAccountEntry,
		prefetchOnInstall: p.prefetchOnInstall,
		groupPrefetch: p.groupPrefetch,
		backgroundSync: p.backgroundSync,
		memoryCache: p.memoryCache,
		cacheOutsideManifest: p.cacheOutsideManifest,
		offlineFallback: p.offlineFallback,
		imageCacheMinutes: p.imageCacheMinutes,
		imageBackgroundRefresh: p.imageBackgroundRefresh,
		blockThirdParty: p.blockThirdParty,
		thirdPartyAllow: p.thirdPartyAllow,
		thirdPartyCustom: p.thirdPartyCustom,
	};
	try {
		localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(data));
	} catch {
		/* 隐私模式 / 配额不足：仅本次会话生效 */
	}
}

function pickSwPrefs(p: Prefs): SwPrefs {
	return {
		prefetchOnInstall: p.prefetchOnInstall,
		groupPrefetch: p.groupPrefetch,
		backgroundSync: p.backgroundSync,
		memoryCache: p.memoryCache,
		cacheOutsideManifest: p.cacheOutsideManifest,
		offlineFallback: p.offlineFallback,
		imageCacheMinutes: p.imageCacheMinutes,
		imageBackgroundRefresh: p.imageBackgroundRefresh,
		blockThirdParty: p.blockThirdParty,
		thirdPartyAllow: p.thirdPartyAllow,
		thirdPartyCustom: p.thirdPartyCustom,
	};
}

/* ============================ 应用 ============================ */

/** 只做 DOM 层的外观应用（可在首屏后重复调用，幂等） */
export function applyAppearance(p: Prefs): void {
	if (typeof document === "undefined") return;
	const root = document.documentElement;
	root.dataset.bg = p.background ? "on" : "off";
	// 背景图地址来自 Layout 写在 <html data-bg-pc / data-bg-mb> 上的配置。
	// 关闭时移除变量（CSS 回落到 none），从源头避免再发起图片请求。
	if (p.background) {
		const pc = root.dataset.bgPc;
		const mb = root.dataset.bgMb;
		if (pc) root.style.setProperty("--bg-image-pc", `url("${pc}")`);
		if (mb) root.style.setProperty("--bg-image-mb", `url("${mb}")`);
	} else {
		root.style.removeProperty("--bg-image-pc");
		root.style.removeProperty("--bg-image-mb");
	}
	root.style.setProperty("--bg-blur", `${p.backgroundBlur}px`);
	root.classList.toggle("reduce-motion", p.reduceMotion);
	root.dataset.codewrap = p.codeWrap ? "on" : "off";
	root.dataset.mermaid = p.mermaidTransparent ? "transparent" : "native";
}

/** 上一次下发给 SW 的偏好快照：拖滑块时避免每帧都发一条消息 */
let lastSwPrefs = "";
let lastSwInterval = -1;

/** 把缓存相关选项同步给 SW（helper 侧不读 storage，必须显式下发） */
export function syncToServiceWorker(p: Prefs): void {
	if (typeof navigator === "undefined") return;
	const swPrefs = pickSwPrefs(p);
	const interval = p.backgroundSync ? SW_SYNC_INTERVAL_MS : 0;
	const key = JSON.stringify(swPrefs);
	if (key === lastSwPrefs && interval === lastSwInterval) return;
	lastSwPrefs = key;
	lastSwInterval = interval;
	swSetPrefs(swPrefs);
	setSyncInterval(interval);
}

function notify(p: Prefs): void {
	if (typeof window === "undefined") return;
	window.dispatchEvent(new CustomEvent<Prefs>("neon:prefs", { detail: p }));
}

/** 完整应用：主题色 / 明暗 / 语言 / 外观 / SW 策略，并广播给页面上的其它组件 */
export function applyPrefs(p: Prefs): void {
	setHue(p.hue);
	setTheme(p.theme);
	if (getCurrentLanguage() !== p.language) setLanguage(p.language);
	applyAppearance(p);
	// 评论区语言是独立选项：即使界面语言没变也可能单独更新过
	applyCommentLanguage(p.language);
	syncToServiceWorker(p);
	notify(p);
}

/** 去掉 URL 上的 _t，拿到 SW 缓存用的原始 URL */
function withoutCacheBuster(value: string): string {
	try {
		const u = new URL(value, location.href);
		u.searchParams.delete("_t");
		return u.toString();
	} catch {
		return value;
	}
}

/**
 * 立即换一张随机背景图。
 *
 * 背景图是固定 URL（随机图由服务端每次返回不同图片），SW 以完整 URL 作为
 * opaque 缓存 key。给当前页 data-bg-* 加时间戳只会让当前页换图：其它页面
 * （包括 soft nav 后的页面）SSR 出来的仍是原始 URL，会命中旧缓存。
 *
 * 所以这里只让 SW 用 reload 强刷「原始 URL」的缓存，等 refreshed 回执后
 * reload 当前页。所有页面都用同一个原始 URL，命中同一份新缓存，不做广播；
 * 其它已打开的页面等它们下次导航 / 刷新即可。
 */
export async function refreshBackgroundImage(): Promise<void> {
	if (typeof document === "undefined") return;
	const root = document.documentElement;
	const originals = [root.dataset.bgPc, root.dataset.bgMb]
		.filter((v): v is string => !!v)
		.map(withoutCacheBuster);
	if (!originals.length) throw new Error("no background url");

	// opaque 图片要跨域 no-cors；SW 用 reload 绕过 HTTP 缓存重取并覆盖原始 key。
	// 等 refreshed 回执：全部成功才 reload，否则抛错交给调用方提示。
	const results = await refresh(originals, {
		destination: "image",
		mode: "no-cors",
		credentials: "omit",
	});
	if (!results.length || results.some((r) => !r.ok)) {
		throw new Error("background refresh failed");
	}
	location.reload();
}

/**
 * 初始化：读取已保存偏好并应用。
 * Layout 首屏脚本与面板挂载时都会调用，重复调用是安全的。
 */
export function initPrefs(): Prefs {
	const p = readPrefs();
	prefs.set(p);
	applyPrefs(p);
	return p;
}

function sanitizeMerge(base: Prefs, patch: Partial<Prefs>): Prefs {
	const merged = { ...base, ...patch } as Prefs;
	const local = sanitizeLocal(merged);
	const sw = sanitizeSwPrefs(merged);
	const hue = Number(merged.hue);
	const theme = merged.theme;
	return {
		...LOCAL_DEFAULTS,
		...local,
		...DEFAULT_SW_PREFS,
		...sw,
		hue: Number.isFinite(hue)
			? Math.min(360, Math.max(0, Math.round(hue)))
			: base.hue,
		theme:
			theme === "light" || theme === "dark" || theme === "auto"
				? theme
				: base.theme,
		language: merged.language || base.language,
	};
}

/** 修改部分偏好：持久化 + 立即生效 */
export function updatePrefs(patch: Partial<Prefs>): Prefs {
	const next = sanitizeMerge(get(prefs), patch);
	prefs.set(next);
	writeStorage(next);
	applyPrefs(next);
	return next;
}

/** 恢复全部默认值 */
export function resetPrefs(): Prefs {
	const next: Prefs = {
		...LOCAL_DEFAULTS,
		...DEFAULT_SW_PREFS,
		hue: getDefaultHue(),
		theme: DEFAULT_THEME,
		language: siteConfig.lang,
	};
	prefs.set(next);
	writeStorage(next);
	applyPrefs(next);
	return next;
}

/* ============================ 导入 / 导出 ============================ */

/** 导出为可读 JSON（含主题色 / 明暗 / 语言） */
export function exportPrefs(): string {
	return JSON.stringify(get(prefs), null, 2);
}

/** 从 JSON 导入；成功返回 true */
export function importPrefs(text: string): boolean {
	try {
		const parsed: unknown = JSON.parse(text);
		if (!parsed || typeof parsed !== "object") return false;
		updatePrefs(parsed as Partial<Prefs>);
		return true;
	} catch {
		return false;
	}
}
