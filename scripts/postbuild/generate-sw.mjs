// scripts/postbuild/generate-sw.mjs
// 只负责编译 Service Worker：
//   vite（terser 最高强度压缩，配置见 vite.sw.config.ts）把 src/sw/sw.ts 打包成
//   单文件 IIFE 输出到 dist/sw.js —— 编译方案自 packages/sw-ts 移植。
//
// 清单（_hash 索引 + _hash.<n> 子清单）由 ./generate-manifest.mjs 单独生成。

import { statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";

const DIST = process.argv[2] || "dist";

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

const size = statSync(join(DIST, "sw.js")).size;
console.log(`[generate-sw] dist/sw.js ${(size / 1024).toFixed(2)} KB`);
