// scripts/postbuild/generate-manifest.mjs
// 遍历 dist 生成 /hash/ 下的分片清单：
//   1. 先写子清单 hash/_<n>（每行 "<路径> <md5 前 8 位>"，每片最多
//      MAX_ENTRIES_PER_MANIFEST 条）
//   2. 再写索引清单 hash/_index：只登记各子清单与 /hash/extern 的 hash 条目，
//      带 manifest pragma（子清单默认 scope "/"；/hash/extern 用
//      manifest=https:// 保留跨源 scope），SW 动态注册它们
//
// SW 安装时拉取 /hash/_index（主索引），按 manifest pragma 发现并拉取各子清单，
// 合并后与本地保存的清单做 diff，只下载哈希变化的条目；未在清单里登记的同源
// 请求由 SW 直接判 404（manifestOnly），不再回源。
// sw.js、hash/_index、hash/_<n>、hash/extern 自身不写入清单：sw.js 由浏览器
// 按字节比较管理更新，其余是清单本体。

import { createHash } from "node:crypto";
import {
	existsSync,
	mkdirSync,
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
/** 清单文件所在子目录（与 public/hash/extern 同目录） */
const MANIFEST_DIR = "hash";
const INDEX_FILE = "_index";
const CHILD_PREFIX = "_";
/** 外部资源清单：由本脚本直接写进主索引并带跨源 scope */
const EXTERN_MANIFEST = `${MANIFEST_DIR}/extern`;
/** 单个子清单的最大条目数；超过后切分到 hash/_<n> */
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
 * 清单本体不写入普通清单：
 *  - `sw.js` 是固定名字（单独过滤）；
 *  - `hash/_index` 与 `hash/_<n>` 是本脚本生成的索引 / 子清单；
 *  - `hash/extern` 是外部资源清单，单独写进主索引（manifest=https://）；
 *  - 根目录遗留的 `_hash` / `_hash-xxx` / `_hash.xxx` 是旧版或外部流水线
 *    产出的清单，同样不该被当作普通资源缓存。
 */
const isManifestFile = (f) => {
	const p = f.split("\\").join("/");
	return (
		p === "_hash" ||
		/^_hash[-.][\w-]+$/.test(p.split("/").pop() || "") ||
		p === EXTERN_MANIFEST ||
		new RegExp(`^${MANIFEST_DIR}/(?:${INDEX_FILE}|${CHILD_PREFIX}\\d+)$`).test(
			p,
		)
	);
};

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

// 清理旧版根目录清单（_hash / _hash.<n>）与上一次构建遗留的分片清单
for (const name of readdirSync(DIST)) {
	if (name === "_hash" || /^_hash\.\d+$/.test(name)) {
		rmSync(join(DIST, name), { force: true });
	}
}
const manifestDir = join(DIST, MANIFEST_DIR);
mkdirSync(manifestDir, { recursive: true });
for (const name of readdirSync(manifestDir)) {
	if (name === INDEX_FILE || new RegExp(`^${CHILD_PREFIX}\\d+$`).test(name)) {
		rmSync(join(manifestDir, name), { force: true });
	}
}

// 先写子清单，再写索引清单（索引只登记子清单与 /hash/extern 的 hash + manifest pragma）
const chunks = [];
for (let i = 0; i < lines.length; i += MAX_ENTRIES_PER_MANIFEST) {
	chunks.push(lines.slice(i, i + MAX_ENTRIES_PER_MANIFEST));
}
if (!chunks.length) chunks.push([]);

const indexLines = chunks.map((chunk, index) => {
	const name = `${CHILD_PREFIX}${index}`;
	const content = chunk.join("\n");
	writeFileSync(join(manifestDir, name), content);
	const hash = createHash("md5").update(content).digest("hex").slice(0, 8);
	return `/${MANIFEST_DIR}/${name} ${hash},manifest`;
});

const externPath = join(DIST, EXTERN_MANIFEST);
if (existsSync(externPath)) {
	const hash = createHash("md5")
		.update(readFileSync(externPath))
		.digest("hex")
		.slice(0, 8);
	// 外部资源清单登记跨源 URL，scope 用 "https://" 只匹配跨源 key
	indexLines.push(`/${EXTERN_MANIFEST} ${hash},manifest=https://`);
}

writeFileSync(join(manifestDir, INDEX_FILE), indexLines.join("\n"));

console.log(
	`[generate-manifest] /${MANIFEST_DIR}/${INDEX_FILE} with ${chunks.length} child manifest(s), ${files.length} files`,
);
