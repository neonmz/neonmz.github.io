// scripts/postbuild/generate-sw.mjs
// 生成 dist/sw.js 与 dist/_hash：
//   1. vite（terser 最高强度压缩，配置见 vite.sw.config.ts）把 src/sw/sw.ts 打包成
//      单文件 IIFE —— 编译方案自 packages/sw-ts 移植
//   2. 遍历 dist 生成 _hash 清单（每行 "<路径> <md5 前 8 位>"）
//
// SW 安装时拉取 /_hash，与本地保存的清单做 diff，只下载哈希变化的条目；
// 未在清单里登记的同源请求由 SW 直接判 404（manifestOnly），不再回源。
// sw.js 与 _hash 自身不写入清单：前者由浏览器按字节比较管理更新，后者是清单本体。

import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import { LOCKED_DIRECTORY } from "../../src/utils/locked-asset-format.ts";
import { lockedManifestPaths } from "../locked-manifest.mjs";
import { readResourceManifest } from "../resource-manifest.mjs";

const DIST = process.argv[2] || "dist";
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

await build({
	// fileURLToPath is safer than .pathname on Windows paths
	// (PR #29 by Mobell / mobellling/neonmzblog)
	configFile: fileURLToPath(
		new URL("../../vite.sw.config.ts", import.meta.url),
	),
	logLevel: "warn",
	build: {
		outDir: DIST,
		emptyOutDir: false,
	},
});

/**
 * 清单本体不写入清单：
 *  - `_hash` / `sw.js` 是固定名字；
 *  - `_hash-xxx` / `_hash.xxx` 是「多清单」模式下由其它流水线产出的附加清单
 *    （SW 侧通过 config.MANIFEST_URLS 指定），同样不该被当作普通资源缓存。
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

writeFileSync(join(DIST, "_hash"), lines.join("\n"));

const size = statSync(join(DIST, "sw.js")).size;
console.log(
	`[generate-sw] dist/sw.js ${(size / 1024).toFixed(2)} KB; _hash generated with ${files.length} files`,
);
