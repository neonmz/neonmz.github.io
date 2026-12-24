// src/plugins/taxonomy-sources.mjs
//
// Load content-repo taxonomy overrides collected under
// .build-cache/taxonomy/{rope}/{lang}.json and expose them to the app as a
// Vite virtual module (`virtual:taxonomy-sources`).
//
// Layout:
//   .build-cache/taxonomy/
//     <rope>/            # hashed rope id (or repo-<n>), one directory per repo
//       zh_CN.json       # { "tag": { "key": "译文" }, "category": { ... } }
//       en.json
//
// Files are merged in sorted order (rope directory, then file name); later
// non-empty values win over earlier ones and over the built-in tables in
// src/i18n/taxonomy/*.ts. Empty / whitespace-only values mean "untranslated"
// and never overwrite an existing translation.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

export const TAXONOMY_CACHE_REL = ".build-cache/taxonomy";
const VIRTUAL_ID = "virtual:taxonomy-sources";
const RESOLVED_ID = `\0${VIRTUAL_ID}`;
const KINDS = ["tag", "category"];

const isPlainObject = (value) =>
	value !== null && typeof value === "object" && !Array.isArray(value);

/** Mirrors canonicalLang() in src/i18n/lang-core.ts. */
function canonicalLang(value) {
	return String(value ?? "")
		.trim()
		.toLowerCase()
		.replace(/[_\s]+/g, "-");
}

function normalizeKey(value) {
	return String(value ?? "")
		.trim()
		.toLowerCase();
}

function normalizeValue(value) {
	return typeof value === "string" ? value.trim() : "";
}

function readTaxonomyFile(file, label) {
	let parsed;
	try {
		parsed = JSON.parse(readFileSync(file, "utf8"));
	} catch (error) {
		throw new Error(`[taxonomy] ${label}: invalid JSON: ${error.message}`);
	}
	if (!isPlainObject(parsed)) {
		throw new Error(`[taxonomy] ${label}: top-level value must be an object`);
	}
	for (const key of Object.keys(parsed)) {
		if (!KINDS.includes(key)) {
			throw new Error(
				`[taxonomy] ${label}: unknown section "${key}" (expected tag / category)`,
			);
		}
	}
	const table = { tag: {}, category: {} };
	for (const kind of KINDS) {
		const entries = parsed[kind];
		if (entries === undefined) continue;
		if (!isPlainObject(entries)) {
			throw new Error(`[taxonomy] ${label}: "${kind}" must be an object`);
		}
		for (const [rawKey, rawValue] of Object.entries(entries)) {
			if (typeof rawValue !== "string") {
				throw new Error(
					`[taxonomy] ${label}: ${kind}.${rawKey} must be a string`,
				);
			}
			const entryKey = normalizeKey(rawKey);
			const entryValue = normalizeValue(rawValue);
			if (!entryKey || !entryValue) continue;
			table[kind][entryKey] = entryValue;
		}
	}
	return table;
}

export function readTaxonomySources(root = process.cwd()) {
	const dir = resolve(root, TAXONOMY_CACHE_REL);
	const sources = {};
	if (!existsSync(dir)) return sources;

	const ropes = readdirSync(dir, { withFileTypes: true })
		.filter((entry) => entry.isDirectory())
		.map((entry) => entry.name)
		.sort();

	for (const rope of ropes) {
		const ropeDir = join(dir, rope);
		const files = readdirSync(ropeDir, { withFileTypes: true })
			.filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
			.map((entry) => entry.name)
			.sort();
		for (const file of files) {
			const lang = file.slice(0, -".json".length);
			const canon = canonicalLang(lang);
			if (!canon) continue;
			const label = `${TAXONOMY_CACHE_REL}/${rope}/${file}`;
			const table = readTaxonomyFile(join(ropeDir, file), label);
			if (!sources[canon]) sources[canon] = { tag: {}, category: {} };
			const target = sources[canon];
			for (const kind of KINDS) {
				Object.assign(target[kind], table[kind]);
			}
		}
	}
	return sources;
}

export function taxonomySourcesPlugin(root = process.cwd()) {
	const cacheDir = resolve(root, TAXONOMY_CACHE_REL);
	return {
		name: "taxonomy-sources",
		resolveId(id) {
			if (id === VIRTUAL_ID) return RESOLVED_ID;
			return null;
		},
		load(id) {
			if (id !== RESOLVED_ID) return null;
			return `export default ${JSON.stringify(readTaxonomySources(root))};`;
		},
		configureServer(server) {
			if (!existsSync(cacheDir)) return;
			const refresh = (file) => {
				if (!file.startsWith(cacheDir)) return;
				const mod = server.moduleGraph.getModuleById(RESOLVED_ID);
				if (mod) server.moduleGraph.invalidateModule(mod);
				server.ws.send({ type: "full-reload" });
			};
			server.watcher.add(cacheDir);
			server.watcher.on("add", refresh);
			server.watcher.on("change", refresh);
			server.watcher.on("unlink", refresh);
		},
	};
}
