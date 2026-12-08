import { type CollectionEntry, getCollection } from "astro:content";
import I18nKey from "@i18n/i18nKey";
import { i18n } from "@i18n/translation";
import { getCategoryUrl } from "@utils/url-utils.ts";
import {
	applyPostLanguages,
	ensurePostLanguages,
	isPublicPost,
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
	const languages = allAboutPages.map((entry) => entry.id);
	for (const entry of allAboutPages) {
		entry.data.languages = languages;
	}
	return allAboutPages;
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
 */
function assignNeighbors(sorted: CollectionEntry<"posts">[]): void {
	const groups = sorted.map((entry) => translationKeyOf(entry));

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

		sorted[i].data.nextSlug = newer >= 0 ? sorted[newer].id : "";
		sorted[i].data.nextTitle = newer >= 0 ? sorted[newer].data.title : "";
		sorted[i].data.prevSlug = older >= 0 ? sorted[older].id : "";
		sorted[i].data.prevTitle = older >= 0 ? sorted[older].data.title : "";
	}
}

let _getSortedPosts = async () => {
	const sorted = await getRawSortedPosts();
	assignNeighbors(sorted);

	if (import.meta.env.PROD) _getSortedPosts = async () => sorted;

	return sorted;
};
export async function getSortedPosts(): Promise<CollectionEntry<"posts">[]> {
	return await _getSortedPosts();
}

export type PostForList = {
	slug: string;
	data: CollectionEntry<"posts">["data"];
};
export async function getSortedPostsList(): Promise<PostForList[]> {
	const sortedFullPosts = await getRawSortedPosts();

	// delete post.body
	const sortedPostsList = sortedFullPosts.map((post) => ({
		slug: post.id,
		data: post.data,
	}));

	return sortedPostsList;
}
export type Tag = {
	name: string;
	count: number;
};

export async function getTagList(): Promise<Tag[]> {
	const allBlogPosts = await getCollection("posts", isPublicPost);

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
	const allBlogPosts = await getCollection("posts", isPublicPost);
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
