import { fileURLToPath } from "node:url";
import sitemap from "@astrojs/sitemap";
import svelte from "@astrojs/svelte";
import { pluginCollapsibleSections } from "@expressive-code/plugin-collapsible-sections";
import { pluginLineNumbers } from "@expressive-code/plugin-line-numbers";
import { iconifyBundlePlugin } from "@kirchdev/vite-plugin-iconify-bundle";
import swup from "@swup/astro";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "astro/config";
import expressiveCode from "astro-expressive-code";
import htmlMinifier from "astro-html-minifier-next";
import icon from "astro-icon";
import rehypeAutolinkHeadings from "rehype-autolink-headings";
import rehypeComponents from "rehype-components"; /* Render the custom directive content */
import rehypeExternalLinks from "rehype-external-links";
import rehypeKatex from "rehype-katex";
import rehypeSlug from "rehype-slug";
import remarkDirective from "remark-directive"; /* Handle directives */
import remarkGithubAdmonitionsToDirectives from "remark-github-admonitions-to-directives";
import remarkMath from "remark-math";
import remarkSectionize from "remark-sectionize";
import { loadSiteConfig } from "./scripts/lib/load-site-config.mjs";
import {
	discoverLockedPosts,
	readBuildId,
} from "./scripts/lib/locked-manifest.mjs";
import {
	siteConfig as appSiteConfig,
	expressiveCodeConfig,
} from "./src/config.ts";
import {
	contentSourcesPlugin,
	materializeContentSources,
} from "./src/plugins/content-sources.mjs";
import { pluginCustomCopyButton } from "./src/plugins/expressive-code/custom-copy-button.js";
import { pluginDynamicLineNumberWidth } from "./src/plugins/expressive-code/dynamic-line-number-width.ts";
import { pluginLanguageBadge } from "./src/plugins/expressive-code/language-badge.ts";
import { lockedImageOutputs } from "./src/plugins/locked-image-outputs.mjs";
import { AdmonitionComponent } from "./src/plugins/rehype-component-admonition.mjs";
import { GithubCardComponent } from "./src/plugins/rehype-component-github-card.mjs";
import { rehypeMermaid } from "./src/plugins/rehype-mermaid.mjs";
import { parseDirectiveNode } from "./src/plugins/remark-directive-rehype.js";
import { remarkExcerpt } from "./src/plugins/remark-excerpt.js";
import { remarkReadingTime } from "./src/plugins/remark-reading-time.mjs";
import { remarkResource } from "./src/plugins/remark-resource.mjs";
import { taxonomySourcesPlugin } from "./src/plugins/taxonomy-sources.mjs";
import { cssSvgDataUriMinPlugin } from "./src/plugins/vite-plugin-css-svg-min.mjs";
import { i18nDefaultPlugin } from "./src/plugins/vite-plugin-i18n-default.mjs";
import { svgRawMinPlugin } from "./src/plugins/vite-plugin-svg-raw-min.mjs";
import {
	CONTENT_PUBLIC_VIEW_REL,
	getContentSection,
} from "./src/utils/content-sections.ts";
// EC 配置的构建/客户端共用部分（客户端渲染器见 src/utils/ec-render.ts）
import {
	EC_DEFAULT_PROPS,
	EC_STYLE_OVERRIDES,
	ecThemeCssSelector,
} from "./src/utils/ec-shared.ts";

const siteConfig = loadSiteConfig();
const site = siteConfig.site;
const base = siteConfig.base;
// astro.config 在 prebuild 之外的场景（astro dev / astro check / 直接 astro build）
// 也会被加载，因此这里先物化内容视图，保证后面的 locked 扫描和 collection 读取到。
materializeContentSources();
const lockedPosts = discoverLockedPosts().map((entry) => ({
	...entry,
	basePath: getContentSection(entry.section).basePath,
}));

// https://astro.build/config
export default defineConfig({
	site,
	base,
	// public/ 也先物化成视图（本地 public/ + 内容仓库 public/），dev/build 统一从视图读取。
	publicDir: `./${CONTENT_PUBLIC_VIEW_REL}`,
	trailingSlash: "ignore",
	integrations: [
		swup({
			theme: false,
			animationClass: "transition-swup-", // see https://swup.js.org/options/#animationselector
			// the default value `transition-` cause transition delay
			// when the Tailwind class `transition-all` is used
			containers: ["main", "#TOC-sidebar-wrapper"],
			smoothScrolling: true,
			cache: true,
			preload: true,
			accessibility: true,
			updateHead: false,
			updateBodyClass: false,
			globalInstance: true,
		}),
		icon({
			include: {
				"preprocess: vitePreprocess(),": ["*"],
				"fa6-brands": ["*"],
				"fa6-regular": ["*"],
				"fa6-solid": ["*"],
			},
		}),
		expressiveCode({
			// 第一套是浅色主题（作为基础主题输出到 :root），第二套是深色主题
			themes: [expressiveCodeConfig.themeLight, expressiveCodeConfig.themeDark],
			// 站点自己用 html.dark 切换，不跟随 prefers-color-scheme，
			// 否则系统配色和手动切换会打架（第二套主题的变量会错位）
			useDarkModeMediaQuery: false,
			// 深色主题的变量只在 html.dark 下生效；浅色主题作为默认值不需要选择器
			themeCssSelector: ecThemeCssSelector,
			plugins: [
				pluginCollapsibleSections(),
				pluginLineNumbers(),
				pluginDynamicLineNumberWidth(),
				pluginLanguageBadge(),
				pluginCustomCopyButton(),
			],
			defaultProps: EC_DEFAULT_PROPS,
			styleOverrides: EC_STYLE_OVERRIDES,
			frames: {
				showCopyToClipboardButton: false,
			},
		}),
		svelte({
			compilerOptions: {
				experimental: {
					async: true,
				},
			},
		}),
		htmlMinifier({
			removeComments: true,
			collapseWhitespace: true,
			minifyCSS: true,
			minifyJS: true,
			minifySVG: true,
		}),
		sitemap({
			filter: (page) => {
				if (page.startsWith(site + "/http/")) return false;
				if (page.startsWith(site + "/locked-source/")) return false;
				for (const entry of lockedPosts) {
					if (
						page.startsWith(site + entry.basePath + "/" + entry.urlSlug + "/")
					) {
						return false;
					}
				}
				return true;
			},
		}),
		lockedImageOutputs(site),
	],
	markdown: {
		remarkPlugins: [
			remarkMath,
			remarkReadingTime,
			remarkExcerpt,
			remarkGithubAdmonitionsToDirectives,
			remarkDirective,
			remarkSectionize,
			parseDirectiveNode,
			// after parseDirectiveNode: it overwrites hName/hProperties on every
			// directive, so the ::resource card has to be built last
			remarkResource,
		],
		rehypePlugins: [
			[
				rehypeExternalLinks,
				{
					target: "_blank",
					rel: ["noopener", "noreferrer"],
				},
			],
			rehypeKatex,
			rehypeSlug,
			[
				rehypeComponents,
				{
					components: {
						github: GithubCardComponent,
						note: (x, y) => AdmonitionComponent(x, y, "note"),
						tip: (x, y) => AdmonitionComponent(x, y, "tip"),
						important: (x, y) => AdmonitionComponent(x, y, "important"),
						caution: (x, y) => AdmonitionComponent(x, y, "caution"),
						warning: (x, y) => AdmonitionComponent(x, y, "warning"),
					},
				},
			],
			[
				rehypeAutolinkHeadings,
				{
					behavior: "append",
					properties: {
						className: ["anchor"],
					},
					content: {
						type: "element",
						tagName: "span",
						properties: {
							className: ["anchor-icon"],
							"data-pagefind-ignore": true,
						},
						children: [
							{
								type: "text",
								value: "#",
							},
						],
					},
				},
			],
			// Keep this last: Expressive Code appends its rehype plugin after the
			// configured ones, and must not see the mermaid fence.
			rehypeMermaid,
		],
	},
	vite: {
		// 每次 build 的随机 id 注入客户端，生成 /locked/<buildId>/<file> 路径前缀缓存隔离，
		// 绕开 GitHub Pages 默认 600s HTTP 缓存（路径本身每次构建都变，不依赖 query 被忽略或 no-store）。
		define: {
			__LOCKED_BUILD_ID__: JSON.stringify(readBuildId()),
		},
		// JSON 模块只导出 default：避免动态 import JSON 时 Rollup 为每个顶层 key
		// 生成 named export（Twikoo 语言分片会因此多出约 1/3 的冗余代码）
		json: {
			namedExports: false,
		},
		resolve: {
			alias: [
				// shiki/wasm 替换为独立 .wasm 文件加载（base64 内联版不再进入 JS 产物），
				// 见 src/utils/onig-wasm.ts
				{
					find: /^shiki\/wasm$/,
					replacement: fileURLToPath(
						new URL("./src/utils/onig-wasm.ts", import.meta.url),
					),
				},
			],
		},
		plugins: [
			cssSvgDataUriMinPlugin(),
			i18nDefaultPlugin(appSiteConfig.lang),
			svgRawMinPlugin(),
			contentSourcesPlugin(),
			taxonomySourcesPlugin(),
			tailwindcss(),
			iconifyBundlePlugin({
				sourceDir: "src",
				collections: [
					"material-symbols",
					"fa6-solid",
					"fa6-brands",
					"fa6-regular",
				],
				extensions: [".svelte"],
				runtime: "@iconify/svelte",
			}),
		],
		build: {
			minify: "terser",
			sourcemap: false,
			terserOptions: {
				format: {
					comments: false,
				},
				compress: {
					drop_console: process.env.EC_DEBUG ? false : true,
					drop_debugger: true,
					passes: 2,
				},
			},
			assetsInlineLimit: 0,
			cssCodeSplit: false,
			cssMinify: "lightningcss",
			rollupOptions: {
				onwarn(warning, warn) {
					// temporarily suppress this warning
					if (
						warning.message.includes("is dynamically imported by") &&
						warning.message.includes("but also statically imported by")
					) {
						return;
					}
					// zod 4.6 源码里有 rollup 无法解析的注释标注，来自依赖本身，改不了
					if (warning.code === "INVALID_ANNOTATION") {
						return;
					}
					warn(warning);
				},
			},
		},
	},
});
