/**
 * Vite 插件：对所有 `*.svg?raw` 的内联图标做 SVGO 压缩。
 *
 * 为什么需要：
 *   - 原始 `?raw` 导入会把 SVG 原样作为字符串打进 JS/HTML 产物，Font Awesome
 *     每个文件都带一段 `<!--! ... -->` 许可注释（`!` 开头的注释默认会被 SVGO
 *     保留），而且路径数据未经整理；
 *   - 许可与出处已在 `src/components/twikoo/icons.ts` 与根目录 NOTICE 集中声明，
 *     因此这里关闭注释保留，直接剥除文件内注释并压缩空白/路径/属性。
 *
 * 仅接管带 `raw` 查询参数的 `.svg` 导入（其余 SVG 仍走 Vite 默认资源管线），
 * 且使用 `enforce: "pre"` 在 Vite 的 raw 资源插件之前返回压缩后的 JS 模块。
 */
import { readFile } from "node:fs/promises";
import { optimize } from "svgo";

/** SVGO 配置：保留渲染必需的 viewBox / width / height / fill 等属性，只压缩体积 */
const SVGO_OPTIONS = {
	multipass: true,
	plugins: [
		{
			name: "preset-default",
			params: {
				overrides: {
					// 许可声明已集中到源码注释与 NOTICE；文件内 `<!--! ... -->` 一并移除
					removeComments: { preservePatterns: false },
				},
			},
		},
	],
};

/**
 * @returns {import("vite").Plugin}
 */
export function svgRawMinPlugin() {
	return {
		name: "vite-plugin-svg-raw-min",
		enforce: "pre",
		async load(id) {
			const queryIndex = id.indexOf("?");
			if (queryIndex < 0) return null;
			const file = id.slice(0, queryIndex);
			if (!file.endsWith(".svg")) return null;
			const params = new URLSearchParams(id.slice(queryIndex + 1));
			if (!params.has("raw")) return null;

			const source = await readFile(file, "utf8");
			let data = source;
			try {
				const result = optimize(source, { path: file, ...SVGO_OPTIONS });
				if (typeof result.data === "string") data = result.data;
			} catch (error) {
				this.warn(
					`[svg-raw-min] SVGO 压缩失败，回退原始 SVG：${file}: ${
						error instanceof Error ? error.message : String(error)
					}`,
				);
			}
			this.addWatchFile(file);
			return `export default ${JSON.stringify(data)};`;
		},
	};
}
