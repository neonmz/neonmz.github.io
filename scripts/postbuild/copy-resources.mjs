// scripts/postbuild/copy-resources.mjs
// Publishes the files referenced by `::resource{src="./x"}` in Markdown.
//
// This step reads the *sources* instead of the rendered HTML on purpose: Astro
// caches rendered Markdown in node_modules/.astro/data-store.json, so a second
// build would never re-run the remark plugin and a render-time record would be
// lost while the cached HTML kept pointing at it.
//
// A file referenced **only** by encrypted posts is never copied: those keep
// their relative href and are sealed by encrypt-locked.mjs (same pipeline as
// images), so they can only be fetched through the Service Worker after
// unlocking.

import {
	copyFileSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import {
	CONTENT_VIEW_REL,
	contentRootOf,
	contentSectionOfFile,
} from "../../src/utils/content-sections.ts";
import { readPasswordMeta } from "../../src/utils/lock-meta.ts";
import {
	RESOURCE_MANIFEST_VERSION,
	resolveResourceFile,
	resourceAssetFor,
	resourceFileSize,
} from "../../src/utils/resource-assets.ts";
import { discoverLockedPosts } from "../lib/locked-manifest.mjs";
import { resourceManifestPath } from "../lib/resource-manifest.mjs";

const DIST = process.argv[2] || "dist";
const ROOT = process.cwd();
const CONTENT_ROOT = resolve(ROOT, CONTENT_VIEW_REL);
const EXTERNAL_URL = /^(?:[a-z][a-z\d+.-]*:|\/\/)/i;
const MARKDOWN = /\.mdx?$/i;
// remark-directive also accepts directives nested in lists/blockquotes, where
// the raw line can carry arbitrary container indentation or `>` markers.
// Quoted attribute values may contain `}` (CTF-style passwords often do), so
// only an unquoted `}` closes the directive block.
const DIRECTIVE =
	/^[ \t]*(?:>[ \t]*)*::resource(?:\[[^\]\n]*\])?\{((?:[^}"'\n]|"[^"\n]*"|'[^'\n]*')*)\}/gm;
const ATTRIBUTE = /([A-Za-z_][\w-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s}]+))/g;

const lockedPosts = new Map(
	discoverLockedPosts().map((post) => [
		resolve(contentRootOf(post.section, ROOT), post.file),
		post.password,
	]),
);

/** Drop fenced blocks and inline code so documented examples are not scanned. */
function stripCode(text) {
	return text
		.replace(/^([ \t]*)(`{3,}|~{3,})[^\n]*\n[\s\S]*?^\1\2[ \t]*$/gm, "")
		.replace(/`[^`\n]*`/g, "");
}

function readAttribute(attributes, name) {
	for (const match of attributes.matchAll(ATTRIBUTE)) {
		if (match[1] !== name) continue;
		return (match[2] ?? match[3] ?? match[4] ?? "").trim() || null;
	}
	return null;
}

function* markdownFiles(dir) {
	for (const item of readdirSync(dir, { withFileTypes: true })) {
		if (item.name.startsWith(".")) continue;
		const full = join(dir, item.name);
		if (item.isDirectory()) yield* markdownFiles(full);
		else if (MARKDOWN.test(item.name)) yield full;
	}
}

/** source file → { size, public } */
const referenced = new Map();

for (const file of markdownFiles(CONTENT_ROOT)) {
	const text = stripCode(readFileSync(file, "utf8"));
	const postPassword = lockedPosts.get(file);
	for (const match of text.matchAll(DIRECTIVE)) {
		const src = readAttribute(match[1], "src");
		if (!src || EXTERNAL_URL.test(src) || src.startsWith("/")) continue;
		const password = readAttribute(match[1], "password");
		const rawMeta =
			readAttribute(match[1], "password-meta") ??
			readAttribute(match[1], "passwordMeta");
		const passwordMeta = rawMeta ? readPasswordMeta(rawMeta) : null;
		if (password && passwordMeta) {
			throw new Error(
				`[copy-resources] 资源不能同时设置 password 与 password-meta：${file}`,
			);
		}
		// Independently encrypted resources are sealed by encrypt-locked.mjs
		// and must never be copied into the public /_astro/ directory.
		if (passwordMeta === "random") continue;
		if (passwordMeta === "inherit" && !postPassword) continue;
		if (password && (!postPassword || password !== postPassword)) continue;
		const section = contentSectionOfFile(file, ROOT);
		const contentRoot = contentRootOf(section?.name ?? "posts", ROOT);
		const source = resolveResourceFile(src, dirname(file), contentRoot);
		if (!source) {
			// The remark plugin fails the build on this; only reachable when a
			// cached render skipped it.
			console.warn(`[copy-resources] 找不到资源文件，跳过：${src}（${file}）`);
			continue;
		}
		const entry = referenced.get(source) ?? {
			size: resourceFileSize(source) ?? 0,
			public: false,
		};
		if (!postPassword) entry.public = true;
		referenced.set(source, entry);
	}
}

const resources = [];
for (const [source, entry] of referenced) {
	if (!entry.public) continue;
	const asset = resourceAssetFor(source, ROOT);
	const target = join(DIST, asset.path);
	mkdirSync(dirname(target), { recursive: true });
	copyFileSync(source, target);
	if (statSync(target).size !== entry.size) {
		console.warn(`[copy-resources] ${asset.path} 复制后大小与源文件不一致`);
	}
	resources.push({
		path: asset.path,
		file: relative(ROOT, source).split(sep).join("/"),
		size: entry.size,
	});
}

resources.sort((a, b) => a.path.localeCompare(b.path));
mkdirSync(dirname(resourceManifestPath), { recursive: true });
writeFileSync(
	resourceManifestPath,
	`${JSON.stringify(
		{ version: RESOURCE_MANIFEST_VERSION, resources },
		null,
		2,
	)}\n`,
);

const sealed = referenced.size - resources.length;
console.log(
	`[copy-resources] ${resources.length} 个资源已复制到 ${join(DIST, "_astro")}` +
		(sealed > 0
			? `，${sealed} 个仅用于加密文章（交由 encrypt-locked 处理）`
			: ""),
);
