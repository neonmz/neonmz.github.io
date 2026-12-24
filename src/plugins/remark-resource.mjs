// src/plugins/remark-resource.mjs
/**
 * `::resource{src="..."}` — embed a downloadable resource inside a post.
 *
 * Syntax (leaf directive, same family as `::github{}`):
 *
 *   ::resource{src="./files/handbook.pdf"}
 *   ::resource[Handbook]{src="./files/handbook.pdf" description="2026 edition"}
 *   ::resource{src="https://example.com/x.zip" name="x.zip"}
 *
 * Path rules:
 *   ./x, ../x   resolved next to the markdown file
 *   /x          left as-is (public/ or any other route)
 *   http(s)://  external link, never copied, never sealed
 *
 * Three build paths, one markup:
 *   - public post  → the href points at /_astro/<name>.<path-hash><ext>, which
 *                    postbuild/copy-resources.mjs fills in from the sources
 *   - locked post  → the href stays relative, so scripts/postbuild/lib/locked-assets.mjs
 *                    seals it into encrypted chunks exactly like an image.
 *                    Nothing is ever copied into dist for these.
 *   - external     → untouched
 *
 * This plugin must stay side-effect free: Astro caches rendered markdown in
 * node_modules/.astro/data-store.json, so anything written here would be lost on
 * the next build while the cached HTML kept pointing at it.
 *
 * The rendered anchor is a plain `<a href download>`, which is what the SW
 * sealer looks for (`a[href]` + `download` → download mode), and it carries
 * `data-no-swup` so the SPA router does not try to intercept the download.
 *
 * Inline preview: text files (rendered through Expressive Code) and
 * browser-native media (img/video/audio) additionally render a "view contents"
 * button plus an empty panel. On first expand, the client
 * (src/utils/resource-preview.ts) fetches/inserts the content with a loading
 * animation. Local files are gated at build time by extension and (for text)
 * size. Encrypted resources emit a hidden preview section that
 * resource-unlock.ts reveals with the session URL after unlocking;
 * `preview="false"` opts out entirely.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, resolve, sep } from "node:path";
import { h } from "hastscript";
// biome-ignore lint/suspicious/noShadowRestrictedNames: <toString from mdast-util-to-string>
import { toString } from "mdast-util-to-string";
import { visit } from "unist-util-visit";
import { siteConfig } from "../config.ts";
import I18nKey from "../i18n/i18nKey.ts";
import { getTranslation } from "../i18n/translation.ts";
import {
	CONTENT_PUBLIC_VIEW_REL,
	CONTENT_VIEW_REL,
	contentRootOf,
	contentSectionOfFile,
} from "../utils/content-sections.ts";
import {
	isLockedDeclared,
	RANDOM_PASSWORD_SENTINEL,
	readPasswordMeta,
} from "../utils/lock-meta.ts";
import {
	isLockedInlineType,
	lockedMimeType,
} from "../utils/locked-asset-format.ts";
import {
	formatResourceSize,
	resolveResourceFile,
	resourceAssetFor,
	resourceCandidates,
	resourceFileSize,
	resourceLockId,
	resourceSourcePath,
	resourceTypeLabel,
} from "../utils/resource-assets.ts";
import {
	RESOURCE_PREVIEW_MAX_BYTES,
	resourceLanguageFor,
	resourcePreviewKind,
} from "../utils/resource-text.ts";

const EXTERNAL_URL = /^(?:[a-z][a-z\d+.-]*:|\/\/)/i;
const PUBLIC_ROOT = resolve(process.cwd(), CONTENT_PUBLIC_VIEW_REL);

/** 当前 markdown 所属内容分区的根目录（posts / changelog），用于相对资源回退解析 */
function contentRootFor(directory) {
	const section = contentSectionOfFile(directory ?? "", process.cwd());
	return contentRootOf(section?.name ?? "posts");
}

const ICONS = {
	download:
		"M480-320 280-520l56-58 104 104v-326h80v326l104-104 56 58-200 200ZM240-160q-33 0-56.5-23.5T160-240v-120h80v120h480v-120h80v120q0 33-23.5 56.5T720-160H240Z",
	open: "M200-120q-33 0-56.5-23.5T120-200v-560q0-33 23.5-56.5T200-840h280v80H200v560h560v-280h80v280q0 33-23.5 56.5T760-120H200Zm188-212-56-56 372-372H560v-80h280v280h-80v-144L388-332Z",
	lock: "M240-640h360v-80q0-75-52.5-127.5T420-900q-75 0-127.5 52.5T240-720v80Zm-80 480q-33 0-56.5-23.5T80-240v-360q0-33 23.5-56.5T160-680h40v-80q0-116 82-198t198-82q116 0 198 82t82 198v80h40q33 0 56.5 23.5T880-600v360q0 33-23.5 56.5T800-160H160Zm320-280q33 0 56.5-23.5T520-520q0-33-23.5-56.5T440-600q-33 0-56.5 23.5T360-520q0 33 23.5 56.5T440-480Z",
	expand: "M480-313 287-506l51-51 142 142 142-142 51 51-193 193Z",
	spinner:
		"M480-80q-83 0-156-31.5T197-197q-54-54-85.5-127T80-480q0-83 31.5-156T197-763l56 57q-44 44-68.5 102.5T160-480q0 133 93.5 226.5T480-160q133 0 226.5-93.5T800-480q0-65-24.5-123.5T707-706l57-57q54 54 85.5 127T880-480q0 83-31.5 156T763-197q-54 54-127 85.5T480-80Z",
};

/** Mirrors `discoverLockedPosts()`: real password / random / inherit meta all count. */
function isLockedPost(frontmatter) {
	try {
		return isLockedDeclared(frontmatter);
	} catch (error) {
		throw new Error(`[remark-resource] ${error.message}`);
	}
}

function frontmatterPasswordMeta(frontmatter) {
	const raw =
		frontmatter?.passwordMeta ??
		frontmatter?.["password-meta"] ??
		frontmatter?.password_meta;
	try {
		return readPasswordMeta(raw);
	} catch (error) {
		throw new Error(`[remark-resource] ${error.message}`);
	}
}

/** 从构建清单读取锚点/随机条目的最终生效密码 */
function manifestEffectivePassword(filePath) {
	try {
		const manifestPath = resolve(
			process.cwd(),
			".build-cache/locked-manifest.json",
		);
		if (!existsSync(manifestPath)) return null;
		const entries = JSON.parse(readFileSync(manifestPath, "utf8"));
		if (!Array.isArray(entries)) return null;
		const rel = rootRelative(resolve(filePath));
		for (const entry of entries) {
			if (!entry || typeof entry.file !== "string") continue;
			const prefix = `${CONTENT_VIEW_REL}/${entry.section || "posts"}/`;
			if (rel.startsWith(prefix) && rel.slice(prefix.length) === entry.file)
				return typeof entry.password === "string" ? entry.password : null;
		}
	} catch {
		/* dev / 清理缓存时回退到同目录锚点扫描 */
	}
	return null;
}

function parseSiblingFrontmatter(text) {
	const match = /^---\s*\r?\n([\s\S]*?)\r?\n---/m.exec(text);
	if (!match) return null;
	const data = { algorithm: "none", password: "", passwordMeta: "" };
	for (const line of match[1].split(/\r?\n/)) {
		const a = /^algorithm:\s*(.*)$/.exec(line);
		if (a) data.algorithm = a[1].trim();
		const p = /^password:\s*(.*)$/.exec(line);
		if (p) data.password = p[1].trim();
		const m = /^(?:passwordMeta|password-meta):\s*(.*)$/i.exec(line);
		if (m) data.passwordMeta = m[1].trim();
	}
	return data;
}

/** dev 兜底：同目录兄弟 Markdown 中寻找同组锚点（真实密码或 random） */
function siblingAnchorPassword(file) {
	const dir = markdownDirectory(file);
	if (!dir) return null;
	try {
		for (const name of readdirSync(dir)) {
			if (!/\.mdx?$/i.test(name)) continue;
			const sibling = resolve(dir, name);
			if (sibling === resolve(file.path ?? "")) continue;
			const data = parseSiblingFrontmatter(readFileSync(sibling, "utf8"));
			if (!data) continue;
			const meta = frontmatterPasswordMeta(data);
			if (meta === "inherit") continue;
			if (meta === "random") return RANDOM_PASSWORD_SENTINEL;
			const algorithm = String(data.algorithm || "")
				.trim()
				.toLowerCase();
			if (
				algorithm.length > 0 &&
				algorithm !== "none" &&
				typeof data.password === "string" &&
				data.password.length > 0
			)
				return data.password;
		}
	} catch {
		/* 忽略 */
	}
	return null;
}

function resolvePostPassword(frontmatter, file, locked) {
	if (!locked) return "";
	const meta = frontmatterPasswordMeta(frontmatter);
	const explicit =
		typeof frontmatter?.password === "string" ? frontmatter.password : "";
	if (explicit && meta) {
		throw new Error(
			"[remark-resource] 不能同时设置 password 与 passwordMeta；请二选一",
		);
	}
	if (meta === "random") return RANDOM_PASSWORD_SENTINEL;
	if (meta === "inherit") {
		const path = file?.path ?? file?.history?.at(-1) ?? "";
		const fromManifest = path ? manifestEffectivePassword(path) : null;
		if (fromManifest) return fromManifest;
		const fallback = siblingAnchorPassword(file);
		if (fallback) return fallback;
		throw new Error(
			`[remark-resource] passwordMeta: inherit 找不到同组锚点密码（${path}）`,
		);
	}
	return explicit;
}

function readAttribute(value) {
	return typeof value === "string" && value.trim().length > 0
		? value.trim()
		: null;
}

/** 本地文件的预览体积门槛（外部资源体积未知，由浏览器端拉取时兜底截断）。 */
function isPreviewableSize(size) {
	return size !== null && size > 0 && size <= RESOURCE_PREVIEW_MAX_BYTES;
}

function readLabel(node) {
	// Leaf directives keep `[label]` as plain text children; container
	// directives wrap it in a paragraph flagged with `directiveLabel`.
	const label = toString(node).trim();
	return label.length > 0 ? label : null;
}

/** Directory of the markdown file currently being rendered. */
function markdownDirectory(file) {
	const path = file?.path ?? file?.history?.at(-1);
	if (typeof path !== "string" || path.length === 0) return null;
	return dirname(resolve(path));
}

/** Project-root-relative markdown path, used for stable resource ids. */
function markdownRelative(file) {
	const path = file?.path ?? file?.history?.at(-1);
	if (typeof path !== "string" || path.length === 0) return null;
	return rootRelative(resolve(path));
}

function rootRelative(file) {
	return file.startsWith(`${process.cwd()}${sep}`)
		? file
				.slice(process.cwd().length + 1)
				.split(sep)
				.join("/")
		: file.split(sep).join("/");
}

function normalizeBase(value) {
	if (typeof value !== "string") return "/";
	const trimmed = value.trim().replace(/^\/+|\/+$/g, "");
	return trimmed.length === 0 ? "/" : `/${trimmed}`;
}

function withBase(base, path) {
	const clean = path.startsWith("/") ? path : `/${path}`;
	return base === "/" ? clean : base + clean;
}

function translate(key, lang) {
	try {
		const table = getTranslation(lang || siteConfig.lang || "en");
		return table[key] ?? String(key);
	} catch {
		return String(key);
	}
}

/**
 * Turn `src` into `{ href, size, external }` following the rules in the header.
 * Throws when a relative file cannot be found, so a broken download link never
 * ships silently.
 */
function resolveTarget({ src, directory, locked, dev, base }) {
	if (EXTERNAL_URL.test(src)) return { href: src, size: null, external: true };

	if (src.startsWith("/")) {
		const size = resourceFileSize(
			resolve(PUBLIC_ROOT, `.${resourceSourcePath(src)}`),
		);
		return { href: withBase(base, src), size, external: false };
	}

	const contentRoot = contentRootFor(directory);
	const file = resolveResourceFile(src, directory, contentRoot);
	if (!file) {
		throw new Error(
			`[remark-resource] 找不到资源文件 "${src}"，已尝试：${resourceCandidates(
				resourceSourcePath(src),
				directory,
				contentRoot,
			).join("、")}`,
		);
	}
	const size = resourceFileSize(file);

	// Locked posts must keep the relative href: postbuild seals the file and
	// rewrites it to /_locked-resource/@SESSION@/<id>, so it is never published.
	if (locked) return { href: src, size, external: false };

	if (dev)
		return {
			href: withBase(base, `/${encodeURI(rootRelative(file))}`),
			size,
			external: false,
		};

	return {
		href: withBase(base, resourceAssetFor(file, process.cwd()).url),
		size,
		external: false,
	};
}

/**
 * 构建内联预览行（展开按钮 + 加载态 + 内容面板）。
 *
 * 面板初始为空：文本由浏览器端 resource-preview.ts 点击时拉取，代码文件
 * 用主站 Expressive Code 渲染（见 src/utils/ec-render.ts）。
 */
function buildPreviewSection({ href, kind, language, labels, mode }) {
	// mode：
	// - "inline"：公开/外链，href 直接写在按钮属性上，行直接可见；
	// - "anchor"：加密整篇文章的卡片——sealer 不会重写 data-* 属性，按钮不带
	//   href，点击时回退读卡片主 <a>（sealer 会把它重写为会话地址），行可见；
	// - "unlock"：独立加密卡片——会话地址解锁后才存在，行隐藏，解锁后由
	//   resource-unlock.ts 填入 href 并显示。
	const buttonProperties = {
		type: "button",
		class:
			"flex cursor-pointer items-center gap-1.5 text-xs font-medium text-[var(--primary)] transition hover:opacity-80",
		// 统一委托标记（resource-preview.ts 的事件委托用）；
		// data-resource-preview / -locked 由 mode 决定，见下
		"data-resource-preview-button": "",
		"data-resource-kind": kind,
		...(language ? { "data-resource-language": language } : {}),
		"aria-expanded": "false",
		...(mode === "inline"
			? { "data-resource-preview": href }
			: mode === "unlock"
				? { "data-resource-preview-locked": "" }
				: {}),
	};
	const rowHidden = mode === "unlock";
	return [
		h(
			"div",
			{
				class: `flex items-center border-t border-black/5 px-3 py-2 dark:border-white/10${rowHidden ? " hidden" : ""}`,
				...(rowHidden ? { "data-resource-preview-row": "" } : {}),
			},
			[
				h("button", buttonProperties, [
					h(
						"svg",
						{
							class:
								"resource-preview-chevron h-4 w-4 shrink-0 fill-current transition-transform",
							viewBox: "0 -960 960 960",
							"aria-hidden": "true",
						},
						[h("path", { d: ICONS.expand })],
					),
					h(
						"span",
						{
							"data-resource-preview-label": "",
							"data-i18n-key": I18nKey.resourcePreview,
						},
						labels.preview,
					),
				]),
			],
		),
		h(
			"div",
			{
				class: "hidden border-t border-black/5 dark:border-white/10",
				"data-resource-panel": "",
			},
			[
				h(
					"div",
					{
						class:
							"hidden items-center justify-center gap-2 px-3 py-6 text-sm text-black/50 dark:text-white/50",
						"data-resource-loading": "",
					},
					[
						h(
							"svg",
							{
								class: "h-4 w-4 shrink-0 animate-spin",
								viewBox: "0 -960 960 960",
								"aria-hidden": "true",
							},
							[h("path", { d: ICONS.spinner })],
						),
						h("span", {}, labels.loading),
					],
				),
				h("div", {
					class:
						"hidden px-3 py-3 text-sm text-red-500/90 dark:text-red-400/90",
					role: "alert",
					"data-resource-error": "",
				}),
				h("div", {
					class: kind === "text" ? "px-1 pb-1" : "px-3 py-3",
					"data-resource-content": "",
				}),
			],
		),
	];
}

function buildCard({
	href,
	name,
	fileName,
	meta,
	badge,
	download,
	labels,
	external,
	preview,
}) {
	const lines = [
		h(
			"span",
			{
				class:
					"block truncate text-sm font-bold text-black/85 dark:text-white/85",
			},
			name,
		),
	];
	if (meta)
		lines.push(
			h(
				"span",
				{
					class:
						"mt-0.5 block truncate text-xs text-black/45 dark:text-white/45",
				},
				meta,
			),
		);

	const action = download ? labels.download : labels.open;
	const actionKey = download ? I18nKey.resourceDownload : I18nKey.resourceOpen;

	return h(
		"div",
		{
			class: "card-base not-prose my-4",
			"data-pagefind-ignore": true,
			...(preview ? { "data-resource-card": "" } : {}),
		},
		[
			h(
				"a",
				{
					class:
						"no-styling flex items-center gap-3 p-3 transition hover:bg-[var(--btn-card-bg-hover)] active:bg-[var(--btn-card-bg-active)]",
					href,
					...(download ? { download: fileName } : {}),
					// Swup would otherwise treat the download as a page visit.
					...(external ? {} : { "data-no-swup": "" }),
				},
				[
					h(
						"span",
						{
							class:
								"flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[var(--btn-regular-bg)] text-[0.65rem] font-bold uppercase tracking-wide text-[var(--btn-content)]",
							"aria-hidden": "true",
						},
						badge,
					),
					h("span", { class: "min-w-0 flex-1" }, lines),
					h(
						"span",
						{
							class:
								"flex shrink-0 items-center gap-1.5 text-xs font-medium text-[var(--primary)]",
						},
						[
							h(
								"svg",
								{
									class: "h-4 w-4 shrink-0 fill-current",
									viewBox: "0 -960 960 960",
									"aria-hidden": "true",
								},
								[h("path", { d: download ? ICONS.download : ICONS.open })],
							),
							h("span", { "data-i18n-key": actionKey }, action),
						],
					),
				],
			),
			...(preview
				? buildPreviewSection({
						href: preview.href,
						kind: preview.kind,
						language: preview.language,
						mode: preview.mode,
						labels,
					})
				: []),
		],
	);
}

function buildLockedCard({
	id,
	name,
	fileName,
	meta,
	badge,
	mode,
	hiddenMeta,
	labels,
	preview,
}) {
	const lines = [
		h(
			"span",
			{
				class:
					"block truncate text-sm font-bold text-black/85 dark:text-white/85",
				"data-locked-resource-name": "",
				...(hiddenMeta ? { "data-i18n-key": I18nKey.resourceEncrypted } : {}),
			},
			hiddenMeta ? labels.encrypted : name,
		),
	];
	if (meta || hiddenMeta)
		lines.push(
			h(
				"span",
				{
					class: `mt-0.5 block truncate text-xs text-black/45 dark:text-white/45${hiddenMeta ? " hidden" : ""}`,
					"data-locked-resource-meta": "",
				},
				hiddenMeta ? "" : meta,
			),
		);

	const inputId = `locked-resource-${id}`;
	const properties = {
		class: "card-base not-prose my-4",
		"data-pagefind-ignore": true,
		"data-locked-resource": "",
		"data-resource-id": id,
		...(preview ? { "data-resource-card": "" } : {}),
		...(hiddenMeta
			? { "data-meta-hidden": "true" }
			: { "data-file-name": fileName, "data-mode": mode }),
	};
	return h("div", properties, [
		h(
			"div",
			{
				class: "flex items-center gap-3 p-3",
				"data-locked-resource-row": "",
			},
			[
				h(
					"span",
					{
						class:
							"flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[var(--btn-regular-bg)] text-[0.65rem] font-bold uppercase tracking-wide text-[var(--btn-content)]",
						"aria-hidden": "true",
						"data-locked-resource-badge": "",
						...(hiddenMeta
							? { "data-i18n-key": I18nKey.resourceFileType }
							: {}),
					},
					hiddenMeta ? labels.file : badge,
				),
				h("span", { class: "min-w-0 flex-1" }, lines),
				h(
					"button",
					{
						type: "button",
						class:
							"flex shrink-0 cursor-pointer items-center gap-1.5 text-xs font-medium text-[var(--primary)]",
						"data-locked-resource-trigger": "",
					},
					[
						h(
							"svg",
							{
								class: "h-4 w-4 shrink-0 fill-current",
								viewBox: "0 -960 960 960",
								"aria-hidden": "true",
							},
							[h("path", { d: ICONS.lock })],
						),
						h("span", { "data-i18n-key": I18nKey.lockedUnlock }, labels.unlock),
					],
				),
			],
		),
		h(
			"form",
			{
				class: "hidden items-center gap-2 px-3 pb-3",
				"data-locked-resource-form": "",
			},
			[
				h(
					"label",
					{
						class: "sr-only",
						for: inputId,
						"data-i18n-key": I18nKey.lockedPassword,
					},
					labels.password,
				),
				h("input", {
					id: inputId,
					class: "btn-regular px-3 py-2 flex-1 min-w-0 text-sm",
					type: "password",
					autocomplete: "off",
					placeholder: labels.password,
					"aria-label": labels.password,
					"data-i18n-aria-key": I18nKey.lockedPassword,
					"data-i18n-placeholder-key": I18nKey.lockedPassword,
				}),
				h(
					"button",
					{
						class: "btn-regular shrink-0 px-4 py-2 text-sm",
						type: "submit",
						"data-i18n-key": I18nKey.lockedUnlock,
					},
					labels.unlock,
				),
			],
		),
		h("p", {
			class: "hidden px-3 pb-3 -mt-1 text-sm text-[var(--primary)]",
			role: "alert",
			"data-locked-resource-error": "",
		}),
		...(preview
			? buildPreviewSection({
					// 解锁前会话地址不存在：按钮行整体隐藏，解锁后由
					// resource-unlock.ts 填入 href 并显示
					href: null,
					kind: preview.kind,
					language: preview.language,
					labels,
					mode: "unlock",
				})
			: []),
	]);
}

export function remarkResource(options = {}) {
	const base = normalizeBase(options.base ?? process.env.BASE_PATH ?? "/");

	return (tree, file) => {
		const frontmatter = file?.data?.astro?.frontmatter ?? {};
		const locked = isLockedPost(frontmatter);
		const postPassword = resolvePostPassword(frontmatter, file, locked);
		const dev = options.dev ?? process.env.NODE_ENV !== "production";
		const lang =
			typeof frontmatter.lang === "string" && frontmatter.lang.length > 0
				? frontmatter.lang
				: siteConfig.lang;
		const labels = {
			download: translate(I18nKey.resourceDownload, lang),
			open: translate(I18nKey.resourceOpen, lang),
			file: translate(I18nKey.resourceFileType, lang),
			encrypted: translate(I18nKey.resourceEncrypted, lang),
			unlock: translate(I18nKey.lockedUnlock, lang),
			password: translate(I18nKey.lockedPassword, lang),
			preview: translate(I18nKey.resourcePreview, lang),
			collapse: translate(I18nKey.resourceCollapse, lang),
			loading: translate(I18nKey.resourcePreviewLoading, lang),
			failed: translate(I18nKey.resourcePreviewFailed, lang),
		};
		const directory = markdownDirectory(file);
		const occurrences = new Map();

		visit(tree, "leafDirective", (node) => {
			if (node.name !== "resource") return;
			const attributes = node.attributes ?? {};
			const src = readAttribute(attributes.src);
			if (!src) {
				throw new Error(
					'[remark-resource] ::resource 缺少 src 属性，例如 ::resource{src="./files/a.pdf"}',
				);
			}
			const occurrence = occurrences.get(src) ?? 0;
			occurrences.set(src, occurrence + 1);

			const sourceName = src.split(/[?#]/, 1)[0].split("/").pop() ?? "";
			const name =
				readAttribute(attributes.name) ||
				readAttribute(attributes.title) ||
				readLabel(node) ||
				sourceName ||
				labels.file;
			const description =
				readAttribute(attributes.description) ?? readAttribute(attributes.desc);
			// `download="false"` opens the file in the browser. For encrypted
			// resources only inline-safe types can be opened — the SW refuses to
			// render anything else — so the rest degrades to a download.
			const wantsOpen = String(attributes.download ?? "true") === "false";
			// `preview="false"` opts out of the inline text preview.
			const wantsPreview =
				String(attributes.preview ?? "true") !== "false" &&
				readAttribute(attributes.preview)?.toLowerCase() !== "false";
			const badge =
				resourceTypeLabel(name) || resourceTypeLabel(src) || labels.file;

			// 内联预览：文本（EC 渲染）或浏览器原生支持的媒体（img/video/audio）。
			// 点击后由浏览器端 resource-preview.ts 拉取/插入。
			const previewKind = resourcePreviewKind(sourceName);
			const previewAllowed = (size) =>
				wantsPreview &&
				previewKind !== null &&
				(previewKind !== "text" || isPreviewableSize(size));

			// A resource password different from the article password (or any
			// password on a public post) seals the file with its own envelope.
			// password-meta="random" always seals with a build-time random
			// password; password-meta="inherit" follows an encrypted article.
			const resourcePassword = readAttribute(attributes.password);
			const rawResourceMeta =
				readAttribute(attributes["password-meta"]) ??
				readAttribute(attributes.passwordMeta) ??
				readAttribute(attributes.password_meta);
			let resourceMeta = null;
			if (rawResourceMeta) {
				try {
					resourceMeta = readPasswordMeta(rawResourceMeta);
				} catch (error) {
					throw new Error(`[remark-resource] ${error.message}`);
				}
			}
			if (resourcePassword && resourceMeta) {
				throw new Error(
					"[remark-resource] 资源不能同时设置 password 与 password-meta；请二选一",
				);
			}
			let independent = false;
			if (resourceMeta === "inherit") {
				if (!locked) {
					throw new Error(
						'[remark-resource] 公开文章的资源不能使用 password-meta="inherit"',
					);
				}
			} else if (resourceMeta === "random") {
				independent = true;
			} else {
				independent =
					!!resourcePassword && (!locked || resourcePassword !== postPassword);
			}

			let card;
			if (independent) {
				if (EXTERNAL_URL.test(src) || src.startsWith("/")) {
					throw new Error(
						`[remark-resource] 独立加密资源必须使用相对路径：${src}`,
					);
				}
				const contentRoot = contentRootFor(directory);
				const sourceFile = resolveResourceFile(src, directory, contentRoot);
				if (!sourceFile) {
					throw new Error(
						`[remark-resource] 找不到资源文件 "${src}"，已尝试：${resourceCandidates(
							resourceSourcePath(src),
							directory,
							contentRoot,
						).join("、")}`,
					);
				}
				const postFile = markdownRelative(file);
				if (!postFile) {
					throw new Error(
						`[remark-resource] 无法确定文章路径，无法生成资源 id：${src}`,
					);
				}
				const id = resourceLockId(postFile, src, occurrence);
				const size = resourceFileSize(sourceFile);
				const openable = isLockedInlineType(lockedMimeType(sourceName));
				const download = !wantsOpen || !openable;
				const sizeLabel = size === null ? null : formatResourceSize(size);
				const meta = [description, sizeLabel].filter(Boolean).join(" · ");
				const hiddenMeta =
					readAttribute(attributes.meta)?.toLowerCase() === "hidden" ||
					readAttribute(attributes.hidden)?.toLowerCase() === "true";
				card = buildLockedCard({
					id,
					name,
					fileName: sourceName || name,
					meta,
					badge,
					mode: download ? "download" : "open",
					hiddenMeta,
					labels,
					preview: previewAllowed(size)
						? {
								href: null,
								kind: previewKind,
								language: resourceLanguageFor(sourceName) ?? "",
							}
						: null,
				});
			} else {
				const target = resolveTarget({
					src,
					directory,
					locked,
					dev,
					base,
				});
				const openable =
					!locked || isLockedInlineType(lockedMimeType(sourceName));
				const download = target.external ? false : !wantsOpen || !openable;
				const size =
					target.size === null ? null : formatResourceSize(target.size);
				const meta = [description, size].filter(Boolean).join(" · ");
				// 加密整篇文章的资源：href 是封存路径，文章解锁后 SW 才会解密
				// 返回内容——但解锁前页面只有密码门，卡片根本不可见，因此
				// 解锁后预览直接可用，无需特殊处理。
				const previewAllowedForTarget = previewAllowed(target.size);
				card = buildCard({
					href: target.href,
					name,
					// the saved file keeps its real name even when a label is shown
					fileName: sourceName || name,
					meta,
					badge,
					download,
					labels,
					external: target.external,
					preview: previewAllowedForTarget
						? {
								href: target.href,
								kind: previewKind,
								language: resourceLanguageFor(sourceName) ?? "",
								mode: locked ? "anchor" : "inline",
							}
						: null,
				});
			}

			node.children = [];
			node.data = node.data ?? {};
			node.data.hName = card.tagName;
			node.data.hProperties = card.properties;
			node.data.hChildren = card.children;
		});
	};
}
