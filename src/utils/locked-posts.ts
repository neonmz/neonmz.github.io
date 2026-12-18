import { type CollectionEntry, getCollection } from "astro:content";
import { createHash } from "node:crypto";
import { isLockedAlgorithm } from "@utils/locked-urls";

export type LockedPostEntry = CollectionEntry<"posts">;
export type LockedChangelogEntry = CollectionEntry<"changelog">;

export { isLockedAlgorithm } from "@utils/locked-urls";

/** Public URL slug for a locked entry; the real slug never appears in URLs. */
export function hashedSlug(slug: string): string {
	return createHash("sha256").update(slug).digest("hex").slice(0, 16);
}

function isLockedEntryData(data: {
	draft?: boolean;
	algorithm?: string;
	password?: string;
}): boolean {
	const draftOk = import.meta.env.PROD ? data.draft !== true : true;
	return (
		draftOk &&
		isLockedAlgorithm(data.algorithm) &&
		typeof data.password === "string" &&
		data.password.length > 0
	);
}

/**
 * 加密条目的筛选规则（posts / changelog 共用）：
 * 正式环境过滤草稿，且 algorithm 非 none 并带密码。
 */
export async function getLockedPosts(): Promise<LockedPostEntry[]> {
	return getCollection("posts", ({ data }) => isLockedEntryData(data));
}

export async function getLockedChangelogs(): Promise<LockedChangelogEntry[]> {
	return getCollection("changelog", ({ data }) => isLockedEntryData(data));
}

export async function getLockedPostByHash(
	hash: string,
): Promise<LockedPostEntry | null> {
	const posts = await getLockedPosts();
	return posts.find((post) => hashedSlug(post.id) === hash) ?? null;
}
