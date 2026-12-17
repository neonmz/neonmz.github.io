// scripts/postbuild/generate-manifest.mjs
// 遍历 dist 生成分片清单：
//   1. 先写子清单 _hash.<n>（每行 "<路径> <md5 前 8 位>"，每片最多
//      MAX_ENTRIES_PER_MANIFEST 条）
//   2. 再写索引清单 _hash（只含 "/_hash.<n> <hash>,manifest" 条目，SW 通过
//      manifest pragma 动态注册这些子清单）
//
// SW 安装时拉取 /_hash（索引），按 manifest pragma 发现并拉取各子清单，合并后
// 与本地保存的清单做 diff，只下载哈希变化的条目；未在清单里登记的同源请求由
// SW 直接判 404（manifestOnly），不再回源。
// sw.js、_hash 及 _hash.<n> 自身不写入清单：sw.js 由浏览器按字节比较管理更新，
// 后两者是清单本体。

import { createHash } from "node:crypto";
import {
	readdirSync,
	readFileSync,
	rmSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { LOCKED_DIRECTORY } from "../../src/utils/locked-asset-format.ts";
import { lockedManifestPaths } from "../locked-manifest.mjs";
import { readResourceManifest } from "../resource-manifest.mjs";

const DIST = process.argv[2] || "dist";
/** 单个子清单的最大条目数；超过后切分到 _hash.<n> */
const MAX_ENTRIES_PER_MANIFEST = 500;
// `/locked/` 的密文与分块不进清单，由 SW 的 MANIFEST_ONLY_EXCLUDE_PREFIX
// 放行后直接回源。
const SKIP_MANIFEST_PREFIXES = [LOCKED_DIRECTORY];
const lockedPaths = lockedManifestPaths();
// `::resource` copies live in /_astro/ under a stable name, so they are kept in
// the manifest (manifestOnly must not 404 them) but never prefetched: they are
// downloads, not page assets. Their hashed URL makes on-demand caching safe.
const resourcePaths = new Set(
	readResourceManifest().resources.map((entry) => `/${entry.path}`),
);

/**
 * 清单本体不写入清单：
 *  - `_hash` / `sw.js` 是固定名字；
 *  - `_hash.<n>` 是本脚本生成的子清单；
 *  - `_hash-xxx` / `_hash.xxx` 是「多清单」模式下由其它流水线产出的附加清单
 *    （SW 侧通过 config.MANIFEST_URLS 指定或 manifest pragma 动态注册），
 *    同样不该被当作普通资源缓存。
 *    `/mct/_hash`、`/OwO/_hash` 由前缀委派的外部流水线产出，不进本 dist。
 */
const isManifestFile = (f) =>
	f === "_hash" || /^_hash[-.][\w-]+$/.test(f.split(/[\\/]/).pop() || "");

const files = readdirSync(DIST, { recursive: true })
	.map((f) => f.toString())
	.filter((f) => !isManifestFile(f) && f !== "sw.js")
	.filter((f) => !f.startsWith("."))
	.filter((f) => {
		const cleanPath = `/${f.split(/[\\/]/).join("/")}`;
		return !SKIP_MANIFEST_PREFIXES.some((prefix) =>
			cleanPath.startsWith(prefix),
		);
	})
	.filter((f) => statSync(join(DIST, f)).isFile());

const lines = files.map((f) => {
	const buf = readFileSync(join(DIST, f));
	const hash = createHash("md5").update(buf).digest("hex").slice(0, 8);
	const cleanPath = `/${f.split(/[\\/]/).join("/")}`;
	// Locked page shells, ::resource copies and /music/ media stay in the
	// manifest so manifestOnly does not 404 them, but are never prefetched;
	// on-demand caching is still allowed (no `nocache`).
	const pragmas =
		lockedPaths.has(cleanPath) ||
		resourcePaths.has(cleanPath) ||
		cleanPath.startsWith("/music/")
			? ",noprefetch"
			: "";
	return `${cleanPath} ${hash}${pragmas}`;
});

// 清理上一次构建遗留的分片清单（_hash.<n>）
for (const name of readdirSync(DIST)) {
	if (/^_hash\.\d+$/.test(name)) rmSync(join(DIST, name), { force: true });
}

// 先写子清单，再写索引清单（_hash 只登记子清单的 hash + manifest pragma）
const chunks = [];
for (let i = 0; i < lines.length; i += MAX_ENTRIES_PER_MANIFEST) {
	chunks.push(lines.slice(i, i + MAX_ENTRIES_PER_MANIFEST));
}
if (!chunks.length) chunks.push([]);

const indexLines = chunks.map((chunk, index) => {
	const name = `_hash.${index}`;
	const content = chunk.join("\n");
	writeFileSync(join(DIST, name), content);
	const hash = createHash("md5").update(content).digest("hex").slice(0, 8);
	return `/${name} ${hash},manifest`;
});
writeFileSync(join(DIST, "_hash"), indexLines.join("\n"));

console.log(
	`[generate-manifest] _hash index with ${chunks.length} child manifest(s), ${files.length} files`,
);
