/**
 * i18n 运行时（一语言一文件 + 按需分块 + 英文兜底 + TranslationKey 类型安全）。
 *
 * **打包策略**：
 * - `en`（fallback 源）与「站点默认语言对应的 Twikoo 词表」**内置**进运行时主块；
 *   后者由构建期虚拟模块 `virtual:twikoo-locale-default` 按 `siteConfig.lang` 选择
 *   （站点默认语言在 Twikoo 没有词表时仅内置英文）；
 * - 其余语言通过动态 import 各成一个独立 chunk，运行时按需加载；
 * - 词表按用途拆分（构建期虚拟模块自动切分，源 JSON 保持上游完整结构）：
 *   - `front`：评论区所需词条（非 `ADMIN_*` + 评论内管理操作所需的 6 个 `ADMIN_*`）；
 *   - `admin`：管理后台 `TwikooAdmin` 所需词条（仅 `ADMIN_*`，独立懒加载）。
 *
 * **加载纪律**：任何加载失败（网络错误 / 404 / 解析失败）一律**回退英文并记 warn，
 * 绝不抛出、绝不阻塞渲染**；词表加载完成后再写入当前语言，Svelte store 通知组件重渲染。
 *
 * **用法**：挂载前可 `await loadLanguage(options)`；管理后台挂载前
 * `await loadAdminLanguage(options)`，运行中切换语言再次调用即可。
 */

import defaultTwikooLocale, {
	code as defaultTwikooLanguage,
} from "virtual:twikoo-locale-default";
import en from "virtual:twikoo-locale-front/en";
import { type Writable, writable } from "svelte/store";
import { type TwikooLanguage, twikooLanguages } from "./languages";
import type fullEn from "./locales/en.json";

export type { TwikooLanguage };
export { twikooLanguages };

/** 单个语言的词表 */
type Locale = Record<string, string>;

/** 翻译键真相源（来自完整 en.json，类型覆盖 front + admin 全部键） */
export type TranslationKey = keyof typeof fullEn;

/**
 * 内置语言（打进运行时主块，无需网络）：英文 fallback（front 子集）+
 * 站点默认语言对应的 Twikoo front 词表（由构建期虚拟模块按 siteConfig.lang 选择；
 * 主站语言在 Twikoo 没有词表时只有英文）。
 */
const BUILTIN: Partial<Record<TwikooLanguage, Locale>> = {
	en,
};
if (defaultTwikooLocale && defaultTwikooLanguage) {
	BUILTIN[defaultTwikooLanguage as TwikooLanguage] =
		defaultTwikooLocale as Locale;
}

/** 非内置兜底语言：动态 import，由打包器拆成独立 chunk 按需加载 */
type LazyTwikooLanguage = Exclude<TwikooLanguage, "en">;
const LAZY_LOADERS: Record<
	LazyTwikooLanguage,
	() => Promise<{ default: Locale }>
> = {
	"zh-CN": () => import("virtual:twikoo-locale-front/zh-CN"),
	"zh-HK": () => import("virtual:twikoo-locale-front/zh-HK"),
	"zh-TW": () => import("virtual:twikoo-locale-front/zh-TW"),
	"ja-JP": () => import("virtual:twikoo-locale-front/ja-JP"),
	"ko-KR": () => import("virtual:twikoo-locale-front/ko-KR"),
	"vi-VN": () => import("virtual:twikoo-locale-front/vi-VN"),
	"id-ID": () => import("virtual:twikoo-locale-front/id-ID"),
	"uz-UZ": () => import("virtual:twikoo-locale-front/uz-UZ"),
	"uz-Cyrl": () => import("virtual:twikoo-locale-front/uz-Cyrl"),
};

/** 管理后台词表（仅 ADMIN_*）：独立于 front 懒加载，只在 /admin 使用 */
const ADMIN_LOADERS: Record<
	TwikooLanguage,
	() => Promise<{ default: Locale }>
> = {
	en: () => import("virtual:twikoo-locale-admin/en"),
	"zh-CN": () => import("virtual:twikoo-locale-admin/zh-CN"),
	"zh-HK": () => import("virtual:twikoo-locale-admin/zh-HK"),
	"zh-TW": () => import("virtual:twikoo-locale-admin/zh-TW"),
	"ja-JP": () => import("virtual:twikoo-locale-admin/ja-JP"),
	"ko-KR": () => import("virtual:twikoo-locale-admin/ko-KR"),
	"vi-VN": () => import("virtual:twikoo-locale-admin/vi-VN"),
	"id-ID": () => import("virtual:twikoo-locale-admin/id-ID"),
	"uz-UZ": () => import("virtual:twikoo-locale-admin/uz-UZ"),
	"uz-Cyrl": () => import("virtual:twikoo-locale-admin/uz-Cyrl"),
};

/** 编译期守卫：twikooLanguages 漏列任一语言的内置表 / 懒加载器时此处不再满足 never */
type EnsureTwikooLanguagesListed<T extends never> = T;
export type TwikooLanguageCoverage = EnsureTwikooLanguagesListed<
	Exclude<LazyTwikooLanguage, keyof typeof LAZY_LOADERS>
>;

/** 英文兜底语言 */
const FALLBACK = "en";

/** 已加载的评论区（front）词表 */
const loadedLocales: Record<string, Locale> = {};

/** 已加载的管理后台（admin）词表 */
const adminLocales: Record<string, Locale> = {};

/** 管理后台词表加载状态（每次加载完成通知 TwikooAdmin 重渲染） */
export const adminLocaleVersion: Writable<number> = writable<number>(0);

/** 语言表（键为 ISO 小写，值为 locale 键；1.x langs 表对齐） */
const LANG_ALIASES: Record<string, string> = {
	zh: "zh-CN",
	"zh-cn": "zh-CN",
	"zh-hk": "zh-HK",
	"zh-tw": "zh-TW",
	en: "en",
	"en-us": "en",
	"en-gb": "en",
	uz: "uz-UZ",
	"uz-uz": "uz-UZ",
	"uz-cyrl": "uz-Cyrl",
	"uz-cyrl-uz": "uz-Cyrl",
	ja: "ja-JP",
	"ja-jp": "ja-JP",
	ko: "ko-KR",
	"ko-kr": "ko-KR",
	vi: "vi-VN",
	"vi-vn": "vi-VN",
	id: "id-ID",
	"id-id": "id-ID",
};

/**
 * 初始语言：站点默认语言对应的 Twikoo 词表（SSR 与首屏一致，避免英文闪烁）；
 * 没有对应词表时回退英文。客户端 onMount 后仍按用户偏好/评论区语言覆盖。
 */
const INITIAL_LANGUAGE: string = defaultTwikooLanguage || FALLBACK;

/** 当前语言（供非响应式工具函数同步读取） */
let activeLang: string = INITIAL_LANGUAGE;

/**
 * 当前语言（响应式 store；Svelte 组件模板订阅 `$commentLanguage` 即可在切换时重渲染）。
 */
export const commentLanguage: Writable<string> =
	writable<string>(INITIAL_LANGUAGE);

/** 同步写入当前语言（工具函数读取 + 通知订阅组件） */
function applyLanguage(target: string): void {
	activeLang = target;
	commentLanguage.set(target);
}

/**
 * 解析目标语言（优先级：入参 → 浏览器语言 → 英文兜底；均走别名归并）。
 * @param options 前端选项（lang）
 * @returns 归并后的语言标识
 */
function resolveLanguage(options: { lang?: string } = {}): string {
	const option = options.lang?.toLowerCase();
	const browser =
		typeof navigator === "undefined"
			? undefined
			: navigator.language?.toLowerCase();
	return (
		(option && LANG_ALIASES[option]) ||
		(browser && LANG_ALIASES[browser]) ||
		FALLBACK
	);
}

/**
 * 设置语言（1.x `setLanguage` 语义对齐）。
 *
 * 内置语言立即生效；懒加载语言在 {@link loadLanguage} 完成后切换并通知组件，
 * 加载期间保持原语言（失败则回退英文）。
 * @param options 前端选项（lang）
 */
export function setLanguage(options: { lang?: string } = {}): void {
	void loadLanguage(options);
}

/**
 * 取当前语言标识。
 * @returns 语言标识（如 `zh-CN`）
 */
export function getLanguage(): string {
	return activeLang;
}

/** 请求序号：并发切换语言时只允许最后一次请求落地 */
let requestSeq = 0;

/**
 * 按需加载当前（或指定）语言的评论区（front）词表。**失败不抛**，回退英文并记 warn。
 *
 * 内置 / 已加载语言立即生效；懒加载语言在动态 chunk 就绪后再切换当前语言，
 * 此时 {@link commentLanguage} store 变化，订阅组件自动重渲染。
 * @param options 前端选项（lang：目标语言）
 * @returns 加载完成的 Promise（无论成败都 resolve）
 */
export async function loadLanguage(
	options: { lang?: string } = {},
): Promise<void> {
	const target = resolveLanguage(options);
	const seq = ++requestSeq;
	if (BUILTIN[target as TwikooLanguage] || loadedLocales[target]) {
		applyLanguage(target);
		return;
	}
	const loader = LAZY_LOADERS[target as LazyTwikooLanguage];
	if (!loader) {
		applyLanguage(target);
		return;
	}
	try {
		const mod = await loader();
		if (seq !== requestSeq) return;
		const table = mod.default as Locale;
		if (table && typeof table === "object") {
			loadedLocales[target] = table;
		} else {
			console.warn(`[twikoo] 语言分片 ${target} 形态异常，回退英文`);
		}
	} catch (e) {
		if (seq !== requestSeq) return;
		console.warn(
			`[twikoo] 语言分片 ${target} 加载失败，回退英文：`,
			e instanceof Error ? e.message : String(e),
		);
	}
	applyLanguage(target);
}

/** 正在加载的管理后台词表请求（并发调用复用同一 Promise） */
const adminRequests = new Map<string, Promise<void>>();

/**
 * 按需加载管理后台（admin，仅 ADMIN_*）词表。**失败不抛**，记 warn 并尝试加载英文兜底。
 * 完成后递增 {@link adminLocaleVersion}，订阅它的管理面板会自动重渲染。
 * @param options 前端选项（lang：目标语言）
 */
export async function loadAdminLanguage(
	options: { lang?: string } = {},
): Promise<void> {
	const target = resolveLanguage(options);
	if (adminLocales[target]) return;
	const pending = adminRequests.get(target);
	if (pending) return pending;
	const loader = ADMIN_LOADERS[target as TwikooLanguage];
	if (!loader) return;
	const task = (async () => {
		try {
			const mod = await loader();
			const table = mod.default as Locale;
			if (!table || typeof table !== "object") {
				throw new Error("invalid admin locale table");
			}
			adminLocales[target] = table;
		} catch (e) {
			console.warn(
				`[twikoo] 管理后台词表 ${target} 加载失败，回退英文：`,
				e instanceof Error ? e.message : String(e),
			);
			if (target !== FALLBACK) {
				try {
					const mod = await ADMIN_LOADERS[FALLBACK]();
					adminLocales[FALLBACK] = mod.default as Locale;
				} catch (fallbackError) {
					console.warn(
						"[twikoo] 管理后台英文词表加载失败：",
						fallbackError instanceof Error
							? fallbackError.message
							: String(fallbackError),
					);
				}
			}
		} finally {
			adminRequests.delete(target);
			adminLocaleVersion.update((version) => version + 1);
		}
	})();
	adminRequests.set(target, task);
	await task;
}

/**
 * 翻译（TranslationKey 类型安全）。
 *
 * 取值顺序：目标语言 front → 目标语言 admin → 英文 front → 英文 admin → 空串
 * （绝不抛错）。
 * @param key 翻译键
 * @param lang 目标语言（缺省用当前语言）
 * @returns 翻译文案
 */
export function translate(key: TranslationKey, lang?: string): string {
	const target = (lang && LANG_ALIASES[lang.toLowerCase()]) || activeLang;
	const front = loadedLocales[target] ?? BUILTIN[target as TwikooLanguage];
	const admin = adminLocales[target];
	return (
		front?.[key] ??
		admin?.[key] ??
		BUILTIN[FALLBACK]?.[key] ??
		adminLocales[FALLBACK]?.[key] ??
		""
	);
}
