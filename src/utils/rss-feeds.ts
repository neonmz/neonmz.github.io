/* ==========================================================================
 * rss-feeds.ts —— 多语言 RSS feed 的统一数据层与频道构造
 *
 * 路径形态（在 /rss 与 /changelog/rss 前缀下）：
 *   /{l1}/{l2}/rss.xml                 主 feed：显示语言 + 过滤语言
 *   /{l1}/{kind}/{name}/{l2}/rss.xml   子 feed：显示语言 + taxonomy + 过滤语言
 *   l1 段缺失 → 按 rssConfig.fallbackDisplayLang 显示；
 *   l2 段缺失 → 不过滤语言；
 *   {kind}/{name} 段缺失 → 不按 taxonomy 筛选。
 *   每一段是否生成由 rssConfig 的三个开关控制。
 *
 * 由于不同开关组合下同一段数可能对应不同语义，路由参数统一用 a/b/c/d，
 * 真实含义通过 props 传递，避免 Astro 动态路由冲突。
 * ========================================================================== */

import I18nKey from "@i18n/i18nKey";
import {
	canonicalLang,
	sameLang,
	supportedLanguages,
	toHtmlLang,
} from "@i18n/lang-core";
import { translateTaxonomy } from "@i18n/taxonomy";
import { getTranslation } from "@i18n/translation";
import { rssConfig, siteConfig } from "@/config";
import {
	changelogLangOf,
	getAllSortedChangelogEntries,
	getChangelogTimestamp,
	getChangelogTitle,
	groupChangelogByTranslation,
	pickChangelogRepresentative,
} from "./changelog";
import { getAllSortedPosts } from "./content-utils";
import { pickRepresentativeEntry } from "./entry-i18n";
import { isLockedDeclared } from "./lock-meta";
import { groupPostsByTranslation, langOf } from "./post-i18n";
import {
	buildRssXml,
	type RssChannel,
	type RssItem,
	type RssTaxonomyKind,
	rssResponse,
} from "./rss";
import { collectTaxonomyNames, filterByTaxonomy } from "./rss-taxonomy";
import { absoluteUrl } from "./url-utils";

export type RssSection = "posts" | "changelog";

export type RssFeedProps = {
	section: RssSection;
	displayLang: string;
	filterLang?: string;
	kind?: RssTaxonomyKind;
	name?: string;
};

/** params 键用通用 a/b/c/d，实际含义由 props 决定，避免 Astro 动态路由冲突 */
export type RssFeedPath = {
	params: Record<string, string>;
	props: RssFeedProps;
};

type PostEntry = Awaited<ReturnType<typeof getAllSortedPosts>>[number];
type ChangelogEntry = Awaited<
	ReturnType<typeof getAllSortedChangelogEntries>
>[number];

/** 站点支持的语言代码（用作 URL 段） */
export function rssLanguageCodes(): string[] {
	return supportedLanguages.map((item) => item.code);
}

export function defaultRssDisplayLang(): string {
	return rssConfig.fallbackDisplayLang || siteConfig.lang;
}

/* ------------------------------ 数据加载 ------------------------------ */

let cachedPostGroups: PostEntry[][] | null = null;
let cachedChangelogGroups: ChangelogEntry[][] | null = null;

async function getPostGroups(): Promise<PostEntry[][]> {
	if (cachedPostGroups) return cachedPostGroups;
	// 加密文章一律不进入 RSS（即使上游集合过滤策略变化也不会泄漏标题/正文）
	const publicPosts = (await getAllSortedPosts()).filter(
		(entry) => !isLockedDeclared(entry.data),
	);
	const groups = [...groupPostsByTranslation(publicPosts).values()];
	if (import.meta.env.PROD) cachedPostGroups = groups;
	return groups;
}

async function getChangelogGroups(): Promise<ChangelogEntry[][]> {
	if (cachedChangelogGroups) return cachedChangelogGroups;
	const publicEntries = (await getAllSortedChangelogEntries()).filter(
		(entry) => !isLockedDeclared(entry.data),
	);
	const groups = [...groupChangelogByTranslation(publicEntries).values()];
	if (import.meta.env.PROD) cachedChangelogGroups = groups;
	return groups;
}

function resolveDisplayPost(
	members: readonly PostEntry[],
	displayLang: string,
): PostEntry {
	return (
		members.find((member) => sameLang(langOf(member), displayLang)) ??
		pickRepresentativeEntry(members) ??
		members[0]
	);
}

function resolveDisplayChangelog(
	members: readonly ChangelogEntry[],
	displayLang: string,
): ChangelogEntry {
	return (
		members.find((member) => sameLang(changelogLangOf(member), displayLang)) ??
		pickChangelogRepresentative(members) ??
		members[0]
	);
}

/** 按显示语言解析每个翻译组的条目，并按过滤语言筛选 */
export async function resolveFeedEntries(props: {
	section: RssSection;
	displayLang: string;
	filterLang?: string;
}): Promise<(PostEntry | ChangelogEntry)[]> {
	const filterCanon = props.filterLang ? canonicalLang(props.filterLang) : "";
	const matchesFilter = (langs: readonly string[]): boolean =>
		filterCanon === "" ||
		langs.some((lang) => canonicalLang(lang) === filterCanon);

	if (props.section === "posts") {
		const out: PostEntry[] = [];
		for (const members of await getPostGroups()) {
			const langs = members.map(langOf).filter(Boolean);
			if (!matchesFilter(langs)) continue;
			out.push(resolveDisplayPost(members, props.displayLang));
		}
		return out.sort(
			(a, b) =>
				new Date(b.data.published).getTime() -
				new Date(a.data.published).getTime(),
		);
	}

	const out: ChangelogEntry[] = [];
	for (const members of await getChangelogGroups()) {
		const langs = members.map(changelogLangOf).filter(Boolean);
		if (!matchesFilter(langs)) continue;
		out.push(resolveDisplayChangelog(members, props.displayLang));
	}
	return out.sort(
		(a, b) =>
			getChangelogTimestamp(b) - getChangelogTimestamp(a) ||
			a.id.localeCompare(b.id),
	);
}

function postToRssItem(post: PostEntry, site?: string | URL): RssItem {
	return {
		title: post.data.title,
		link: absoluteUrl(`/posts/${post.id}/`, site),
		description: post.data.description || "",
		pubDate: post.data.published,
		body: post.body,
	};
}

function changelogToRssItem(
	entry: ChangelogEntry,
	site?: string | URL,
): RssItem {
	return {
		title: getChangelogTitle(entry),
		link: absoluteUrl(`/changelog/${entry.id}/`, site),
		description: entry.data.description?.trim() || "",
		pubDate: new Date(getChangelogTimestamp(entry)),
		body: entry.body,
	};
}

/* ------------------------------ 频道信息 ------------------------------ */

export function rssChannelOf(
	props: RssFeedProps,
	site?: string | URL,
): RssChannel {
	const t = getTranslation(props.displayLang);
	const language = toHtmlLang(props.displayLang);

	if (props.kind && props.name) {
		const group = t[props.kind === "cat" ? I18nKey.categories : I18nKey.tags];
		const label = translateTaxonomy(
			props.kind === "cat" ? "category" : "tag",
			props.name,
			props.displayLang,
		);
		const suffix =
			props.section === "changelog"
				? `${t[I18nKey.changelog]} - ${siteConfig.title}`
				: siteConfig.title;
		const base =
			props.section === "changelog" ? "/changelog/archive/" : "/archive/";
		const param = props.kind === "cat" ? "category" : "tag";
		return {
			title: `${group} · ${label} - ${suffix}`,
			description: `${group}: ${props.name}`,
			link: absoluteUrl(
				`${base}?${param}=${encodeURIComponent(props.name)}`,
				site,
			),
			language,
		};
	}

	if (props.section === "changelog") {
		return {
			title: `${t[I18nKey.changelog]} - ${siteConfig.title}`,
			description: t[I18nKey.changelogDescription],
			link: absoluteUrl("/changelog/", site),
			language,
		};
	}

	return {
		title: siteConfig.title,
		description: siteConfig.subtitle || "No description",
		link: absoluteUrl("/", site),
		language,
	};
}

/** 生成完整的 feed 响应 */
export async function renderRssFeed(
	props: RssFeedProps,
	site?: string | URL,
): Promise<Response> {
	let entries = await resolveFeedEntries(props);
	if (props.kind && props.name) {
		entries = filterByTaxonomy(entries, props.kind, props.name);
	}
	const items: RssItem[] =
		props.section === "posts"
			? (entries as PostEntry[]).map((post) => postToRssItem(post, site))
			: (entries as ChangelogEntry[]).map((entry) =>
					changelogToRssItem(entry, site),
				);
	return rssResponse(buildRssXml(rssChannelOf(props, site), items));
}

/* ------------------------------ 静态路径 ------------------------------ */

function makePath(segments: string[], props: RssFeedProps): RssFeedPath {
	const keys = ["a", "b", "c", "d"];
	return {
		params: Object.fromEntries(segments.map((seg, i) => [keys[i] ?? "", seg])),
		props,
	};
}

async function taxonomyNamesFor(
	section: RssSection,
	displayLang: string,
	filterLang?: string,
): Promise<Record<RssTaxonomyKind, string[]>> {
	const entries = await resolveFeedEntries({
		section,
		displayLang,
		filterLang,
	});
	return {
		cat: collectTaxonomyNames(entries, "cat"),
		tag: collectTaxonomyNames(entries, "tag"),
	};
}

function appendTaxonomyPaths(
	paths: RssFeedPath[],
	l1Segments: string[],
	l2Segments: string[],
	baseProps: RssFeedProps,
	names: Record<RssTaxonomyKind, string[]>,
): void {
	for (const kind of ["cat", "tag"] as const) {
		for (const rawName of names[kind]) {
			const name = rawName.trim();
			if (!name) continue;
			paths.push(
				makePath(
					// Astro 在 getProps 时用解码后的 pathname 匹配 params，
					// 输出文件名时才做 encodeURI，因此这里必须传原始 name。
					[...l1Segments, kind, name, ...l2Segments],
					{
						...baseProps,
						kind,
						name,
					},
				),
			);
		}
	}
}

/**
 * 按 rssConfig 生成该 section 的所有动态路径（不含零段的 /rss.xml 基础 feed）。
 * 调用方按 params 个数过滤到对应的路由文件。
 */
export async function collectRssPaths(
	section: RssSection,
): Promise<RssFeedPath[]> {
	const paths: RssFeedPath[] = [];
	const langs = rssLanguageCodes();
	const displayLangs = rssConfig.enableDisplayLang
		? langs
		: [defaultRssDisplayLang()];
	// l2 段缺失 = 不过滤语言；因此即使启用了过滤段，也要生成 filterLang=undefined 的路径
	const filterLangs: (string | undefined)[] = rssConfig.enableFilterLang
		? [undefined, ...langs]
		: [undefined];
	const l1Segs = (displayLang: string) =>
		rssConfig.enableDisplayLang ? [displayLang] : [];
	const l2Segs = (filterLang?: string) =>
		rssConfig.enableFilterLang && filterLang ? [filterLang] : [];

	for (const displayLang of displayLangs) {
		for (const filterLang of filterLangs) {
			const base: RssFeedProps = { section, displayLang, filterLang };
			const mainSegments = [...l1Segs(displayLang), ...l2Segs(filterLang)];

			// 主 feed：至少有一段时才生成静态路径；零段由 /rss.xml 基础路由处理
			if (
				mainSegments.length > 0 &&
				(await resolveFeedEntries(base)).length > 0
			) {
				paths.push(makePath(mainSegments, base));
			}

			// 分类 / 标签子 feed：{l1?}/{kind}/{name}/{l2?}
			if (rssConfig.enableTaxonomy) {
				const names = await taxonomyNamesFor(section, displayLang, filterLang);
				appendTaxonomyPaths(
					paths,
					l1Segs(displayLang),
					l2Segs(filterLang),
					base,
					names,
				);
			}
		}
	}

	return paths;
}
