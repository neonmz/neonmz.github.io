// scripts/prebuild.mjs
// astro build 之前执行的准备脚本（与 postbuild.mjs 结构一致）。
// 顺序有讲究：copy-shiki-wasm 先于 locked 也无妨，两者互不依赖。
const scripts = [
	"./prebuild/copy-shiki-wasm.mjs",
	"./prebuild/locked.mjs",
];

for (const script of scripts) {
	await import(script);
}
