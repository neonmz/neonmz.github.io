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
 *   - locked post  → the href stays relative, so postbuild/locked-assets.mjs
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
 */
import { dirname, resolve, sep } from "node:path";
import { h } from "hastscript";
// biome-ignore lint/suspicious/noShadowRestrictedNames: <toString from mdast-util-to-string>
import { toString } from "mdast-util-to-string";
import { visit } from "unist-util-visit";
import { siteConfig } from "../config.ts";
import I18nKey from "../i18n/i18nKey.ts";
import { getTranslation } from "../i18n/translation.ts";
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
	resourceSourcePath,
	resourceTypeLabel,
} from "../utils/resource-assets.ts";

const EXTERNAL_URL = /^(?:[a-z][a-z\d+.-]*:|\/\/)/i;
const POSTS_ROOT = resolve(process.cwd(), "src/content/posts");
const PUBLIC_ROOT = resolve(process.cwd(), "public");

const ICONS = {
	download:
		"M480-320 280-520l56-58 104 104v-326h80v326l104-104 56 58-200 200ZM240-160q-33 0-56.5-23.5T160-240v-120h80v120h480v-120h80v120q0 33-23.5 56.5T720-160H240Z",
	open: "M200-120q-33 0-56.5-23.5T120-200v-560q0-33 23.5-56.5T200-840h280v80H200v560h560v-280h80v280q0 33-23.5 56.5T760-120H200Zm188-212-56-56 372-372H560v-80h280v280h-80v-144L388-332Z",
};

/** Mirrors `discoverLockedPosts()`: an algorithm plus a password means encrypted. */
function isLockedPost(frontmatter) {
	const algorithm =
		typeof frontmatter?.algorithm === "string"
			? frontmatter.algorithm.trim().toLowerCase()
			: "";
	return (
		algorithm.length > 0 &&
		algorithm !== "none" &&
		typeof frontmatter?.password === "string" &&
		frontmatter.password.length > 0
	);
}

function readAttribute(value) {
	return typeof value === "string" && value.trim().length > 0
		? value.trim()
		: null;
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

	const file = resolveResourceFile(src, directory, POSTS_ROOT);
	if (!file) {
		throw new Error(
			`[remark-resource] 找不到资源文件 "${src}"，已尝试：${resourceCandidates(
				resourceSourcePath(src),
				directory,
				POSTS_ROOT,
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

function buildCard({
	href,
	name,
	fileName,
	meta,
	badge,
	download,
	labels,
	external,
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
		{ class: "card-base not-prose my-4", "data-pagefind-ignore": true },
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
		],
	);
}

export function remarkResource(options = {}) {
	const base = normalizeBase(options.base ?? process.env.BASE_PATH ?? "/");

	return (tree, file) => {
		const frontmatter = file?.data?.astro?.frontmatter ?? {};
		const locked = isLockedPost(frontmatter);
		const dev = options.dev ?? process.env.NODE_ENV !== "production";
		const lang =
			typeof frontmatter.lang === "string" && frontmatter.lang.length > 0
				? frontmatter.lang
				: siteConfig.lang;
		const labels = {
			download: translate(I18nKey.resourceDownload, lang),
			open: translate(I18nKey.resourceOpen, lang),
			file: translate(I18nKey.resourceFileType, lang),
		};
		const directory = markdownDirectory(file);

		visit(tree, "leafDirective", (node) => {
			if (node.name !== "resource") return;
			const attributes = node.attributes ?? {};
			const src = readAttribute(attributes.src);
			if (!src) {
				throw new Error(
					'[remark-resource] ::resource 缺少 src 属性，例如 ::resource{src="./files/a.pdf"}',
				);
			}

			const target = resolveTarget({
				src,
				directory,
				locked,
				dev,
				base,
			});

			const sourceName = src.split(/[?#]/, 1)[0].split("/").pop() ?? "";
			const name =
				readAttribute(attributes.name) ||
				readAttribute(attributes.title) ||
				readLabel(node) ||
				sourceName ||
				labels.file;
			const description =
				readAttribute(attributes.description) ?? readAttribute(attributes.desc);
			// `download="false"` opens the file in the browser. For encrypted posts
			// only inline-safe types can be opened — the SW refuses to render
			// anything else — so the rest degrades to a download.
			const wantsOpen = String(attributes.download ?? "true") === "false";
			const openable =
				!locked || isLockedInlineType(lockedMimeType(sourceName));
			const download = target.external ? false : !wantsOpen || !openable;
			const size =
				target.size === null ? null : formatResourceSize(target.size);
			const meta = [description, size].filter(Boolean).join(" · ");
			const badge =
				resourceTypeLabel(name) || resourceTypeLabel(src) || labels.file;

			const card = buildCard({
				href: target.href,
				name,
				// the saved file keeps its real name even when a label is shown
				fileName: sourceName || name,
				meta,
				badge,
				download,
				labels,
				external: target.external,
			});

			node.children = [];
			node.data = node.data ?? {};
			node.data.hName = card.tagName;
			node.data.hProperties = card.properties;
			node.data.hChildren = card.children;
		});
	};
}
