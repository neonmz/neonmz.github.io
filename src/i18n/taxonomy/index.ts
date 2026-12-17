import externalSources from "virtual:taxonomy-sources";
import { canonicalLang, type SupportedLanguage } from "../lang-core";
import { en } from "./en";
import { es } from "./es";
import { id } from "./id";
import { ja } from "./ja";
import { ko } from "./ko";
import { th } from "./th";
import { tr } from "./tr";
import type { TaxonomyKind, TaxonomyTable } from "./types";
import { vi } from "./vi";
import { zh_CN } from "./zh_CN";
import { zh_HK } from "./zh_HK";
import { zh_TW } from "./zh_TW";

export type { TaxonomyKind, TaxonomyTable } from "./types";

/** 每个语言一个独立翻译表；key 使用原文的小写形式 */
const TABLES: Record<SupportedLanguage, TaxonomyTable> = {
	zh_CN,
	zh_TW,
	zh_HK,
	en,
	ja,
	ko,
	es,
	th,
	vi,
	tr,
	id,
};

const TABLES_BY_CANON: Record<string, TaxonomyTable> = {};

/** Merge non-empty entries from `source` into `target`; keys are lowercase. */
function applyTable(
	target: TaxonomyTable,
	source: Partial<TaxonomyTable> | undefined,
): void {
	if (!source) return;
	for (const kind of ["tag", "category"] as const) {
		const entries = source[kind];
		if (!entries) continue;
		for (const [rawKey, rawValue] of Object.entries(entries)) {
			const key = rawKey.trim().toLowerCase();
			const value = typeof rawValue === "string" ? rawValue.trim() : "";
			if (!key || !value) continue;
			target[kind][key] = value;
		}
	}
}

// Built-in tables first, then content-repo sources from
// .build-cache/taxonomy/{rope}/{lang}.json (later non-empty values win).
for (const [code, table] of Object.entries(TABLES)) {
	TABLES_BY_CANON[canonicalLang(code)] = {
		tag: { ...table.tag },
		category: { ...table.category },
	};
}
for (const [code, table] of Object.entries(externalSources)) {
	const canon = canonicalLang(code);
	if (!canon) continue;
	const merged = TABLES_BY_CANON[canon] ?? { tag: {}, category: {} };
	applyTable(merged, table);
	TABLES_BY_CANON[canon] = merged;
}

/**
 * 翻译 tag / category 名称。
 * URL / 筛选仍使用文章里的原始名称；当前语言没有译文时先尝试同语系，仍缺失则回退原文。
 */
export function translateTaxonomy(
	kind: TaxonomyKind,
	name: string,
	lang: string,
): string {
	const raw = name.trim();
	if (!raw) return raw;

	const key = raw.toLowerCase();
	const canon = canonicalLang(lang);

	const direct = TABLES_BY_CANON[canon]?.[kind]?.[key];
	if (direct) return direct;

	const family = canon.split("-")[0];
	for (const [code, table] of Object.entries(TABLES_BY_CANON)) {
		if (code.split("-")[0] !== family) continue;
		const value = table[kind]?.[key];
		if (value) return value;
	}

	return raw;
}
