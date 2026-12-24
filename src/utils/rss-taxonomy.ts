/* ==========================================================================
 * rss-taxonomy.ts —— posts / changelog 分类与标签子 feed 的公共逻辑
 * ========================================================================== */

import I18nKey from "@i18n/i18nKey";
import { translateTaxonomy } from "@i18n/taxonomy";
import { i18n } from "@i18n/translation";
import { siteConfig } from "@/config";
import type { RssTaxonomyKind } from "./rss";
import { absoluteUrl } from "./url-utils";

export type TaxonomyRssProps = {
	kind: RssTaxonomyKind;
	name: string;
};

export type TaxonomyRssPath = {
	params: { kind: string; value: string };
	props: TaxonomyRssProps;
};

export type TaxonomyEntryLike = {
	data: {
		tags?: readonly string[] | null;
		category?: string | null;
	};
};

/** 收集某类 taxonomy 的所有原始名称（去重、去空） */
export function collectTaxonomyNames(
	entries: readonly TaxonomyEntryLike[],
	kind: RssTaxonomyKind,
): string[] {
	const names = new Set<string>();
	for (const entry of entries) {
		if (kind === "cat") {
			const category = entry.data.category?.trim();
			if (category) names.add(category);
		} else {
			for (const tag of entry.data.tags ?? []) {
				const name = tag.trim();
				if (name) names.add(name);
			}
		}
	}
	return [...names].sort((a, b) => a.localeCompare(b));
}

/** 按 taxonomy 精确匹配筛选（与 ArchivePanel 的筛选语义一致） */
export function filterByTaxonomy<T extends TaxonomyEntryLike>(
	entries: readonly T[],
	kind: RssTaxonomyKind,
	name: string,
): T[] {
	return entries.filter((entry) =>
		kind === "cat"
			? entry.data.category?.trim() === name
			: (entry.data.tags ?? []).some((tag) => tag.trim() === name),
	);
}

/** 构造 getStaticPaths 的静态路由：/rss/<kind>/<name>/rss.xml */
export function makeTaxonomyRssPaths(
	namesByKind: Record<RssTaxonomyKind, readonly string[]>,
): TaxonomyRssPath[] {
	const paths: TaxonomyRssPath[] = [];
	for (const kind of ["cat", "tag"] as const) {
		for (const rawName of namesByKind[kind]) {
			const name = rawName.trim();
			if (!name) continue;
			paths.push({
				params: { kind, value: encodeURIComponent(name) },
				props: { kind, name },
			});
		}
	}
	return paths;
}

/** 子 feed 标题用的显示名（按站点语言翻译）；slug / 筛选仍使用原始 name */
export function taxonomyLabel(kind: RssTaxonomyKind, name: string): string {
	return translateTaxonomy(
		kind === "cat" ? "category" : "tag",
		name,
		siteConfig.lang,
	);
}

function taxonomyGroupLabel(kind: RssTaxonomyKind): string {
	return i18n(kind === "cat" ? I18nKey.categories : I18nKey.tags);
}

/** 子 feed 对应的归档筛选页 URL（绝对地址） */
export function taxonomyArchiveUrl(
	kind: RssTaxonomyKind,
	name: string,
	section: "posts" | "changelog",
	site?: string | URL,
): string {
	const base = section === "changelog" ? "/changelog/archive/" : "/archive/";
	const param = kind === "cat" ? "category" : "tag";
	return absoluteUrl(`${base}?${param}=${encodeURIComponent(name)}`, site);
}

export function taxonomyRssChannel(
	kind: RssTaxonomyKind,
	name: string,
	section: "posts" | "changelog",
	site?: string | URL,
): { title: string; description: string; link: string } {
	const group = taxonomyGroupLabel(kind);
	const label = taxonomyLabel(kind, name);
	const suffix =
		section === "changelog"
			? `${i18n(I18nKey.changelog)} - ${siteConfig.title}`
			: siteConfig.title;
	return {
		title: `${group} · ${label} - ${suffix}`,
		description: `${group}: ${name}`,
		link: taxonomyArchiveUrl(kind, name, section, site),
	};
}
