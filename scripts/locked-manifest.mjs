// scripts/locked-manifest.mjs
// Build-time bookkeeping for encrypted entries (posts + changelog).
//
// Content sections are declared in src/utils/content-sections.ts. Locked entries
// are selected by frontmatter, not by directory. Their public URL uses a hash of
// the collection entry id; the mapping lives in .build-cache/locked-manifest.json,
// which is consumed by the encryption and SW-manifest postbuild steps. Content
// roots are the materialized view (.build-cache/content), built by
// scripts/content-sources.mjs.

import { createHash } from "node:crypto";
import {
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { dirname, extname, join, relative, resolve } from "node:path";
import {
	CONTENT_SECTIONS,
	contentRootOf,
} from "../src/utils/content-sections.ts";

const MANIFEST_FILE = resolve(
	process.cwd(),
	".build-cache/locked-manifest.json",
);
export const POSTS_ROOT = contentRootOf("posts");
const MD_EXTENSIONS = new Set([".md", ".mdx"]);

/** @returns {{slug: string, urlSlug: string, algorithm: string, password: string, file: string, page: string, source: string, payload: string}[]} */
export function readLockedManifest() {
	if (!existsSync(MANIFEST_FILE)) return [];
	try {
		const value = JSON.parse(readFileSync(MANIFEST_FILE, "utf8"));
		return Array.isArray(value) ? value : [];
	} catch {
		return [];
	}
}

/** @param {{slug: string, urlSlug: string, algorithm: string, password: string, file: string, page: string, source: string, payload: string}[]} entries */
export function writeLockedManifest(entries) {
	mkdirSync(dirname(MANIFEST_FILE), { recursive: true });
	writeFileSync(MANIFEST_FILE, `${JSON.stringify(entries, null, 2)}\n`);
}

export function clearLockedManifest() {
	writeLockedManifest([]);
}

/** @returns {Set<string>} */
export function lockedManifestPaths() {
	const out = new Set();
	for (const entry of readLockedManifest()) {
		if (entry.page) out.add(entry.page);
		if (entry.payload) out.add(entry.payload);
	}
	return out;
}

/** @returns {string[]} */
function walk(dir) {
	if (!existsSync(dir)) return [];
	const out = [];
	for (const name of readdirSync(dir)) {
		const full = join(dir, name);
		if (statSync(full).isDirectory()) out.push(...walk(full));
		else if (MD_EXTENSIONS.has(extname(name).toLowerCase())) out.push(full);
	}
	return out;
}

/** Strip a YAML (un)quoted scalar. @param {string} raw */
function scalar(raw) {
	const value = raw.trim();
	if (value.length >= 2) {
		const first = value[0];
		if ((first === '"' || first === "'") && value.at(-1) === first)
			return value.slice(1, -1);
	}
	return value.replace(/\s+#.*$/, "").trim();
}

/** @param {string} slug */
export function hashLockedSlug(slug) {
	return createHash("sha256").update(slug).digest("hex").slice(0, 16);
}

/**
 * 近似 Astro glob loader 的 github-slugger 段规则（小写、空格转 -、去标点）。
 * entry.id 必须与页面 getStaticPaths 里的 entry.id 完全一致，否则 hash 会对不上。
 * @param {string} segment
 */
function slugSegment(segment) {
	return segment
		.toLowerCase()
		.replace(/\s+/g, "-")
		.replace(/[^\p{L}\p{N}\p{M}_-]+/gu, "");
}

/**
 * Minimal frontmatter scan used by prebuild and astro.config (sitemap filter).
 * Full validation still happens through the Astro content collection schema.
 * @returns {{section: string, slug: string, urlSlug: string, algorithm: string, password: string, draft: boolean, file: string}[]}
 */
export function discoverLockedPosts() {
	const posts = [];
	for (const section of CONTENT_SECTIONS) {
		const root = contentRootOf(section.name);
		for (const file of walk(root)) {
			const text = readFileSync(file, "utf8");
			const match = /^---\s*\r?\n([\s\S]*?)\r?\n---/m.exec(text);
			if (!match) continue;

			let algorithm = "none";
			let password = "";
			let draft = false;
			for (const line of match[1].split(/\r?\n/)) {
				const a = /^algorithm:\s*(.*)$/.exec(line);
				if (a) algorithm = scalar(a[1]);
				const p = /^password:\s*(.*)$/.exec(line);
				if (p) password = scalar(p[1]);
				const d = /^draft:\s*(.*)$/.exec(line);
				if (d) draft = scalar(d[1]).toLowerCase() === "true";
			}
			if (!algorithm || algorithm === "none" || !password || draft) continue;

			let id = relative(root, file).replace(/\\/g, "/");
			id = id.replace(/\.(md|mdx)$/i, "");
			if (id.endsWith("/index")) id = id.slice(0, -"/index".length);
			if (id.endsWith("/_index")) id = id.slice(0, -"/_index".length);
			if (!id) id = "index";
			id = id
				.split("/")
				.map((segment) => slugSegment(segment))
				.join("/");

			posts.push({
				section: section.name,
				slug: id,
				urlSlug: hashLockedSlug(id),
				algorithm,
				password,
				file: relative(root, file).replace(/\\/g, "/"),
				draft,
			});
		}
	}
	return posts;
}

/** @returns {string[]} */
export function discoverLockedSlugs() {
	return discoverLockedPosts().map((p) => p.urlSlug);
}
