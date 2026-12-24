// scripts/lib/locked-manifest.mjs
// Build-time bookkeeping for encrypted entries (posts + changelog).
//
// Content sections are declared in src/utils/content-sections.ts. Locked entries
// are selected by frontmatter, not by directory. Their public URL uses a hash of
// the collection entry id; the mapping lives in .build-cache/locked-manifest.json,
// which is consumed by the encryption and SW-manifest postbuild steps. Content
// roots are the materialized view (.build-cache/content), built by
// src/plugins/content-sources.mjs.

import { createHash, randomBytes } from "node:crypto";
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
} from "../../src/utils/content-sections.ts";
import {
	RANDOM_PASSWORD_SENTINEL,
	resolveLockedEntries,
} from "../../src/utils/lock-meta.ts";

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
 * Resolves real passwords, `passwordMeta: random` (build-time random password)
 * and `passwordMeta: inherit` (multi-language bundle inherits its group anchor).
 * @returns {{section: string, slug: string, urlSlug: string, algorithm: string, password: string, file: string}[]}
 */
export function discoverLockedPosts() {
	const locked = [];
	for (const section of CONTENT_SECTIONS) {
		const root = contentRootOf(section.name);
		const candidates = [];

		for (const file of walk(root)) {
			const text = readFileSync(file, "utf8");
			const match = /^---\s*\r?\n([\s\S]*?)\r?\n---/m.exec(text);
			if (!match) continue;

			let algorithm = "none";
			let password = "";
			let passwordMeta = "";
			let translationKey = "";
			let lang = "";
			let draft = false;
			for (const line of match[1].split(/\r?\n/)) {
				const a = /^algorithm:\s*(.*)$/.exec(line);
				if (a) algorithm = scalar(a[1]);
				const p = /^password:\s*(.*)$/.exec(line);
				if (p) password = scalar(p[1]);
				const m = /^(?:passwordMeta|password-meta):\s*(.*)$/i.exec(line);
				if (m) passwordMeta = scalar(m[1]);
				const t = /^translationKey:\s*(.*)$/.exec(line);
				if (t) translationKey = scalar(t[1]);
				const l = /^lang:\s*(.*)$/.exec(line);
				if (l) lang = scalar(l[1]);
				const d = /^draft:\s*(.*)$/.exec(line);
				if (d) draft = scalar(d[1]).toLowerCase() === "true";
			}
			if (draft) continue;

			let id = relative(root, file).replace(/\\/g, "/");
			id = id.replace(/\.(md|mdx)$/i, "");
			if (id.endsWith("/index")) id = id.slice(0, -"/index".length);
			if (id.endsWith("/_index")) id = id.slice(0, -"/_index".length);
			if (!id) id = "index";
			id = id
				.split("/")
				.map((segment) => slugSegment(segment))
				.join("/");

			candidates.push({
				section: section.name,
				id,
				urlSlug: hashLockedSlug(id),
				algorithm,
				password,
				passwordMeta,
				translationKey,
				lang,
				file: relative(root, file).replace(/\\/g, "/"),
			});
		}

		const states = resolveLockedEntries(
			candidates.map((entry) => ({
				id: entry.id,
				data: {
					algorithm: entry.algorithm,
					password: entry.password,
					passwordMeta: entry.passwordMeta,
					translationKey: entry.translationKey,
					lang: entry.lang,
				},
			})),
		);
		const randomByGroup = new Map();
		for (const entry of candidates) {
			const state = states.get(entry.id);
			if (!state) continue;
			let effectivePassword = state.password;
			if (effectivePassword === RANDOM_PASSWORD_SENTINEL) {
				if (!randomByGroup.has(state.groupKey)) {
					randomByGroup.set(
						state.groupKey,
						`rnd_${randomBytes(32).toString("base64url")}`,
					);
				}
				effectivePassword = randomByGroup.get(state.groupKey);
			}
			locked.push({
				section: entry.section,
				slug: entry.id,
				urlSlug: entry.urlSlug,
				algorithm: state.algorithm,
				password: effectivePassword,
				file: entry.file,
			});
		}
	}
	return locked;
}

/** @returns {string[]} */
export function discoverLockedSlugs() {
	return discoverLockedPosts().map((p) => p.urlSlug);
}
