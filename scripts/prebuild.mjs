// scripts/prebuild.mjs
// astro build 之前执行的准备脚本（与 postbuild.mjs 结构一致）。
// 顺序有讲究：materialize-content 必须最先执行，locked 会扫描合并后的内容视图。
const scripts = [
	"./prebuild/materialize-content.mjs",
	"./prebuild/copy-shiki-wasm.mjs",
	"./prebuild/locked.mjs",
];

for (const script of scripts) {
	await import(script);
}
