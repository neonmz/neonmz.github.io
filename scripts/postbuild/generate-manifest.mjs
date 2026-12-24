// scripts/postbuild/generate-manifest.mjs
// 遍历 dist 生成 /hash/ 下的分片清单，过滤 / pragma / 分片规则全部由
// ./config/hash-manifest.config.mjs 驱动：
//   1. 先写子清单 hash/_<n>（每行 "<路径> <md5 前 8 位>[,<pragma>...]"，每片最多
//      output.maxEntriesPerManifest 条）
//   2. 再写索引清单 hash/_index：只登记各子清单与 output.externManifest 的 hash 条目，
//      带 manifest pragma（子清单默认 scope "/"；extern 用 manifest=https://
//      保留跨源 scope），SW 动态注册它们
//
// SW 安装时拉取 /hash/_index（主索引），按 manifest pragma 发现并拉取各子清单，
// 合并后与本地保存的清单做 diff，只下载哈希变化的条目；未在清单里登记的同源
// 请求由 SW 直接判 404（manifestOnly），不再回源。
// sw.js、清单本体以及 filter.alwaysExclude / filter.exclude 命中的文件不写入清单；
// rules 为匹配条目注入 pragma，inject 可注入/覆盖静态条目。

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
import {
	DEFAULT_HASH_MANIFEST_CONFIG,
	loadHashManifestConfig,
	mergePragmas,
} from "./lib/hash-manifest-config.mjs";

const DIST = process.argv[2] || "dist";
const CONFIG_PATH =
	process.argv[3] ||
	process.env.HASH_MANIFEST_CONFIG ||
	DEFAULT_HASH_MANIFEST_CONFIG;
const config = await loadHashManifestConfig(CONFIG_PATH);
const {
	manifestDir: MANIFEST_DIR,
	indexFile: INDEX_FILE,
	childPrefix: CHILD_PREFIX,
	maxEntriesPerManifest: MAX_ENTRIES_PER_MANIFEST,
	externManifest: EXTERN_MANIFEST,
} = config.output;

const cleanPathOf = (f) => `/${f.split(/[\\/]/).join("/")}`;
const md5 = (data) => createHash("md5").update(data).digest("hex").slice(0, 8);
const formatLine = (path, hash, pragmas) =>
	`${path} ${hash}${pragmas.length ? `,${pragmas.join(",")}` : ""}`;

const files = readdirSync(DIST, { recursive: true })
	.map((f) => f.toString())
	.filter((f) => !(config.filter.excludeDotFiles && f.startsWith(".")))
	.filter((f) => config.isIncluded(cleanPathOf(f)))
	.filter((f) => statSync(join(DIST, f)).isFile());

const entries = new Map();
for (const f of files) {
	const cleanPath = cleanPathOf(f);
	const hash = md5(readFileSync(join(DIST, f)));
	entries.set(
		cleanPath,
		formatLine(cleanPath, hash, config.pragmasFor(cleanPath)),
	);
}

// Static entries from config (override a scanned entry with the same path)
for (const item of config.inject) {
	if (config.isStructuralExcluded(item.path)) continue;
	const pragmas = mergePragmas([
		...config.pragmasFor(item.path),
		...item.pragmas,
	]);
	entries.set(item.path, formatLine(item.path, item.hash, pragmas));
}

const lines = [...entries.values()];

// 清理旧版根目录清单（_hash / _hash.<n>）与上一次构建遗留的分片清单
for (const name of readdirSync(DIST)) {
	if (name === "_hash" || /^_hash\.\d+$/.test(name)) {
		rmSync(join(DIST, name), { force: true });
	}
}
const manifestDir = join(DIST, MANIFEST_DIR);
mkdirSync(manifestDir, { recursive: true });
const childNameRe = new RegExp(`^${CHILD_PREFIX}\\d+$`);
for (const name of readdirSync(manifestDir)) {
	if (name === INDEX_FILE || childNameRe.test(name)) {
		rmSync(join(manifestDir, name), { force: true });
	}
}

// 先写子清单，再写索引清单（索引只登记子清单与 extern 的 hash + manifest pragma）
const chunks = [];
for (let i = 0; i < lines.length; i += MAX_ENTRIES_PER_MANIFEST) {
	chunks.push(lines.slice(i, i + MAX_ENTRIES_PER_MANIFEST));
}
if (!chunks.length) chunks.push([]);

const indexLines = chunks.map((chunk, index) => {
	const name = `${CHILD_PREFIX}${index}`;
	const content = chunk.join("\n");
	writeFileSync(join(manifestDir, name), content);
	return `/${MANIFEST_DIR}/${name} ${md5(content)},manifest`;
});

const externPath = join(DIST, EXTERN_MANIFEST);
if (existsSync(externPath)) {
	// 外部资源清单登记跨源 URL，scope 用 "https://" 只匹配跨源 key
	indexLines.push(
		`/${EXTERN_MANIFEST} ${md5(readFileSync(externPath))},manifest=https://`,
	);
}

writeFileSync(join(manifestDir, INDEX_FILE), indexLines.join("\n"));

console.log(
	`[generate-manifest] /${MANIFEST_DIR}/${INDEX_FILE} with ${chunks.length} child manifest(s), ${lines.length} entries (config: ${CONFIG_PATH})`,
);
