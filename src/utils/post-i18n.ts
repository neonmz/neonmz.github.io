/* ==========================================================================
 * post-i18n.ts —— 文章的多语言版本收集
 *
 * 一篇文章的多个语言版本 = 同一「翻译组」（translationKey）下的多条 entry。
 * 支持三种文件组织方式（可以混用）：
 *
 *   posts/hello/index.md      → /posts/hello/          （逻辑页 / 兜底）
 *   posts/hello/en.md         → /posts/hello/en/
 *   posts/hello.zh_CN.md      → /posts/hello.zh_CN/
 *
 * 分组键默认从 id 里剥掉语言段得到；需要跨文件名聚合时用 frontmatter 的
 * translationKey 显式指定。
 *
 * 这里同时产出 lang-index.json 的数据：路径 → 翻译组 id，翻译组 id → { 语言: 实际路径 }，
 * 供 swup hook 在客户端复现「语言版本劫持」（URL 不变、内容取语言版本）。
 * 同一组的所有路径共用一个版本表对象，避免前端为每个路径复制 n+1 份相同对象。
 * ========================================================================== */

import { type CollectionEntry, getCollection } from "astro:content";
import { isLangCode } from "@i18n/lang-core";
import { isLockedDeclared } from "@utils/lock-meta";
import { siteConfig } from "@/config";
import { getChangelogLanguageGroups, getChangelogUrl } from "./changelog";
import {
	collectEntryLanguages,
	type EntryLanguagesPayload,
	entryLangOf,
	entryTranslationKeyOf,
	groupEntriesByTranslation,
	type LangVersion,
	pickRepresentativeEntry as pickRepresentativeEntryBase,
	sortLangVersions as sortLangVersionsBase,
	splitEntryId,
} from "./entry-i18n";
import {
	LANG_INDEX_SHARD_TARGET,
	LANG_INDEX_VERSION,
	type LangIndexBuild,
	type LangIndexMain,
	type LangIndexShard,
	langIndexKey,
	langIndexShardCount,
	langIndexShardOf,
} from "./lang-index";
import { getPostUrlBySlug, url } from "./url-utils";

export type PostEntry = CollectionEntry<"posts">;

/** 一篇文章的某个语言版本 */
export type PostLangVersion = LangVersion;

/** lang-index.json 的结构 */
export interface LangIndex {
	/** 结构版本，客户端据此判断是否兼容 */
	version: 2;
	/** 站点默认语言 */
	defaultLang: string;
	/** 显式 fallback 链（对齐 sw 的 routing.langFallback） */
	fallback: string[];
	/**
	 * 逻辑路径列表：只有这些路径参与「语言版本劫持」（URL 不变、内容换版本）。
	 * 具体的语言版本路径也在 pages 里，但只用于「切换语言时跳到对应版本」。
	 */
	logical: string[];
	/**
	 * 翻译组表：每个元素是一组「语言 → 该语言版本的实际路径」。
	 * 同一翻译组下的逻辑路径和各语言版本路径共享这一份对象。
	 */
	groups: Record<string, string>[];
	/** 路径 → groups 下标（同一组的所有路径指向同一个 id） */
	pages: Record<string, number>;
}

/**
 * 列表页可见的文章：正式环境过滤草稿，加密文章一律不进入列表。
 * 放在这里是为了让 content-utils 和 lang-index 共用同一份判定。
 */
export function isPublicPost({ data }: Pick<PostEntry, "data">): boolean {
	const unlocked = !isLockedDeclared(data);
	return (import.meta.env.PROD ? data.draft !== true : true) && unlocked;
}

/**
 * 从 entry.id 拆出「翻译组」和「语言」。
 * 具体规则见 entry-i18n.ts（与 changelog 共用）。
 */
export function splitPostId(id: string): { key: string; lang: string } {
	return splitEntryId(id);
}

/** 文章的翻译组键 */
export function translationKeyOf(entry: PostEntry): string {
	return entryTranslationKeyOf(entry);
}

/**
 * 文章的语言代码。
 * 优先 frontmatter 的 lang，其次文件名/目录名里的语言段；都没有则为空（未知）。
 * 「未知」不参与语言匹配，只作为最后的兜底内容。
 */
export function langOf(entry: PostEntry): string {
	return entryLangOf(entry);
}

/** 按翻译组聚合 */
export function groupPostsByTranslation(
	entries: readonly PostEntry[],
): Map<string, PostEntry[]> {
	return groupEntriesByTranslation(entries);
}

/** 按站点默认语言的优先级排列语言版本 */
export function sortLangVersions(
	versions: readonly PostLangVersion[],
): PostLangVersion[] {
	return sortLangVersionsBase(versions);
}

/**
 * 从同一翻译组里挑一个代表条目用于列表展示：
 * 默认语言优先，其次按 fallback 顺序；都没有语言标记时取第一条。
 */
export function pickRepresentativeEntry(
	members: readonly PostEntry[],
): PostEntry | undefined {
	return pickRepresentativeEntryBase(members, (member) => member.data.title);
}

/**
 * 收集结果按 entry.id 缓存。
 * Astro 的 getCollection 每次可能返回新的 entry 对象，不能只依赖「改第一次拿到的对象」。
 */
const collectedByEntryId = new Map<string, EntryLanguagesPayload>();

/** 收集每个翻译组的语言版本，结果按 entry.id 缓存 */
export function collectPostLanguages(entries: readonly PostEntry[]): void {
	collectedByEntryId.clear();
	const payloads = collectEntryLanguages(entries, (entry) => entry.data.title);
	for (const [id, payload] of payloads) {
		collectedByEntryId.set(id, payload);
	}
	applyPostLanguages(entries);
}

/** 把收集结果回填到任意一批 entry（可能是 getCollection 重新生成的对象） */
export function applyPostLanguages(entries: readonly PostEntry[]): void {
	for (const entry of entries) {
		const payload = collectedByEntryId.get(entry.id);
		if (!payload) continue;
		entry.data.languages = payload.languages;
		entry.data.langVersions = payload.langVersions;
	}
}

let postLanguagesReady: Promise<void> | null = null;

/** 保证所有文章（含草稿）都已收集完语言版本，只执行一次 */
export function ensurePostLanguages(): Promise<void> {
	postLanguagesReady ??= (async () => {
		collectPostLanguages(await getCollection("posts"));
	})();
	return postLanguagesReady;
}

/**
 * 路径 → 翻译组 id → 语言版本表。
 * 只有「逻辑路径本身不是全部语言版本」时才登记，避免给单语言文章制造无意义的劫持。
 */
export async function buildLangIndex(): Promise<LangIndex> {
	const [posts, aboutEntries] = await Promise.all([
		getCollection("posts", isPublicPost),
		getCollection("about"),
	]);

	const groups: Record<string, string>[] = [];
	const pages: Record<string, number> = {};
	const logical: string[] = [];

	const register = (
		logicalPath: string,
		versions: Record<string, string>,
	): void => {
		// 逻辑路径必须能提供「别的版本」，否则劫持没有意义
		const hasAlternative = Object.entries(versions).some(
			([, path]) => path !== logicalPath,
		);
		if (!hasAlternative) return;

		const id = groups.length;
		groups.push(versions);
		pages[logicalPath] = id;
		logical.push(logicalPath);
		// 具体版本路径也登记同一个 id，供「切换语言 → 跳到对应版本」使用
		for (const path of Object.values(versions)) {
			if (path !== logicalPath && pages[path] === undefined) {
				pages[path] = id;
			}
		}
	};

	// /about/ → /about/{lang}/（about 的 entry.id 就是语言代码）
	const aboutVersions: Record<string, string> = {};
	for (const entry of aboutEntries) {
		const lang = entry.id;
		if (!isLangCode(lang) || aboutVersions[lang]) continue;
		aboutVersions[lang] = url(`/about/${entry.id}/`);
	}
	if (Object.keys(aboutVersions).length > 0) {
		register(url("/about/"), aboutVersions);
	}

	// 文章：/posts/{key}/ → /posts/{version}/
	for (const [key, members] of groupPostsByTranslation(posts)) {
		const versions: Record<string, string> = {};
		for (const member of members) {
			const lang = langOf(member);
			if (!lang || versions[lang]) continue;
			versions[lang] = getPostUrlBySlug(member.id);
		}
		if (Object.keys(versions).length > 0) {
			register(getPostUrlBySlug(key), versions);
		}
	}

	// 更新日志：/changelog/{key}/ → /changelog/{version}/
	for (const group of await getChangelogLanguageGroups()) {
		const versions: Record<string, string> = {};
		for (const version of group.versions) {
			versions[version.lang] = getChangelogUrl(version.slug);
		}
		if (Object.keys(versions).length > 0) {
			register(getChangelogUrl(group.key), versions);
		}
	}

	return {
		version: 2,
		defaultLang: siteConfig.lang,
		fallback: [],
		logical,
		groups,
		pages,
	};
}

/**
 * 把完整 lang-index 切分为 v3 分片产物：
 *   - main 只保存元信息与分片路径列表；
 *   - 每个分片只含该分片路径命中的 logical / pages，以及对应的完整翻译组表
 *     （同一翻译组被多个分片引用时各分片持有自己的 groups 副本与局部下标）。
 * 客户端按 langIndexShardOf(path, shards.length) 定位单个分片。
 */
export async function buildLangIndexShards(): Promise<LangIndexBuild> {
	const full = await buildLangIndex();
	const normalizedPages = new Map<string, number>();
	for (const [path, groupIndex] of Object.entries(full.pages)) {
		const key = langIndexKey(path);
		if (!normalizedPages.has(key)) normalizedPages.set(key, groupIndex);
	}
	const logicalKeys = new Set(full.logical.map(langIndexKey));
	const shardCount = langIndexShardCount(normalizedPages.size);
	const logicalSets: Set<string>[] = Array.from(
		{ length: shardCount },
		() => new Set<string>(),
	);
	const groupsByShard: Record<string, string>[][] = Array.from(
		{ length: shardCount },
		() => [],
	);
	const groupIndexMaps: Map<number, number>[] = Array.from(
		{ length: shardCount },
		() => new Map<number, number>(),
	);
	const pagesByShard: Record<string, number>[] = Array.from(
		{ length: shardCount },
		() => ({}),
	);
	for (const [key, globalGroup] of normalizedPages) {
		const shardIndex = langIndexShardOf(key, shardCount);
		const localMap = groupIndexMaps[shardIndex];
		let localGroup = localMap.get(globalGroup);
		if (localGroup === undefined) {
			localGroup = groupsByShard[shardIndex].length;
			groupsByShard[shardIndex].push(full.groups[globalGroup] ?? {});
			localMap.set(globalGroup, localGroup);
		}
		pagesByShard[shardIndex][key] = localGroup;
		if (logicalKeys.has(key)) logicalSets[shardIndex].add(key);
	}
	const shards: LangIndexShard[] = Array.from(
		{ length: shardCount },
		(_, index) => ({
			logical: Array.from(logicalSets[index]),
			groups: groupsByShard[index],
			pages: pagesByShard[index],
		}),
	);
	const main: LangIndexMain = {
		version: LANG_INDEX_VERSION,
		defaultLang: full.defaultLang,
		fallback: full.fallback,
		shardSize: LANG_INDEX_SHARD_TARGET,
		shards: shards.map((_, index) => `/lang-index/${index}.json`),
	};
	return { main, shards };
}
