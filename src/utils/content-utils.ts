import { type CollectionEntry, getCollection } from "astro:content";
import I18nKey from "@i18n/i18nKey";
import { i18n } from "@i18n/translation";
import { getCategoryUrl } from "@utils/category-url.ts";
import {
	applyPostLanguages,
	ensurePostLanguages,
	groupPostsByTranslation,
	isPublicPost,
	pickRepresentativeEntry,
	sortLangVersions,
	translationKeyOf,
} from "./post-i18n";

async function getRawAboutMultiLanguage() {
	const allLanguages = await getCollection("about");

	return allLanguages; //.filter((entry) => entry.id.startsWith("about/"));
}

export async function getAboutMultiLanguage(): Promise<
	CollectionEntry<"about">[]
> {
	const allAboutPages = await getRawAboutMultiLanguage();
	// entry.id 就是语言代码（about/en.md → en），全部页共享同一份语言列表
	const languages = sortLangVersions(
		allAboutPages.map((entry) => ({
			lang: entry.id,
			slug: entry.id,
			title: "",
			description: "",
		})),
	).map((version) => version.lang);
	for (const entry of allAboutPages) {
		entry.data.languages = languages;
	}
	return allAboutPages;
}

/** About 页所有语言版本（按站点默认语言优先排序），供语言切换器使用 */
export async function getAboutLanguageVersions(): Promise<{ lang: string }[]> {
	const entries = await getAboutMultiLanguage();
	return (entries[0]?.data.languages ?? []).map((lang) => ({ lang }));
}

/** About 逻辑页 `/about/` 渲染的默认语言版本 */
export async function getPreferredAboutEntry(): Promise<
	CollectionEntry<"about"> | undefined
> {
	const entries = await getAboutMultiLanguage();
	const preferredId = entries[0]?.data.languages?.[0];
	return (
		entries.find((entry) => entry.id === preferredId) ?? entries[0] ?? undefined
	);
}

export async function getStatusPages(): Promise<CollectionEntry<"http">[]> {
	const statusPages = await getCollection("http");

	return statusPages;
}

// 命名与 PR #29 (Mobell / mobellling/neonmzblog) 保持一致：
// 加密文章就是「非公开」的取反，见 post-i18n.ts 的 isPublicPost。

async function getRawSortedPosts() {
	// 先把语言版本收集好：列表/路由/语言切换器都依赖 data.languages
	await ensurePostLanguages();

	const allBlogPosts = await getCollection("posts", isPublicPost);
	applyPostLanguages(allBlogPosts);

	const sorted = allBlogPosts.sort((a, b) => {
		const dateA = new Date(a.data.published);
		const dateB = new Date(b.data.published);
		return dateA > dateB ? -1 : 1;
	});
	return sorted;
}

/**
 * 上一篇 / 下一篇。
 * 跳过「同一翻译组」的条目：一篇文章的中文版和英文版之间不该互相成为上下篇。
 * 链接输出逻辑路径（translationKey），具体语言版本由访客语言决定。
 */
function assignNeighbors(sorted: CollectionEntry<"posts">[]): void {
	const groups = sorted.map((entry) => translationKeyOf(entry));
	const representatives = new Map<string, CollectionEntry<"posts">>();
	for (const [key, members] of groupPostsByTranslation(sorted)) {
		const representative = pickRepresentativeEntry(members);
		if (representative) representatives.set(key, representative);
	}

	/** 某个翻译组在各语言下的标题，用于前后篇卡片的语言切换 */
	const langTitlesOf = (key: string): Record<string, string> => {
		const titles: Record<string, string> = {};
		for (const version of representatives.get(key)?.data.langVersions ?? []) {
			if (version.title) titles[version.lang] = version.title;
		}
		return titles;
	};

	for (let i = 0; i < sorted.length; i++) {
		let newer = -1;
		for (let j = i - 1; j >= 0; j--) {
			if (groups[j] !== groups[i]) {
				newer = j;
				break;
			}
		}
		let older = -1;
		for (let j = i + 1; j < sorted.length; j++) {
			if (groups[j] !== groups[i]) {
				older = j;
				break;
			}
		}

		const newerKey = newer >= 0 ? groups[newer] : "";
		const olderKey = older >= 0 ? groups[older] : "";
		sorted[i].data.nextSlug = newerKey;
		sorted[i].data.nextTitle =
			newerKey !== ""
				? (representatives.get(newerKey)?.data.title ??
					sorted[newer].data.title)
				: "";
		sorted[i].data.prevSlug = olderKey;
		sorted[i].data.prevTitle =
			olderKey !== ""
				? (representatives.get(olderKey)?.data.title ??
					sorted[older].data.title)
				: "";
		sorted[i].data.nextLangTitles = newerKey ? langTitlesOf(newerKey) : {};
		sorted[i].data.prevLangTitles = olderKey ? langTitlesOf(olderKey) : {};
	}
}

/** 同一翻译组在列表里只保留一个代表条目（默认语言优先） */
function dedupeByTranslationGroup(
	sorted: CollectionEntry<"posts">[],
): CollectionEntry<"posts">[] {
	const chosen = new Set<CollectionEntry<"posts">>();
	for (const members of groupPostsByTranslation(sorted).values()) {
		const representative = pickRepresentativeEntry(members);
		if (representative) chosen.add(representative);
	}
	return sorted.filter((entry) => chosen.has(entry));
}

let _allSortedPosts: (() => Promise<CollectionEntry<"posts">[]>) | null = null;

async function getAllSortedPostsInternal(): Promise<
	CollectionEntry<"posts">[]
> {
	if (_allSortedPosts) return await _allSortedPosts();

	const sorted = await getRawSortedPosts();
	assignNeighbors(sorted);

	if (import.meta.env.PROD) _allSortedPosts = async () => sorted;

	return sorted;
}

/** 所有语言版本条目（路由生成用） */
export async function getAllSortedPosts(): Promise<CollectionEntry<"posts">[]> {
	return await getAllSortedPostsInternal();
}

/** 列表用：同一翻译组只保留一个代表条目 */
export async function getSortedPosts(): Promise<CollectionEntry<"posts">[]> {
	return dedupeByTranslationGroup(await getAllSortedPostsInternal());
}

export type PostForList = {
	/** 逻辑路径用的 slug（translationKey），不是具体语言版本的 entry.id */
	slug: string;
	data: CollectionEntry<"posts">["data"];
};
export async function getSortedPostsList(): Promise<PostForList[]> {
	const sortedPosts = await getSortedPosts();

	// delete post.body
	const sortedPostsList = sortedPosts.map((post) => ({
		slug: translationKeyOf(post),
		data: post.data,
	}));

	return sortedPostsList;
}
export type Tag = {
	name: string;
	count: number;
};

export async function getTagList(): Promise<Tag[]> {
	// 用去重后的列表，同一翻译组只计一次
	const allBlogPosts = await getSortedPosts();

	const countMap: { [key: string]: number } = {};
	allBlogPosts.forEach((post: { data: { tags: string[] } }) => {
		post.data.tags.forEach((tag: string) => {
			if (!countMap[tag]) countMap[tag] = 0;
			countMap[tag]++;
		});
	});

	// sort tags
	const keys: string[] = Object.keys(countMap).sort((a, b) => {
		return a.toLowerCase().localeCompare(b.toLowerCase());
	});

	return keys.map((key) => ({ name: key, count: countMap[key] }));
}

export type Category = {
	name: string;
	count: number;
	I18nKey: string;
	url: string;
};

export async function getCategoryList(): Promise<Category[]> {
	// 用去重后的列表，同一翻译组只计一次
	const allBlogPosts = await getSortedPosts();
	const count: { [key: string]: { count: number; I18nKey: string } } = {};
	allBlogPosts.forEach((post: { data: { category: string | null } }) => {
		if (!post.data.category) {
			const ucKey = i18n(I18nKey.uncategorized);
			count[ucKey] ??= { count: 0, I18nKey: I18nKey.uncategorized };
			count[ucKey].count += 1;
			return;
		}

		const categoryName =
			typeof post.data.category === "string"
				? post.data.category.trim()
				: String(post.data.category).trim();

		count[categoryName] ??= { count: 0, I18nKey: "" };
		count[categoryName].count += 1;
	});

	const lst = Object.keys(count).sort((a, b) => {
		return a.toLowerCase().localeCompare(b.toLowerCase());
	});

	const ret: Category[] = [];
	for (const c of lst) {
		ret.push({
			name: c,
			count: count[c].count,
			I18nKey: count[c].I18nKey,
			url: getCategoryUrl(c),
		});
	}
	return ret;
}
