// scripts/vite-plugin-i18n-default.mjs
//
// 构建期生成 i18n 虚拟模块，避免在客户端代码里硬编码语言表 / 把完整 Twikoo 词表
// 打进评论区和首屏：
//   - virtual:i18n-default                → 站点默认语言界面词表（SSR 也是它）
//   - virtual:twikoo-locale-default       → 站点默认语言对应的 Twikoo 评论区词表（front 子集）
//   - virtual:twikoo-locale-front/<code>   → Twikoo 前端（评论区）词表：非 ADMIN_* + 少量前端用到的 ADMIN_*
//   - virtual:twikoo-locale-admin/<code>   → Twikoo 管理后台词表：仅 ADMIN_*
//
// 源文件仍是 locales/*.json（与上游 Twikoo 结构一致，方便同步）；拆分按 key 前缀
// 在构建期自动完成，并直接输出对象字面量 default export（无 named export 冗余）。

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const SITE_EXPORT_BY_LANG = {
	"zh-cn": "zh_CN",
	"zh-tw": "zh_TW",
	"zh-hk": "zh_HK",
	en: "en",
	ja: "ja",
	ko: "ko",
	es: "es",
	th: "th",
	vi: "vi",
	tr: "tr",
	id: "id",
};

/** 只写了语系（如 "zh"）时的兜底映射（与 client.ts 的 normalizeLanguage 语义一致） */
const SITE_EXPORT_BY_FAMILY = {
	zh: "zh_CN",
	en: "en",
	ja: "ja",
	ko: "ko",
	es: "es",
	th: "th",
	vi: "vi",
	tr: "tr",
	id: "id",
};

/** 主站语言导出名 → Twikoo 语言标识（Twikoo 没有对应词表的语言为 null，回退 en） */
const TWIKOO_CODE_BY_SITE_EXPORT = {
	zh_CN: "zh-CN",
	zh_TW: "zh-TW",
	zh_HK: "zh-HK",
	en: "en",
	ja: "ja-JP",
	ko: "ko-KR",
	vi: "vi-VN",
	id: "id-ID",
};

/** 评论区组件实际用到、但以 ADMIN_ 开头的词条（其余 ADMIN_* 归管理后台） */
const FRONT_ADMIN_KEYS = new Set([
	"ADMIN_COMMENT_DELETE",
	"ADMIN_COMMENT_DELETE_CONFIRM",
	"ADMIN_COMMENT_HIDE",
	"ADMIN_COMMENT_SHOW",
	"ADMIN_COMMENT_TOP",
	"ADMIN_COMMENT_UNTOP",
]);

const LOCALE_CODES = new Set([
	"en",
	"zh-CN",
	"zh-HK",
	"zh-TW",
	"ja-JP",
	"ko-KR",
	"vi-VN",
	"id-ID",
	"uz-UZ",
	"uz-Cyrl",
]);

/** 把 siteConfig.lang 规范化为 src/i18n/languages 里的导出名（也是 SupportedLanguage） */
export function resolveSiteLanguage(lang) {
	const canon = String(lang ?? "")
		.trim()
		.toLowerCase()
		.replace(/[_\s]+/g, "-");
	if (!canon) return "en";
	const exact = SITE_EXPORT_BY_LANG[canon];
	if (exact) return exact;
	return SITE_EXPORT_BY_FAMILY[canon.split("-")[0]] ?? "en";
}

const SITE_VIRTUAL_ID = "virtual:i18n-default";
const SITE_RESOLVED_ID = `\0${SITE_VIRTUAL_ID}`;
const TWIKOO_VIRTUAL_ID = "virtual:twikoo-locale-default";
const TWIKOO_RESOLVED_ID = `\0${TWIKOO_VIRTUAL_ID}`;
const TWIKOO_FRONT_PREFIX = "virtual:twikoo-locale-front/";
const TWIKOO_ADMIN_PREFIX = "virtual:twikoo-locale-admin/";

const LOCALE_DIR = fileURLToPath(
	new URL("../src/components/twikoo/i18n/locales/", import.meta.url),
);

/** 读取某语言 locale，并按 front/admin 过滤 key */
function readLocaleSlice(code, kind) {
	if (!LOCALE_CODES.has(code)) return null;
	const raw = JSON.parse(
		readFileSync(join(LOCALE_DIR, `${code}.json`), "utf8"),
	);
	const out = {};
	for (const [key, value] of Object.entries(raw)) {
		const isAdminKey = key.startsWith("ADMIN_");
		const keep =
			kind === "admin" ? isAdminKey : !isAdminKey || FRONT_ADMIN_KEYS.has(key);
		if (keep) out[key] = value;
	}
	return out;
}

/**
 * 转成紧凑的 JS 模块：直接输出对象字面量（JSON 本身就是合法的 JS 表达式）。
 * 只额外转义 U+2028/U+2029 两个行分隔符（老引擎里出现在字符串字面量中不合法）。
 * 词表 key 均为大写常量，不存在 `__proto__` 特殊键语义问题。
 */
function localeModule(data) {
	const json = JSON.stringify(data)
		.replace(/\u2028/g, "\\u2028")
		.replace(/\u2029/g, "\\u2029");
	return `export default ${json};`;
}

/**
 * @param {string} siteLang siteConfig.lang
 * @returns {import("vite").Plugin}
 */
export function i18nDefaultPlugin(siteLang) {
	const siteExport = resolveSiteLanguage(siteLang);
	const twikooCode = TWIKOO_CODE_BY_SITE_EXPORT[siteExport] ?? null;
	const sitePath = fileURLToPath(
		new URL(`../src/i18n/languages/${siteExport}.ts`, import.meta.url),
	);

	return {
		name: "i18n-default-lang",
		resolveId(id) {
			if (id === SITE_VIRTUAL_ID) return SITE_RESOLVED_ID;
			if (id === TWIKOO_VIRTUAL_ID) return TWIKOO_RESOLVED_ID;
			if (
				id.startsWith(TWIKOO_FRONT_PREFIX) ||
				id.startsWith(TWIKOO_ADMIN_PREFIX)
			) {
				return `\0${id}`;
			}
			return null;
		},
		load(id) {
			if (id === SITE_RESOLVED_ID) {
				return [
					`export { ${siteExport} as default } from ${JSON.stringify(sitePath)};`,
					`export const siteLanguage = ${JSON.stringify(siteExport)};`,
				].join("\n");
			}
			if (id === TWIKOO_RESOLVED_ID) {
				if (!twikooCode) {
					return "export const code = null;\nexport default null;";
				}
				// 与 lazy front loader 引用同一虚拟模块，由 Rollup 去重
				return [
					`export { default } from ${JSON.stringify(`${TWIKOO_FRONT_PREFIX}${twikooCode}`)};`,
					`export const code = ${JSON.stringify(twikooCode)};`,
				].join("\n");
			}
			if (id.startsWith(`\0${TWIKOO_FRONT_PREFIX}`)) {
				const code = id.slice(`\0${TWIKOO_FRONT_PREFIX}`.length);
				const data = readLocaleSlice(code, "front");
				if (!data) return null;
				this.addWatchFile(join(LOCALE_DIR, `${code}.json`));
				return localeModule(data);
			}
			if (id.startsWith(`\0${TWIKOO_ADMIN_PREFIX}`)) {
				const code = id.slice(`\0${TWIKOO_ADMIN_PREFIX}`.length);
				const data = readLocaleSlice(code, "admin");
				if (!data) return null;
				this.addWatchFile(join(LOCALE_DIR, `${code}.json`));
				return localeModule(data);
			}
			return null;
		},
	};
}
