/* ==========================================================================
 * lang-index.ts —— lang-index.json 产物的共享类型 / 兼容工具
 *
 * 单文件模式（v1，条目总量不足一个分片时使用）：
 *   /lang-index.json → { version: 1, logical, pages: 路径 → 语言版本表 }
 *
 * 分片模式（v3，按翻译组切分，同一组的所有语言路径始终落在同一个分片）：
 *   /lang-index.json          → 元信息 + 路由表 + 分片地址列表
 *   /lang-index/<n>.json      → { groups: 翻译组表 }（每组只写一次）
 *
 * 主索引里的 routes 记录「规范化路径 → [分片下标, 分片内翻译组下标]」，
 * 客户端先读主索引再按路由只加载目标分片，不依赖路径哈希，也不会因为
 * 同一翻译组的多个语言路径而重复存储组数据。
 * ========================================================================== */

export const LANG_INDEX_VERSION = 3 as const;
/** 单文件模式版本号：条目装不满一个分片时直接输出整张索引 */
export const LANG_INDEX_SINGLE_VERSION = 1 as const;
/** 单个分片的目标路径条目数（按翻译组整组打包，防止单文件过大） */
export const LANG_INDEX_SHARD_TARGET = 16;

export type LangIndexRoute = [shard: number, group: number];

/** 单文件清单（v1）：路径 → { 语言: 实际路径 } 直接平铺 */
export interface LangIndexSingle {
	version: 1;
	defaultLang: string;
	fallback: string[];
	/** 逻辑路径集合（规范化 key）：只有这些路径参与语言劫持 */
	logical: string[];
	/** 规范化路径 → { 语言: 实际路径 } */
	pages: Record<string, Record<string, string>>;
}

export interface LangIndexShardedMain {
	version: 3;
	defaultLang: string;
	fallback: string[];
	shardSize: number;
	/** 分片路径（站点内绝对路径，如 /lang-index/0.json） */
	shards: string[];
	/** 规范化路径 key → [分片下标, 分片内翻译组下标] */
	routes: Record<string, LangIndexRoute>;
	/** 逻辑路径集合（规范化 key）：只有这些路径参与语言劫持 */
	logical: string[];
}

export type LangIndexMain = LangIndexSingle | LangIndexShardedMain;

export interface LangIndexShard {
	/** 本分片包含的完整翻译组表：语言 → 实际路径 */
	groups: Record<string, string>[];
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
