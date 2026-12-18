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
import {
	canonicalLang,
	isLangCode,
	orderLanguages,
	sameLang,
} from "@i18n/lang-core";
import { siteConfig } from "@/config";
import { getPostUrlBySlug, url } from "./url-utils";

export type PostEntry = CollectionEntry<"posts">;

/** 一篇文章的某个语言版本 */
export interface PostLangVersion {
	lang: string;
	slug: string;
	title: string;
	description: string;
}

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
	const unlocked = !data.algorithm || data.algorithm.toLowerCase() === "none";
	return (import.meta.env.PROD ? data.draft !== true : true) && unlocked;
}

/**
 * 从 entry.id 拆出「翻译组」和「语言」。
 * Astro 会把 `hello/index.md` 归一成 id `hello`，因此目录形式只会是 `hello/en`。
 */
export function splitPostId(id: string): { key: string; lang: string } {
	const segments = id.split("/").filter(Boolean);
	if (segments.length === 0) return { key: id, lang: "" };
	const last = segments[segments.length - 1] as string;

	// 目录形式：hello/en
	if (segments.length > 1 && isLangCode(last)) {
		return { key: segments.slice(0, -1).join("/"), lang: last };
	}

	// 后缀形式：hello.en（只认点分隔，避免把 hello-world 误判成语言）
	const dot = last.lastIndexOf(".");
	if (dot > 0 && isLangCode(last.slice(dot + 1))) {
		return {
			key: [...segments.slice(0, -1), last.slice(0, dot)].join("/"),
			lang: last.slice(dot + 1),
		};
	}

	return { key: id, lang: "" };
}

/** 文章的翻译组键 */
export function translationKeyOf(entry: PostEntry): string {
	const explicit = entry.data.translationKey?.trim();
	if (explicit) return explicit;
	return splitPostId(entry.id).key;
}

/**
 * 文章的语言代码。
 * 优先 frontmatter 的 lang，其次文件名/目录名里的语言段；都没有则为空（未知）。
 * 「未知」不参与语言匹配，只作为最后的兜底内容。
 */
export function langOf(entry: PostEntry): string {
	const declared = entry.data.lang?.trim();
	if (declared) return declared;
	return splitPostId(entry.id).lang;
}

/** 按翻译组聚合 */
export function groupPostsByTranslation(
	entries: readonly PostEntry[],
): Map<string, PostEntry[]> {
	const groups = new Map<string, PostEntry[]>();
	for (const entry of entries) {
		const key = translationKeyOf(entry);
		const bucket = groups.get(key);
		if (bucket) bucket.push(entry);
		else groups.set(key, [entry]);
	}
	return groups;
}

/** 按站点默认语言的优先级排列语言版本 */
export function sortLangVersions(
	versions: readonly PostLangVersion[],
): PostLangVersion[] {
	const byLang = new Map<string, PostLangVersion>();
	for (const version of versions) {
		const canon = canonicalLang(version.lang);
		if (canon === "" || byLang.has(canon)) continue;
		byLang.set(canon, version);
	}
	const ordered = orderLanguages(Array.from(byLang.keys()), siteConfig.lang, {
		defaultLang: siteConfig.lang,
	});
	return ordered
		.map((canon) => byLang.get(canon))
		.filter((version): version is PostLangVersion => version !== undefined);
}

/**
 * 从同一翻译组里挑一个代表条目用于列表展示：
 * 默认语言优先，其次按 fallback 顺序；都没有语言标记时取第一条。
 */
export function pickRepresentativeEntry(
	members: readonly PostEntry[],
): PostEntry | undefined {
	if (members.length === 0) return undefined;
	const preferred = sortLangVersions(
		members.map((member) => ({
			lang: langOf(member),
			slug: member.id,
			title: member.data.title,
			description: member.data.description ?? "",
		})),
	)[0];
	if (preferred) {
		const hit = members.find((member) => member.id === preferred.slug);
		if (hit) return hit;
	}
	return members[0];
}

interface CollectedLanguages {
	languages: string[];
	langVersions: PostLangVersion[];
}

/**
 * 收集结果按 entry.id 缓存。
 * Astro 的 getCollection 每次可能返回新的 entry 对象，不能只依赖「改第一次拿到的对象」。
 */
const collectedByEntryId = new Map<string, CollectedLanguages>();

/** 收集每个翻译组的语言版本，结果按 entry.id 缓存 */
export function collectPostLanguages(entries: readonly PostEntry[]): void {
	collectedByEntryId.clear();
	const groups = groupPostsByTranslation(entries);
	for (const members of groups.values()) {
		const collected: PostLangVersion[] = [];
		for (const member of members) {
			const lang = langOf(member);
			if (!lang) continue;
			if (collected.some((item) => sameLang(item.lang, lang))) continue;
			collected.push({
				lang,
				slug: member.id,
				title: member.data.title,
				description: member.data.description ?? "",
			});
		}

		const versions = sortLangVersions(collected);
		const languages = versions.map((version) => version.lang);

		for (const member of members) {
			const payload = { languages, langVersions: versions };
			collectedByEntryId.set(member.id, payload);
			member.data.languages = languages;
			member.data.langVersions = versions;
		}
	}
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

	return {
		version: 2,
		defaultLang: siteConfig.lang,
		fallback: [],
		logical,
		groups,
		pages,
	};
}
