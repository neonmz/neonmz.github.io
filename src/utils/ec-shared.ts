/**
 * Expressive Code 配置的「构建 / 客户端」共用部分。
 *
 * - 构建：astro.config.mjs 的 expressiveCode() 集成使用；
 * - 客户端：src/utils/ec-render.ts 用同一套配置在浏览器里渲染动态代码块
 *   （评论区代码块、::resource 文本预览），保证两处渲染结果外观一致。
 *
 * 注意：本文件会被打进前端 bundle，只允许纯数据与纯函数。
 */
import type { ExpressiveCodeTheme } from "expressive-code";

/** 主题：第一套浅色（基础），第二套深色（跟随 html.dark） */
export const EC_THEME_NAMES = ["github-light", "github-dark"] as const;

/** 深色主题的变量只在 html.dark 下生效；浅色主题作为默认值不需要选择器 */
export function ecThemeCssSelector(theme: ExpressiveCodeTheme): string {
	return theme.type === "dark" ? ".dark" : "";
}

/**
 * 构建与客户端共用的 styleOverrides。
 *
 * 不直接标注 EC 的 StyleOverrides 类型：textMarkers 的色相（delHue/insHue/
 * markHue）是 plugin-text-markers 注册的插件级样式设置，运行时接受数字，
 * 但 core 的类型表未收录，硬标注反而报错。消费方按需窄化。
 */
export const EC_STYLE_OVERRIDES = {
	codeBackground: "var(--codeblock-bg)",
	borderRadius: "0.75rem",
	borderColor: "none",
	codeFontSize: "0.875rem",
	codeFontFamily:
		"'JetBrains Mono Variable', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace",
	codeLineHeight: "1.5rem",
	frames: {
		editorBackground: "var(--codeblock-bg)",
		terminalBackground: "var(--codeblock-bg)",
		terminalTitlebarBackground: "var(--codeblock-topbar-bg)",
		editorTabBarBackground: "var(--codeblock-topbar-bg)",
		editorActiveTabBackground: "none",
		editorActiveTabIndicatorBottomColor: "var(--primary)",
		editorActiveTabIndicatorTopColor: "none",
		editorTabBarBorderBottomColor: "var(--codeblock-topbar-bg)",
		terminalTitlebarBorderBottomColor: "none",
	},
	textMarkers: {
		delHue: 0,
		insHue: 180,
		markHue: 250,
	},
};

/**
 * 构建与客户端共用的 defaultProps（showLineNumbers 由 plugin-line-numbers
 * 提供，core 的 props 类型表同样未收录，消费方按需窄化）。
 */
export const EC_DEFAULT_PROPS = {
	wrap: true,
	overridesByLang: {
		shellsession: {
			showLineNumbers: false,
		},
	},
};
