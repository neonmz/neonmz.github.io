import { type CollectionEntry, getCollection } from "astro:content";
import { createHash } from "node:crypto";
import { isLockedDeclared, resolveLockedEntries } from "@utils/lock-meta";
import { isLockedAlgorithm } from "@utils/locked-urls";

export type LockedPostEntry = CollectionEntry<"posts">;
export type LockedChangelogEntry = CollectionEntry<"changelog">;

export { isLockedAlgorithm } from "@utils/locked-urls";

/** Public URL slug for a locked entry; the real slug never appears in URLs. */
export function hashedSlug(slug: string): string {
	return createHash("sha256").update(slug).digest("hex").slice(0, 16);
}

function visibleEntries<E extends { data: { draft?: boolean } }>(
	entries: E[],
): E[] {
	return import.meta.env.PROD
		? entries.filter((entry) => entry.data.draft !== true)
		: entries;
}

/**
 * 加密条目的筛选规则（posts / changelog 共用）：
 * 正式环境过滤草稿；真实密码 / passwordMeta: random / inherit 都算加密条目，
 * 并统一解析多语言翻译组的 inherit 继承关系。
 */
export async function getLockedPosts(): Promise<LockedPostEntry[]> {
	const entries = visibleEntries(await getCollection("posts"));
	const states = resolveLockedEntries(entries);
	return entries.filter((entry) => states.has(entry.id));
}

export async function getLockedChangelogs(): Promise<LockedChangelogEntry[]> {
	const entries = visibleEntries(await getCollection("changelog"));
	const states = resolveLockedEntries(entries);
	return entries.filter((entry) => states.has(entry.id));
}

export async function getLockedPostByHash(
	hash: string,
): Promise<LockedPostEntry | null> {
	const posts = await getLockedPosts();
	return posts.find((post) => hashedSlug(post.id) === hash) ?? null;
}
