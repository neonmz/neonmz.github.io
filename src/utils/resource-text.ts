/**
 * `::resource` 文本预览的分类表（remark 插件构建期 + 浏览器端预览共用）。
 *
 * 只依赖纯数据与纯函数：构建期经 esbuild 由 astro.config 打包，浏览器端
 * 经 Vite 由 resource-preview.ts 打包。
 */

/**
 * 视为「可预览文本」的扩展名（小写）。
 * 判定规则是白名单：不在表内的扩展名一律不提供内联预览，
 * 避免 .exe / .zip 之类误判成文本。
 */
const TEXT_EXTENSIONS: readonly string[] = [
	// 纯文本
	"txt",
	"text",
	"log",
	"csv",
	"tsv",
	"srt",
	"vtt",
	"textile",
	// 标记 / 配置
	"md",
	"markdown",
	"mdx",
	"adoc",
	"rst",
	"org",
	"json",
	"jsonc",
	"json5",
	"yaml",
	"yml",
	"toml",
	"ini",
	"cfg",
	"conf",
	"env",
	"properties",
	"editorconfig",
	"gitignore",
	"npmrc",
	"xml",
	"html",
	"htm",
	"xhtml",
	"svg",
	"plist",
	// Web / 通用语言
	"js",
	"mjs",
	"cjs",
	"jsx",
	"ts",
	"mts",
	"cts",
	"tsx",
	"css",
	"scss",
	"sass",
	"less",
	"styl",
	"vue",
	"svelte",
	"astro",
	"graphql",
	"gql",
	"php",
	"rb",
	"py",
	"go",
	"rs",
	"java",
	"kt",
	"kts",
	"swift",
	"c",
	"h",
	"cpp",
	"cc",
	"cxx",
	"hpp",
	"hh",
	"cs",
	"m",
	"mm",
	"lua",
	"pl",
	"pm",
	"r",
	"sql",
	"dart",
	"scala",
	"hs",
	"ex",
	"exs",
	"clj",
	"cljs",
	"erl",
	"hrl",
	"groovy",
	"gradle",
	"cmake",
	"sh",
	"bash",
	"zsh",
	"fish",
	"ps1",
	"bat",
	"cmd",
	"dockerfile",
	"makefile",
	"justfile",
	"nginx",
	"vim",
	"tex",
	"bib",
	"diff",
	"patch",
	"prisma",
	"sol",
	"zig",
	"nim",
	"v",
];

/** 构建期对本地文件启用的预览体积上限；超出只提供下载 */
export const RESOURCE_PREVIEW_MAX_BYTES: number = 256 * 1024;

/** 浏览器端单次预览的最大字符数（外部资源体积未知，超长截断） */
export const RESOURCE_PREVIEW_MAX_CHARS: number = 100_000;

/** 扩展名 → shiki 语法语言（未收录的文本扩展名回退 plaintext） */
const EXTENSION_LANGUAGES: Readonly<Record<string, string>> = {
	js: "javascript",
	mjs: "javascript",
	cjs: "javascript",
	jsx: "jsx",
	ts: "typescript",
	mts: "typescript",
	cts: "typescript",
	tsx: "tsx",
	vue: "vue",
	svelte: "svelte",
	astro: "astro",
	css: "css",
	scss: "scss",
	sass: "sass",
	less: "less",
	styl: "stylus",
	json: "json",
	jsonc: "jsonc",
	json5: "json5",
	html: "html",
	htm: "html",
	xhtml: "html",
	xml: "xml",
	svg: "xml",
	plist: "xml",
	md: "markdown",
	markdown: "markdown",
	mdx: "mdx",
	yml: "yaml",
	yaml: "yaml",
	toml: "toml",
	ini: "ini",
	cfg: "ini",
	conf: "ini",
	env: "ini",
	properties: "ini",
	gitignore: "ini",
	npmrc: "ini",
	editorconfig: "ini",
	php: "php",
	rb: "ruby",
	py: "python",
	go: "go",
	rs: "rust",
	java: "java",
	kt: "kotlin",
	kts: "kotlin",
	swift: "swift",
	c: "c",
	h: "c",
	cpp: "cpp",
	cc: "cpp",
	cxx: "cpp",
	hpp: "cpp",
	hh: "cpp",
	cs: "csharp",
	m: "objc",
	mm: "objc",
	lua: "lua",
	pl: "perl",
	pm: "perl",
	r: "r",
	sql: "sql",
	dart: "dart",
	scala: "scala",
	hs: "haskell",
	ex: "elixir",
	exs: "elixir",
	clj: "clojure",
	cljs: "clojure",
	erl: "erlang",
	hrl: "erlang",
	groovy: "groovy",
	gradle: "groovy",
	cmake: "cmake",
	sh: "bash",
	bash: "bash",
	zsh: "bash",
	fish: "fish",
	ps1: "powershell",
	bat: "bat",
	cmd: "bat",
	vim: "vim",
	dockerfile: "dockerfile",
	makefile: "makefile",
	justfile: "makefile",
	nginx: "nginx",
	tex: "latex",
	bib: "bibtex",
	diff: "diff",
	patch: "diff",
	prisma: "prisma",
	sol: "solidity",
	zig: "zig",
	nim: "nim",
	v: "v",
	graphql: "graphql",
	gql: "graphql",
	adoc: "asciidoc",
	rst: "restructuredtext",
	org: "org",
};

/** `a.Dockerfile` / `Makefile` 这类无后缀（或特殊命名）的文件名按整名匹配 */
const WHOLE_NAME_LANGUAGES: Readonly<Record<string, string>> = {
	dockerfile: "dockerfile",
	makefile: "makefile",
	justfile: "makefile",
	"cmakelists.txt": "cmake",
	".gitignore": "ini",
	".npmrc": "ini",
	".editorconfig": "ini",
};

/** 浏览器可直接内联展示的媒体扩展名 → 预览类型 */
const MEDIA_EXTENSIONS: Readonly<Record<string, "image" | "video" | "audio">> =
	{
		// 图片（svg 经 <img> 展示不会执行脚本，安全）
		avif: "image",
		apng: "image",
		bmp: "image",
		gif: "image",
		ico: "image",
		jpeg: "image",
		jpg: "image",
		png: "image",
		svg: "image",
		webp: "image",
		// 视频
		mp4: "video",
		m4v: "video",
		webm: "video",
		ogv: "video",
		mov: "video",
		// 音频
		mp3: "audio",
		m4a: "audio",
		ogg: "audio",
		oga: "audio",
		opus: "audio",
		wav: "audio",
		aac: "audio",
		flac: "audio",
	};

/** 内联预览类型 */
export type ResourcePreviewKind = "text" | "image" | "video" | "audio";

/**
 * 取资源的内联预览类型（媒体优先于文本：svg 按 image 展示）。
 * @param fileName 文件名（或带路径的 src，取最后一段）
 * @returns 预览类型；不可预览返回 null
 */
export function resourcePreviewKind(
	fileName: string,
): ResourcePreviewKind | null {
	const media: "image" | "video" | "audio" | null = resourceMediaKind(fileName);
	if (media) return media;
	return resourceLanguageFor(fileName) === null ? null : "text";
}

/**
 * 取文件的媒体预览类型（浏览器原生支持的 img/video/audio）。
 * @param fileName 文件名（或带路径的 src，取最后一段）
 * @returns 媒体类型；非媒体返回 null
 */
export function resourceMediaKind(
	fileName: string,
): "image" | "video" | "audio" | null {
	const name: string =
		fileName.split(/[?#]/, 1)[0].split("/").pop()?.toLowerCase() ?? "";
	const dot: number = name.lastIndexOf(".");
	if (dot < 0 || dot === name.length - 1) return null;
	return MEDIA_EXTENSIONS[name.slice(dot + 1)] ?? null;
}

/**
 * 取文件的 shiki 语法语言。
 * @param fileName 文件名（或带路径的 src，取最后一段）
 * @returns shiki 语言名；不可预览返回 null
 */
export function resourceLanguageFor(fileName: string): string | null {
	const name: string =
		fileName.split(/[?#]/, 1)[0].split("/").pop()?.toLowerCase() ?? "";
	const whole: string | undefined = WHOLE_NAME_LANGUAGES[name];
	if (whole) return whole;
	const dot: number = name.lastIndexOf(".");
	if (dot < 0 || dot === name.length - 1) return null;
	const ext: string = name.slice(dot + 1);
	if (!TEXT_EXTENSIONS.includes(ext)) return null;
	return EXTENSION_LANGUAGES[ext] ?? "plaintext";
}
