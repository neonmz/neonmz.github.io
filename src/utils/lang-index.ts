/* ==========================================================================
 * lang-index.ts —— lang-index.json 分片产物的共享类型 / 兼容工具
 *
 * v3 产物：
 *   /lang-index.json          → 元信息 + 分片地址列表（保持很小）
 *   /lang-index/<n>.json      → { logical, groups, pages } 分片
 *
 * 分片路由是确定性的：页面 key 先规范化（去尾斜杠、去 query/hash），再用
 * FNV-1a 哈希对分片数取模。构建端与客户端共用同一算法，因此客户端只按需
 * 加载目标路径所在分片，无需在首屏下载整张索引。
 * ========================================================================== */

export const LANG_INDEX_VERSION = 3 as const;
/** 单个分片的目标页面条目数（防止单文件过大） */
export const LANG_INDEX_SHARD_TARGET = 16;

export interface LangIndexMain {
	version: 3;
	defaultLang: string;
	fallback: string[];
	shardSize: number;
	/** 分片路径（站点内绝对路径，如 /lang-index/0.json） */
	shards: string[];
}

export interface LangIndexShard {
	/** 本分片包含的逻辑路径（规范化 key） */
	logical: string[];
	/** 翻译组表：语言 → 实际路径 */
	groups: Record<string, string>[];
	/** 规范化路径 → groups 下标（局部下标） */
	pages: Record<string, number>;
}

export interface LangIndexBuild {
	main: LangIndexMain;
	shards: LangIndexShard[];
}

/** 规范化索引查找 key：去 query/hash、合并斜杠、去尾部斜杠（根保留 /） */
export function langIndexKey(pathname: string): string {
	let path = String(pathname ?? "");
	const cut = path.search(/[?#]/);
	if (cut >= 0) path = path.slice(0, cut);
	if (!path.startsWith("/")) path = `/${path}`;
	path = path.replace(/\/{2,}/g, "/");
	if (path.length > 1) path = path.replace(/\/+$/, "");
	return path || "/";
}

/** FNV-1a 32-bit 哈希（构建端与客户端结果必须一致） */
export function langIndexShardHash(value: string): number {
	let hash = 0x811c9dc5;
	for (let i = 0; i < value.length; i++) {
		hash ^= value.charCodeAt(i);
		hash = Math.imul(hash, 0x01000193);
	}
	return hash >>> 0;
}

export function langIndexShardCount(pageCount: number): number {
	return Math.max(
		1,
		Math.ceil(Math.max(0, pageCount) / LANG_INDEX_SHARD_TARGET),
	);
}

export function langIndexShardOf(
	pathOrKey: string,
	shardCount: number,
): number {
	if (shardCount <= 1) return 0;
	return langIndexShardHash(langIndexKey(pathOrKey)) % shardCount;
}
