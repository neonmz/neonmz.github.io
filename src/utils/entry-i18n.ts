/* ==========================================================================
 * entry-i18n.ts —— 内容集合共用的多语言分组工具
 *
 * posts 与 changelog 等「按条目聚合语言版本」的集合共用同一套规则：
 *   <dir>/<lang>.md     → /…/<dir>/<lang>/   （语言版本）
 *   <dir>/index.md      → /…/<dir>/          （逻辑页 / 单语言条目）
 * 翻译组键默认从 id 剥离语言段得到，可用 frontmatter 的 translationKey 显式指定。
 * ========================================================================== */

import { canonicalLang, orderLanguages, sameLang } from "@i18n/lang-core";
import { siteConfig } from "@/config";

/** 一个语言版本条目 */
export interface LangVersion {
	lang: string;
	slug: string;
	title: string;
	description: string;
}

/** 参与多语言分组所需的最小 entry 形状 */
export interface EntryI18nData {
	title?: string;
	description?: string;
	lang?: string;
	translationKey?: string;
}

export interface EntryI18nLike {
	id: string;
	data: EntryI18nData;
}

/** 一个翻译组收集出的语言信息 */
export interface EntryLanguagesPayload {
	languages: string[];
	langVersions: LangVersion[];
}

/** 供 lang-index 使用的翻译组信息 */
export interface EntryLangGroup {
	key: string;
	versions: { lang: string; slug: string }[];
}

/**
 * 从 entry.id 拆出「翻译组」和「语言」（只识别目录形式）。
 * Astro 会把 `foo/index.md` 归一成 id `foo`，因此语言段只会出现在目录路径里：
 * `foo/en`、`2026/12/20/en`。
 */
export function splitEntryId(id: string): { key: string; lang: string } {
	const segments = id.split("/").filter(Boolean);
	if (segments.length === 0) return { key: id, lang: "" };
	const last = segments[segments.length - 1] as string;

	if (segments.length > 1 && isLangSegment(last)) {
		return { key: segments.slice(0, -1).join("/"), lang: last };
	}

	return { key: id, lang: "" };
}

function isLangSegment(value: string): boolean {
	return /^[a-z]{2,3}(?:[-_](?:[a-z]{2,3}|\d{3}))?$/i.test(value.trim());
}

/** 条目所属的翻译组键 */
export function entryTranslationKeyOf(entry: EntryI18nLike): string {
	const explicit = entry.data.translationKey?.trim();
	if (explicit) return explicit;
	return splitEntryId(entry.id).key;
}

/** 条目的语言代码：优先 frontmatter 的 lang，其次路径里的语言段 */
export function entryLangOf(entry: EntryI18nLike): string {
	const declared = entry.data.lang?.trim();
	if (declared) return declared;
	return splitEntryId(entry.id).lang;
}

/** 按翻译组聚合 */
export function groupEntriesByTranslation<E extends EntryI18nLike>(
	entries: readonly E[],
): Map<string, E[]> {
	const groups = new Map<string, E[]>();
	for (const entry of entries) {
		const key = entryTranslationKeyOf(entry);
		const bucket = groups.get(key);
		if (bucket) bucket.push(entry);
		else groups.set(key, [entry]);
	}
	return groups;
}

/** 按站点默认语言的优先级排列语言版本 */
export function sortLangVersions(
	versions: readonly LangVersion[],
): LangVersion[] {
	const byLang = new Map<string, LangVersion>();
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
		.filter((version): version is LangVersion => version !== undefined);
}

/**
 * 从同一翻译组里挑一个代表条目用于列表展示：
 * 默认语言优先，其次按 fallback 顺序；都没有语言标记时取第一条。
 */
export function pickRepresentativeEntry<E extends EntryI18nLike>(
	members: readonly E[],
	resolveTitle: (entry: E) => string = defaultTitle,
): E | undefined {
	if (members.length === 0) return undefined;
	const preferred = sortLangVersions(
		members.map((member) => ({
			lang: entryLangOf(member),
			slug: member.id,
			title: resolveTitle(member),
			description: member.data.description ?? "",
		})),
	)[0];
	if (preferred) {
		const hit = members.find((member) => member.id === preferred.slug);
		if (hit) return hit;
	}
	return members[0];
}

function defaultTitle(entry: EntryI18nLike): string {
	return entry.data.title?.trim() || entry.id;
}

/**
 * 收集每个翻译组的语言版本，返回 entry.id → 语言信息 的映射。
 * 调用方负责把结果回填/缓存（getCollection 每次可能返回新的 entry 对象）。
 */
export function collectEntryLanguages<E extends EntryI18nLike>(
	entries: readonly E[],
	resolveTitle: (entry: E) => string = defaultTitle,
): Map<string, EntryLanguagesPayload> {
	const byEntryId = new Map<string, EntryLanguagesPayload>();
	for (const members of groupEntriesByTranslation(entries).values()) {
		const collected: LangVersion[] = [];
		for (const member of members) {
			const lang = entryLangOf(member);
			if (!lang) continue;
			if (collected.some((item) => sameLang(item.lang, lang))) continue;
			collected.push({
				lang,
				slug: member.id,
				title: resolveTitle(member),
				description: member.data.description ?? "",
			});
		}

		const versions = sortLangVersions(collected);
		const languages = versions.map((version) => version.lang);
		const payload: EntryLanguagesPayload = {
			languages,
			langVersions: versions,
		};
		for (const member of members) {
			byEntryId.set(member.id, payload);
		}
	}
	return byEntryId;
}

/** 每个翻译组的语言版本路径（lang-index 注册用） */
export function buildEntryLangGroups<E extends EntryI18nLike>(
	entries: readonly E[],
): EntryLangGroup[] {
	const groups: EntryLangGroup[] = [];
	for (const [key, members] of groupEntriesByTranslation(entries)) {
		const versions: { lang: string; slug: string }[] = [];
		const seen = new Set<string>();
		for (const member of members) {
			const lang = entryLangOf(member);
			if (!lang) continue;
			const canon = canonicalLang(lang);
			if (canon === "" || seen.has(canon)) continue;
			seen.add(canon);
			versions.push({ lang, slug: member.id });
		}
		if (versions.length > 0) groups.push({ key, versions });
	}
	return groups;
}
