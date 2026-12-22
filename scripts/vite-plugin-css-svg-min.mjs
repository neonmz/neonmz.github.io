/**
 * Vite 插件：压缩 CSS 里作为 `mask-image` 使用的内联 SVG data URI
 * （`mask-image: url("data:image/svg+xml,...")`）。
 *
 * 为什么需要：
 *   - 主题的 admonition / GitHub 卡片图标以百分号编码的 SVG data URI 写在
 *     `src/styles/markdown-extend.css` 中，源文件是可读的完整 SVG，单文件
 *     带宽/路径精度都有压缩空间；
 *   - 这些图标仅作为 `mask-image` 使用：`mask-mode: match-source` 对图片取
 *     alpha 通道，容器已固定宽高并设置 `mask-size: contain`，因此 SVG 上的
 *     `width` / `height` / `aria-hidden` 以及非 `none` 的 `fill` 颜色都被忽略，
 *     可以去掉；路径坐标保留两位小数（视觉上无差异）。
 *
 * 只处理 `mask-image` 声明里的 data URI，避免误伤用作 `background-image` 等
 * 需要保留原始尺寸与颜色的 SVG。`enforce: "pre"` 在 Vite 内置 CSS 处理之前执行，
 * SVGO 失败或产物没有变小时保留原始 data URI，不阻塞构建。
 */
import { optimize } from "svgo";

const MASK_URI_RE =
	/((?:-webkit-)?mask-image\s*:\s*)url\(\s*(["'])(data:image\/svg\+xml[\s\S]*?)\2\s*\)/g;

const SVGO_OPTIONS = {
	multipass: true,
	floatPrecision: 2,
	plugins: [
		{
			name: "preset-default",
			params: {
				overrides: {
					removeComments: { preservePatterns: false },
				},
			},
		},
		"removeDimensions",
		{
			name: "removeAttrs",
			params: { attrs: ["aria-hidden"] },
		},
		{
			// mask 只看 alpha：非 none 的 fill 颜色可去掉（保留 fill="none"，
			// 否则原本不填充/镂空的路径会被默认的黑色填满）；stroke 同样保留结构
			name: "stripMaskFillColor",
			fn: () => ({
				element: {
					enter(node) {
						const fill = node.attributes?.fill;
						if (fill !== undefined && fill !== "none") {
							delete node.attributes.fill;
						}
					},
				},
			}),
		},
	],
};

/** 最小化百分号编码：只转义会破坏 CSS `url("...")` 或 URI 语法的字符 */
function encodeSvg(svg) {
	return svg
		.replace(/%/g, "%25")
		.replace(/#/g, "%23")
		.replace(/</g, "%3C")
		.replace(/>/g, "%3E")
		.replace(/"/g, "'");
}

/**
 * @param {string} uri 形如 `data:image/svg+xml,...`
 * @returns {{ uri: string, changed: boolean }}
 */
function optimizeDataUri(uri) {
	const marker = "data:image/svg+xml,";
	if (!uri.startsWith(marker)) return { uri, changed: false };
	const payload = uri.slice(marker.length);
	let svg;
	try {
		svg = decodeURIComponent(payload);
	} catch {
		return { uri, changed: false };
	}
	try {
		const result = optimize(svg, SVGO_OPTIONS);
		if (typeof result.data !== "string" || result.data.length === 0) {
			return { uri, changed: false };
		}
		const next = `${marker}${encodeSvg(result.data)}`;
		if (next.length >= uri.length) return { uri, changed: false };
		return { uri: next, changed: true };
	} catch {
		return { uri, changed: false };
	}
}

/**
 * @returns {import("vite").Plugin}
 */
export function cssSvgDataUriMinPlugin() {
	return {
		name: "vite-plugin-css-svg-data-uri-min",
		enforce: "pre",
		transform(code, id) {
			const file = id.split("?", 1)[0];
			if (!file.endsWith(".css") || !code.includes("mask-image")) {
				return null;
			}
			let changed = false;
			const next = code.replace(MASK_URI_RE, (full, prefix, quote, uri) => {
				const result = optimizeDataUri(uri);
				if (!result.changed) return full;
				changed = true;
				return `${prefix}url(${quote}${result.uri}${quote})`;
			});
			return changed ? { code: next, map: null } : null;
		},
	};
}
