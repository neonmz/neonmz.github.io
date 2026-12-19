/**
 * Expressive Code 浏览器端渲染器。
 *
 * 主站的 EC 是构建期（rehype-expressive-code）渲染静态 Markdown 的；评论区
 * 代码块和 ::resource 文本预览是运行时动态内容，EC 官方没有浏览器运行时，
 * 这里用 EC 的 Node API 在浏览器里重建一个渲染器实例：
 *
 * - 主题 / themeCssSelector / styleOverrides / defaultProps 与构建配置共用
 *   （./ec-shared），保证动态块与文章里的静态块外观一致；
 * - 语法引擎用 shiki 的 JavaScript 正则引擎（`shiki: { engine: "javascript" }`），
 *   纯 JS 无 wasm，可在浏览器直接跑；个别复杂语法与 oniguruma 有细微差异，
 *   对预览场景可以接受；
 * - 语言语法包按需动态加载（shiki/langs，Vite 自动分块），首次渲染某语言时
 *   才拉对应 chunk；
 * - EC 产物自带的 base styles / theme styles / 插件样式按内容去重后注入
 *   document.head，与构建期注入的样式内容一致，重复注入无副作用。
 *
 * 整个模块保持惰性：import 本文件不会加载 EC，首次真正渲染时才拉取 chunk。
 */
import {
	EC_DEFAULT_PROPS,
	EC_STYLE_OVERRIDES,
	ecThemeCssSelector,
} from "./ec-shared";

/** EC 实例（惰性单例；类型从包里取，运行时动态 import） */
type ExpressiveCodeInstance = import("expressive-code").ExpressiveCode;

/** EC 构造配置（用于窄化 shared 里未标注的插件级样式 / props） */
type ExpressiveCodeConfig = import("expressive-code").ExpressiveCodeConfig;

/** EC 插件（本地插件基于 @expressive-code/core 0.44.2 构建，类型层面与
 * expressive-code 0.44.3 的 core 副本不一致，但 0.44.x 的插件/钩子结构稳定，
 * astro.config 构建期同样是跨版本传入，运行时兼容；此处仅收窄类型。） */
type EcPlugin = import("expressive-code").ExpressiveCodePlugin;

/** 已注入的样式与 JS module（按内容去重，进程内共享） */
const injectedStyles = new Set<string>();
const injectedModules = new Set<string>();

/** EC 渲染器单例（加载失败缓存为 null，避免反复重试） */
let ecPromise: Promise<ExpressiveCodeInstance | null> | null = null;

/**
 * 获取（或创建）浏览器端 EC 渲染器。
 * @returns EC 实例；创建失败返回 null
 */
async function getEc(): Promise<ExpressiveCodeInstance | null> {
	ecPromise ??= (async () => {
		const [
			{ ExpressiveCode, loadShikiTheme },
			{ pluginLineNumbers },
			{ pluginDynamicLineNumberWidth },
			{ pluginLanguageBadge },
			{ pluginCustomCopyButton },
		] = await Promise.all([
			import("expressive-code"),
			import("@expressive-code/plugin-line-numbers"),
			import("../plugins/expressive-code/dynamic-line-number-width"),
			import("../plugins/expressive-code/language-badge"),
			import("../plugins/expressive-code/custom-copy-button"),
		]);
		const [light, dark] = await Promise.all([
			loadShikiTheme("github-light"),
			loadShikiTheme("github-dark"),
		]);
		return new ExpressiveCode({
			themes: [light, dark],
			// 与构建配置一致：站点用 html.dark 切换深色，不跟随 prefers-color-scheme
			themeCssSelector: ecThemeCssSelector,
			useDarkModeMediaQuery: false,
			// textMarkers 色相与 showLineNumbers 是插件级设置，core 类型表未收录，
			// 需要从 unknown 收窄（运行时接受，见上方 EcPlugin 注记）
			styleOverrides:
				EC_STYLE_OVERRIDES as unknown as ExpressiveCodeConfig["styleOverrides"],
			defaultProps:
				EC_DEFAULT_PROPS as unknown as ExpressiveCodeConfig["defaultProps"],
			// 复制按钮由主站全局点击委托处理（.copy-btn），不启用 EC 自带按钮
			frames: { showCopyToClipboardButton: false },
			plugins: [
				pluginLineNumbers(),
				pluginDynamicLineNumberWidth(),
				pluginLanguageBadge(),
				pluginCustomCopyButton(),
			] as unknown as EcPlugin[],
			// 语法引擎：不指定即 plugin-shiki 默认的 oniguruma + wasm。
			// 注意不要改回 `engine: "javascript"`——shiki 4.5 下 Vite 构建会把
			// plugin-shiki 里 JS 引擎的动态导入整段 tree-shake 掉（产物中只剩
			// oniguruma 分支），运行时 engine 变成 undefined 直接报错。
			// wasm 约 1MB，仅首次渲染代码块时按需加载。
			// shiki: { engine: "javascript" },
		});
	})();
	try {
		return await ecPromise;
	} catch (e) {
		ecPromise = null;
		console.error("[ec-render] Expressive Code 渲染器初始化失败", e);
		return null;
	}
}

/** 把样式文本注入 document.head（按内容去重）。 */
function injectStyles(styles: readonly string[]): void {
	for (const css of styles) {
		if (!css || injectedStyles.has(css)) continue;
		injectedStyles.add(css);
		const style = document.createElement("style");
		style.dataset.ecClient = "";
		style.textContent = css;
		document.head.appendChild(style);
	}
}

/** 把 EC 的 JS module 注入 document.head（按内容去重）。 */
function injectModules(modules: readonly string[]): void {
	for (const code of modules) {
		if (!code || injectedModules.has(code)) continue;
		injectedModules.add(code);
		const script = document.createElement("script");
		script.type = "module";
		script.dataset.ecClient = "";
		script.textContent = code;
		document.head.appendChild(script);
	}
}

/** 一次渲染产出的样式集合（base / theme / 插件样式，进程内只注入一次） */
let baseStylesInjected = false;

/** 确保全局样式（base + theme）与 EC 自带的 JS module 已注入。 */
async function ensureGlobalStyles(ec: ExpressiveCodeInstance): Promise<void> {
	if (baseStylesInjected) return;
	baseStylesInjected = true;
	const [baseStyles, themeStyles, jsModules] = await Promise.all([
		ec.getBaseStyles(),
		ec.getThemeStyles(),
		ec.getJsModules(),
	]);
	injectStyles([baseStyles, themeStyles]);
	injectModules(jsModules);
}

/** 渲染请求（与 EC 的 ExpressiveCodeBlockOptions 对齐的最小子集） */
export interface EcRenderRequest {
	/** 代码文本 */
	code: string;
	/** 语言标识（shiki 语言名；未知语言会退化为无高亮渲染） */
	language?: string;
	/** 代码块 meta（如 title、collapsible 标记） */
	meta?: string;
}

/**
 * 用 EC 渲染一段代码文本，返回可直接插入 DOM 的 HTML 字符串。
 *
 * 全局样式与本次渲染附带的样式 / JS module 会自动注入 head。
 * @param request 代码文本与语言
 * @returns EC 渲染出的 `<figure class="expressive-code">` HTML；渲染器不可用时返回 null
 */
export async function renderEcCodeHtml(
	request: EcRenderRequest,
): Promise<string | null> {
	const ec = await getEc();
	if (!ec) return null;
	await ensureGlobalStyles(ec);
	const { renderedGroupAst, styles } = await ec.render({
		code: request.code,
		language: request.language || "plaintext",
		meta: request.meta ?? "",
	});
	injectStyles([...styles]);
	const { toHtml } = await import("@expressive-code/core/hast");
	return toHtml(renderedGroupAst);
}

/**
 * 渲染单个代码块并替换容器内的原始 `<pre>`（评论区 / 预览区用）。
 * @param pre 原始 `<pre>` 元素（内含 `<code class="language-xxx">`）
 */
async function renderPreWithEc(pre: HTMLPreElement): Promise<void> {
	const code = pre.querySelector(":scope > code");
	if (!code) return;
	const languageClass = Array.from(code.classList).find((c) =>
		c.startsWith("language-"),
	);
	const html = await renderEcCodeHtml({
		code: code.textContent ?? "",
		language: languageClass?.slice("language-".length) ?? "",
	});
	if (!html) return;
	const template = document.createElement("template");
	template.innerHTML = html;
	const rendered = template.content.firstElementChild;
	if (rendered) pre.replaceWith(rendered);
}

/**
 * 把评论区的 mermaid fence 转成主站通用的占位节点，交给 Mermaid 组件渲染。
 * 不在这里直接渲染，避免把 mermaid 运行时耦合进评论代码块渲染器。
 * @param pre 原始 `<pre>`
 * @returns 是否是 mermaid 代码块
 */
function renderPreWithMermaid(pre: HTMLPreElement): boolean {
	const code = pre.querySelector(":scope > code");
	const languageClass = Array.from(code?.classList ?? []).find((c) =>
		c.startsWith("language-"),
	);
	if (languageClass !== "language-mermaid") return false;

	const source = (code?.textContent ?? "").replace(/\n$/, "");
	const placeholder = document.createElement("div");
	placeholder.className = "mermaid";
	placeholder.dataset.mermaidSource = source;
	placeholder.dataset.pagefindIgnore = "";
	placeholder.textContent = source;
	pre.replaceWith(placeholder);
	return true;
}

/**
 * 渲染容器内全部动态代码块（twikoo `codeRenderer` 扩展点）。
 *
 * 只处理尚未被 EC 接管的 `pre > code`（Prism 的 DOM 也兼容——它不改结构，
 * 直接用 textContent 重新走 EC 渲染即可）；渲染失败的单块保持原样，
 * 不影响其余块。mermaid 代码块会转成占位节点并通知全局渲染器。
 * @param root 容器元素
 */
export async function enhanceCodeBlocks(root: Element | null): Promise<void> {
	if (!root || typeof root.querySelectorAll !== "function") return;
	const targets = Array.from(root.querySelectorAll("pre")).filter(
		(pre) =>
			!pre.closest(".expressive-code") && pre.querySelector(":scope > code"),
	);
	// 逐块串行：EC 内部有进程级缓存，串行可避免同语言语法包并发重复拉取
	let hasMermaid = false;
	for (const pre of targets) {
		try {
			if (renderPreWithMermaid(pre)) {
				hasMermaid = true;
				continue;
			}
			await renderPreWithEc(pre);
		} catch (e) {
			// 渲染失败保持原始 pre（未高亮状态），绝不阻塞评论渲染；但留下日志便于定位
			console.error("[ec-render] 代码块渲染失败", e);
		}
	}
	if (hasMermaid) {
		window.dispatchEvent(new CustomEvent("mermaid:render"));
	}
}
