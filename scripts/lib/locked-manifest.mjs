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
const RESOURCE_KEYS_FILE = resolve(
	process.cwd(),
	".build-cache/locked-resources.json",
);
const BUILD_ID_FILE = resolve(process.cwd(), ".build-cache/build-id.json");
export const POSTS_ROOT = contentRootOf("posts");
const MD_EXTENSIONS = new Set([".md", ".mdx"]);

/** @returns {{section?: string, slug: string, urlSlug: string, algorithm: string, password: string, file: string, page: string, source: string, payload: string, title?: string, url?: string}[]} */
export function readLockedManifest() {
	if (!existsSync(MANIFEST_FILE)) return [];
	try {
		const value = JSON.parse(readFileSync(MANIFEST_FILE, "utf8"));
		return Array.isArray(value) ? value : [];
	} catch {
		return [];
	}
}

/** @param {{section?: string, slug: string, urlSlug: string, algorithm: string, password: string, file: string, page: string, source: string, payload: string, title?: string, url?: string}[]} entries */
export function writeLockedManifest(entries) {
	mkdirSync(dirname(MANIFEST_FILE), { recursive: true });
	writeFileSync(MANIFEST_FILE, `${JSON.stringify(entries, null, 2)}\n`);
}

export function clearLockedManifest() {
	writeLockedManifest([]);
}

/**
 * Independent `::resource` keys recorded by encrypt-locked.mjs so the CI key
 * exporter can publish them next to article keys.
 * @returns {{id: string, rawKey: string, payload: string, kind: 'resource', postHash: string, title: string, url: string, name: string}[]}
 */
export function readLockedResourceKeys() {
	if (!existsSync(RESOURCE_KEYS_FILE)) return [];
	try {
		const value = JSON.parse(readFileSync(RESOURCE_KEYS_FILE, "utf8"));
		return Array.isArray(value) ? value : [];
	} catch {
		return [];
	}
}

/** @param {{id: string, rawKey: string, payload: string, kind: 'resource', postHash: string, title: string, url: string, name: string}[]} entries */
export function writeLockedResourceKeys(entries) {
	mkdirSync(dirname(RESOURCE_KEYS_FILE), { recursive: true });
	writeFileSync(RESOURCE_KEYS_FILE, `${JSON.stringify(entries, null, 2)}\n`);
}

export function clearLockedResourceKeys() {
	writeLockedResourceKeys([]);
}

/**
 * Random per-build id written into every locked payload JSON and published
 * with the key table, so clients can detect a rebuild and refetch keys.
 * @param {string} build
 */
export function writeBuildId(build) {
	mkdirSync(dirname(BUILD_ID_FILE), { recursive: true });
	writeFileSync(
		BUILD_ID_FILE,
		`${JSON.stringify({ build, createdAt: Date.now() }, null, 2)}\n`,
	);
}

/**
 * Build-scoped public path of a locked payload JSON. Putting the build id in
 * the directory (`/locked/<build>/<id>.json`) rather than a query string means
 * every build produces brand-new static URLs, so neither GitHub Pages'
 * `max-age=600` HTTP cache nor CDNs/proxies that ignore query strings can ever
 * serve the previous build's payload or `.bin` ciphertext.
 * @param {string} id post urlSlug (hash) or resource lock id
 * @param {string} build random build id
 */
export function lockedPayloadPath(id, build) {
	return build ? `/locked/${build}/${id}.json` : `/locked/${id}.json`;
}

/** @returns {string} */
export function readBuildId() {
	try {
		const value = JSON.parse(readFileSync(BUILD_ID_FILE, "utf8"));
		return typeof value?.build === "string" ? value.build : "";
	} catch {
		return "";
	}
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
 * Derive the Astro glob-loader entry id for a markdown file under a content
 * root (same rules as `discoverLockedPosts`). Used for resources attached to
 * public posts so their article hash matches the one locked posts use.
 * @param {string} root absolute content root
 * @param {string} file absolute markdown file path
 */
export function lockedEntryId(root, file) {
	let id = relative(root, file).replace(/\\/g, "/");
	id = id.replace(/\.(md|mdx)$/i, "");
	if (id.endsWith("/index")) id = id.slice(0, -"/index".length);
	if (id.endsWith("/_index")) id = id.slice(0, -"/_index".length);
	if (!id) id = "index";
	return id
		.split("/")
		.map((segment) => slugSegment(segment))
		.join("/");
}

/** Read the frontmatter `title` scalar (or "" when absent). @param {string} file */
export function readFrontmatterTitle(file) {
	try {
		const text = readFileSync(file, "utf8");
		const match = /^---\s*\r?\n([\s\S]*?)\r?\n---/m.exec(text);
		if (!match) return "";
		for (const line of match[1].split(/\r?\n/)) {
			const t = /^title:\s*(.*)$/.exec(line);
			if (t) return scalar(t[1]);
		}
	} catch {
		/* unreadable file: title is optional metadata */
	}
	return "";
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
			let title = "";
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
				const ti = /^title:\s*(.*)$/.exec(line);
				if (ti) title = scalar(ti[1]);
				const d = /^draft:\s*(.*)$/.exec(line);
				if (d) draft = scalar(d[1]).toLowerCase() === "true";
			}
			if (draft) continue;

			const id = lockedEntryId(root, file);

			candidates.push({
				section: section.name,
				id,
				urlSlug: hashLockedSlug(id),
				algorithm,
				password,
				passwordMeta,
				translationKey,
				lang,
				title,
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
				title: entry.title,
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
