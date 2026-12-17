/**
 * `shiki/wasm` 的替换模块（经 astro.config 的 vite.resolve.alias 挂载）。
 *
 * shiki 自带的 `shiki/wasm` 是 base64 内联版（~600KB 直接打进 JS），这里改为
 * 加载独立 .wasm 文件：把 shiki 的 onig.wasm 放进 src/assets/，通过 `?url`
 * 导入让 Vite 作为静态 asset 输出（带内容 hash，缓存友好），无需 public 中转：
 * - 浏览器：运行时 fetch 该 asset URL（GitHub Pages 会发送正确的
 *   application/wasm 响应头，可直接走 instantiateStreaming）；
 * - Node（构建期 EC 渲染）：`import.meta.resolve` 定位磁盘上的原始 wasm 文件
 *   直接读取，不经任何网络。
 *
 * 内联版因此完全退出产物：客户端与 SSR bundle 都不再包含 base64 wasm。
 *
 * .build-cache/onig.wasm 由 scripts/prebuild/copy-shiki-wasm.mjs 在每次
 * astro build 前从 node_modules/shiki/dist/onig.wasm 复制生成（已 gitignore），
 * 所以升级 shiki 后无需手动同步。
 */

type Instantiator = (info: WebAssembly.Imports) => Promise<WebAssembly.Exports>;

/**
 * 独立 wasm 的浏览器 URL。Vite 把 `../../.build-cache/onig.wasm?url` 转成 hash 后的
 * asset 引用（assetsInlineLimit:0 保证不内联）。
 * 注意：不能写 `shiki/onig.wasm?url`——shiki 在 SSR 下被 externalize，
 * 带 ?url 的包内子路径无法解析；用 src 内的物理副本绕开。
 */
import wasmUrl from "../../.build-cache/onig.wasm?url";

const WASM_URL = wasmUrl;

/** Node 构建期用的磁盘 wasm 路径（进程内只解析一次） */
let nodeWasmPath: string | null = null;

const getWasmInstance: Instantiator = async (info) => {
	// 浏览器上没有 process，用 typeof 探测；该分支只会在构建期渲染时执行
	const isNode =
		typeof process !== "undefined" && process.versions?.node != null;
	if (isNode) {
		nodeWasmPath ??= new URL(import.meta.resolve("shiki/onig.wasm")).pathname;
		const { readFile } = await import("node:fs/promises");
		// Buffer 是 ArrayBufferView，可直接作为 WebAssembly.instantiate 的字节源
		const bytes = await readFile(nodeWasmPath);
		return WebAssembly.instantiate(bytes, info).then((w) => w.instance.exports);
	}
	const response = await fetch(WASM_URL);
	return WebAssembly.instantiateStreaming(response, info).then(
		(w) => w.instance.exports,
	);
};

export { getWasmInstance as default, getWasmInstance };
