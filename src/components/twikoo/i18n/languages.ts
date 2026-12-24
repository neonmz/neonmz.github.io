/**
 * Twikoo 自带的语言清单（一语言一词表）。
 *
 * 与主站的语言表（src/i18n/lang-core.ts）是两回事：这里多出主站没有的
 * 维吾尔语（uz-UZ 拉丁 / uz-Cyrl 西里尔），而主站的 es / th / tr 没有词表。
 * 控制面板「评论区语言」的选项以此为准。
 *
 * 本文件不引入任何 locale JSON，可被首屏 / 偏好设置等轻量模块安全引用；
 * 词表本身由 i18n/index.ts 按需动态加载。
 */
import { canonicalLang, langFamily } from "@/i18n/lang-core";

export const twikooLanguages = [
	{ code: "zh-CN", label: "简体中文" },
	{ code: "zh-TW", label: "繁體中文（台灣）" },
	{ code: "zh-HK", label: "繁體中文（香港）" },
	{ code: "en", label: "English" },
	{ code: "ja-JP", label: "日本語" },
	{ code: "ko-KR", label: "한국어" },
	{ code: "vi-VN", label: "Tiếng Việt" },
	{ code: "id-ID", label: "Indonesia" },
	{ code: "uz-UZ", label: "Oʻzbekcha" },
	{ code: "uz-Cyrl", label: "Ўзбекча" },
] as const;

/** Twikoo 语言标识（即 locales/ 文件名） */
export type TwikooLanguage = (typeof twikooLanguages)[number]["code"];

/**
 * 把站点语言代码映射为 Twikoo 语言标识；无对应词表时回退 en。
 * @param lang 站点语言（如 zh_CN / ja / en）
 * @returns Twikoo 语言标识（如 zh-CN / ja-JP / en）
 */
export function toTwikooLanguage(lang: unknown): TwikooLanguage {
	const canon = canonicalLang(lang);
	if (!canon) return "en";
	const exact = twikooLanguages.find(
		(item) => canonicalLang(item.code) === canon,
	);
	if (exact) return exact.code;
	const family = langFamily(canon);
	const byFamily = twikooLanguages.find(
		(item) => langFamily(item.code) === family,
	);
	return byFamily?.code ?? "en";
}
