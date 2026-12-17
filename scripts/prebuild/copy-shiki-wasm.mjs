// scripts/prebuild/copy-shiki-wasm.mjs
// 把 shiki 的 onig.wasm 复制到项目内的构建中间目录 .build-cache/，供
// astro build 时由 Vite 作为静态 asset 输出（带内容 hash，不落 public）。
// 必须在 astro build 之前执行：src/utils/onig-wasm.ts 通过
// `../../.build-cache/onig.wasm?url` 引用它。
//
// 源和目标都由脚本解析/生成，不入库；升级 shiki 后下次 build 自动同步。

import { copyFileSync, mkdirSync, readdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const PNPM_STORE = resolve(ROOT, "node_modules/.pnpm");

// shiki 是 pnpm 间接依赖（无顶层链接），从 .pnpm store 里找
const shikiDir = readdirSync(PNPM_STORE).find((name) => /^shiki@/.test(name));
if (!shikiDir)
	throw new Error("[copy-shiki-wasm] 找不到 node_modules/.pnpm/shiki@*");
const SOURCE = resolve(
	PNPM_STORE,
	shikiDir,
	"node_modules/shiki/dist/onig.wasm",
);
const DEST = resolve(ROOT, ".build-cache/onig.wasm");

mkdirSync(dirname(DEST), { recursive: true });
copyFileSync(SOURCE, DEST);
console.log(
	`[copy-shiki-wasm] shiki@${shikiDir.split("@")[1]} -> .build-cache/onig.wasm`,
);
