/* ==========================================================================
 * lang-core.ts —— 语言代码的规范化 / 排序 / 选择（纯函数，无 DOM 依赖）
 *
 * 构建期（内容收集、lang-index.json）与运行期（swup hook、语言切换器）
 * 必须使用同一套 fallback 语义，否则 SW 的劫持结果和前端跳转结果会不一致。
 *
 * 语义对齐 src/sw/routing.ts 的 orderLangs：
 *   当前语言（精确 / 规范写法）→ 同语系 → 显式 fallback 链 → 默认语言 → 其它
 * ========================================================================== */

export const supportedLanguages = [
	{ code: "zh_CN", label: "简体中文" },
	{ code: "zh_TW", label: "繁體中文（台灣）" },
	{ code: "zh_HK", label: "繁體中文（香港）" },
	{ code: "en", label: "English" },
	{ code: "ja", label: "日本語" },
	{ code: "ko", label: "한국어" },
	{ code: "es", label: "Español" },
	{ code: "th", label: "ไทย" },
	{ code: "vi", label: "Tiếng Việt" },
	{ code: "tr", label: "Türkçe" },
	{ code: "id", label: "Indonesia" },
] as const;

export type SupportedLanguage = (typeof supportedLanguages)[number]["code"];

/**
 * 语言目录的判定形态：2-3 位语言码 + 可选地区码（zh-cn / zh_CN / en / pt-br）。
 * 与 sw/config.ts 的 routing.langPattern 保持一致。
 */
const LANG_SEGMENT = /^[a-z]{2,3}(?:[-_](?:[a-z]{2,3}|\d{3}))?$/i;

export function isLangCode(value: string): boolean {
	return LANG_SEGMENT.test(value.trim());
}

/** 规范化：小写 + 下划线/空格 → 连字符（zh_CN ≡ zh-CN ≡ zh-cn） */
export function canonicalLang(value: unknown): string {
	return String(value ?? "")
		.trim()
		.toLowerCase()
		.replace(/[_\s]+/g, "-");
}

/** 语系（zh-cn → zh），用于「同语系」回退 */
export function langFamily(value: unknown): string {
	const canon = canonicalLang(value);
	const index = canon.indexOf("-");
	return index < 0 ? canon : canon.slice(0, index);
}

export function sameLang(a: unknown, b: unknown): boolean {
	const left = canonicalLang(a);
	return left !== "" && left === canonicalLang(b);
}

export interface LangOrderOptions {
	/** 站点默认语言（兜底优先级） */
	defaultLang: string;
	/** 显式 fallback 链，排在「同语系」之后 */
	fallback?: readonly string[];
	/** 是否把默认语言提到当前语言之后（对齐 sw 的 preferDefaultLang） */
	preferDefaultLang?: boolean;
}

/**
 * 按 fallback 优先级排序可用语言。
 * 排序是稳定的：同分保持传入顺序，便于「构建期顺序 = 清单顺序」。
 */
export function orderLanguages(
	available: readonly string[],
	wanted: string,
	options: LangOrderOptions,
): string[] {
	const wantedCanon = canonicalLang(wanted);
	const family = langFamily(wantedCanon);
	const defaultCanon = canonicalLang(options.defaultLang);
	const chain = (options.fallback ?? []).map(canonicalLang);

	const score = (lang: string): number => {
		const canon = canonicalLang(lang);
		if (canon === wantedCanon) return 0;
		if (family !== "" && langFamily(canon) === family) return 1;
		const chainIndex = chain.indexOf(canon);
		if (chainIndex >= 0) return 10 + chainIndex;
		if (canon === defaultCanon) return options.preferDefaultLang ? 2 : 100;
		return 200;
	};

	// 同一个语言可能以 zh_CN / zh-cn 两种写法出现，按规范写法去重（保留首次出现）
	const seen = new Set<string>();
	const unique: string[] = [];
	for (const lang of available) {
		const canon = canonicalLang(lang);
		if (canon === "" || seen.has(canon)) continue;
		seen.add(canon);
		unique.push(lang);
	}

	return unique
		.map((lang, index) => ({ lang, index, score: score(lang) }))
		.sort((a, b) => a.score - b.score || a.index - b.index)
		.map((item) => item.lang);
}

export interface LangChoice {
	/** 最终选中的语言（保留传入时的写法） */
	lang: string;
	/** 请求的语言 */
	requested: string;
	/** 是否是回退结果（选中的语言 ≠ 请求的语言） */
	fallback: boolean;
}

/** 从可用语言里挑一个最合适的；没有可用语言时返回 null */
export function pickLanguage(
	available: readonly string[],
	wanted: string,
	options: LangOrderOptions,
): LangChoice | null {
	const ordered = orderLanguages(available, wanted, options);
	const lang = ordered[0];
	if (!lang) return null;
	return {
		lang,
		requested: wanted,
		fallback: !sameLang(lang, wanted),
	};
}

/** 非中文语言：语言子标签 → 站点支持的语言代码 */
const SIMPLE_LANGUAGE_TAGS: Record<string, SupportedLanguage> = {
	en: "en",
	ja: "ja",
	ko: "ko",
	es: "es",
	th: "th",
	vi: "vi",
	tr: "tr",
	id: "id",
	// 旧版印尼语代码（兼容旧系统）
	in: "id",
};

/** 中文地区子标签 → 站点支持的中文变体 */
const CHINESE_REGIONS: Record<string, SupportedLanguage> = {
	cn: "zh_CN",
	sg: "zh_CN",
	my: "zh_CN",
	tw: "zh_TW",
	hk: "zh_HK",
	mo: "zh_HK",
};

/**
 * 把浏览器 / 系统给出的 BCP 47 语言标签映射到站点支持的语言。
 * 无法识别时返回 null，由调用方决定是否继续遍历或回退站点默认语言。
 *
 * 中文标签按「脚本优先、地区其次」解析：
 *   zh-CN / zh-Hans / zh-Hans-CN / zh-SG → zh_CN
 *   zh-TW / zh-Hant / zh-Hant-TW        → zh_TW
 *   zh-HK / zh-MO / zh-Hant-HK          → zh_HK
 */
export function resolveLanguageTag(tag: string): SupportedLanguage | null {
	const canon = canonicalLang(tag);
	if (!canon) return null;

	const parts = canon.split("-");
	const language = parts[0];
	if (language !== "zh") {
		return SIMPLE_LANGUAGE_TAGS[language] ?? null;
	}

	let script = "";
	let region = "";
	for (const part of parts.slice(1)) {
		// 遇到单字母 singleton（如 -u-ca-gregory）后不再解析扩展子标签
		if (part.length === 1) break;
		if (part === "hans" || part === "hant") {
			script = part;
		} else if (/^(?:[a-z]{2}|\d{3})$/.test(part)) {
			region = part;
		}
	}

	if (script === "hans") return "zh_CN";
	if (script === "hant") {
		return region === "hk" || region === "mo" ? "zh_HK" : "zh_TW";
	}
	return CHINESE_REGIONS[region] ?? "zh_CN";
}

/** 语言代码 → 展示名；未知语言原样返回 */
export function languageLabel(code: string): string {
	const canon = canonicalLang(code);
	for (const item of supportedLanguages) {
		if (canonicalLang(item.code) === canon) return item.label;
	}
	return code;
}

/** 把语言代码转成 <html lang> 用的 BCP 47 写法（zh_CN → zh-CN） */
export function toHtmlLang(code: string): string {
	return String(code ?? "").replace(/_/g, "-");
}
