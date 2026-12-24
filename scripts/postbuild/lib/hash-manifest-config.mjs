// scripts/postbuild/lib/hash-manifest-config.mjs
// Config loader + glob engine for scripts/postbuild/generate-manifest.mjs.
// Imports the JS/TS config module directly (no custom parser) and compiles its
// ordered glob / dynamic-source rules into matchers.

import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { lockedManifestPaths } from "../../lib/locked-manifest.mjs";
import { readResourceManifest } from "../../lib/resource-manifest.mjs";

export const DEFAULT_HASH_MANIFEST_CONFIG = fileURLToPath(
	new URL("../config/hash-manifest.config.mjs", import.meta.url),
);

const DYNAMIC_SOURCES = new Set(["@locked-manifest", "@resource-manifest"]);

function escapeRegex(value) {
	return value.replace(/[.+^${}()|[\]\\]/g, "\\$&");
}

function findBraceEnd(str, start) {
	let depth = 0;
	for (let i = start; i < str.length; i++) {
		if (str[i] === "\\") {
			i++;
			continue;
		}
		if (str[i] === "{") depth++;
		else if (str[i] === "}" && --depth === 0) return i;
	}
	return -1;
}

function splitAlternatives(str) {
	const parts = [];
	let depth = 0;
	let start = 0;
	for (let i = 0; i < str.length; i++) {
		if (str[i] === "\\") {
			i++;
			continue;
		}
		if (str[i] === "{") depth++;
		else if (str[i] === "}") depth--;
		else if (str[i] === "," && depth === 0) {
			parts.push(str.slice(start, i));
			start = i + 1;
		}
	}
	parts.push(str.slice(start));
	return parts;
}

/** Glob body -> regex source: * stays in a segment, ** crosses segments, ? = 1 char, {a,b} = alternatives. */
function globBodyToRegExp(body) {
	let out = "";
	for (let i = 0; i < body.length; i++) {
		const ch = body[i];
		if (ch === "*") {
			if (body[i + 1] === "*") {
				if (body[i + 2] === "/") {
					out += "(?:[^/]+/)*";
					i += 2;
				} else {
					out += ".*";
					i += 1;
				}
			} else out += "[^/]*";
		} else if (ch === "?") out += "[^/]";
		else if (ch === "{") {
			const end = findBraceEnd(body, i);
			if (end < 0) out += "\\{";
			else {
				const alts = splitAlternatives(body.slice(i + 1, end));
				out += `(?:${alts.map(globBodyToRegExp).join("|")})`;
				i = end;
			}
		} else out += escapeRegex(ch);
	}
	return out;
}

export function globToRegExp(glob) {
	return new RegExp(`^${globBodyToRegExp(glob)}$`);
}

function normalizePattern(raw, label) {
	if (typeof raw !== "string") {
		throw new Error(`[hash-manifest] ${label}: pattern must be a string`);
	}
	let pattern = raw.trim();
	let negate = false;
	if (pattern.startsWith("!")) {
		negate = true;
		pattern = pattern.slice(1).trim();
	}
	if (!pattern) {
		throw new Error(`[hash-manifest] ${label}: empty pattern`);
	}
	if (DYNAMIC_SOURCES.has(pattern)) {
		return {
			negate,
			test: (path, dynamicSets) => dynamicSets[pattern]?.has(path) ?? false,
		};
	}
	if (!pattern.startsWith("/")) pattern = `/${pattern}`;
	pattern = pattern.replace(/\/{2,}/g, "/");
	if (pattern.endsWith("/")) pattern = `${pattern}**`;

	let regex;
	if (pattern === "/") regex = /^\/.*$/;
	else if (pattern.endsWith("/**")) {
		// "/locked/**" also covers "/locked" itself (directory pruning semantics)
		regex = new RegExp(`^${escapeRegex(pattern.slice(0, -3))}(?:/.*)?$`);
	} else if (!/[*?{[]/.test(pattern)) {
		// Bare path: exact file or directory prefix
		regex = new RegExp(`^${escapeRegex(pattern)}(?:/.*)?$`);
	} else {
		regex = globToRegExp(pattern);
	}
	return { negate, test: (path) => regex.test(path) };
}

/** Ordered pattern list: last match wins, so "!pattern" can undo earlier matches. */
function compilePatternList(list, dynamicSets, label) {
	const compiled = list.map((pattern, i) =>
		normalizePattern(pattern, `${label}[${i}]`),
	);
	return (path) => {
		let matched = false;
		for (const item of compiled) {
			if (item.test(path, dynamicSets)) matched = !item.negate;
		}
		return matched;
	};
}

function asArray(value, label) {
	if (value == null) return [];
	if (!Array.isArray(value)) {
		throw new Error(`[hash-manifest] ${label} must be an array`);
	}
	return value;
}

function normalizePragmas(value, label) {
	if (value == null) return [];
	if (typeof value === "string") {
		return value
			.split(",")
			.map((s) => s.trim())
			.filter(Boolean);
	}
	if (!Array.isArray(value)) {
		throw new Error(`[hash-manifest] ${label} must be a string or string[]`);
	}
	return value
		.map((s) => {
			if (typeof s !== "string") {
				throw new Error(`[hash-manifest] ${label} entries must be strings`);
			}
			return s.trim();
		})
		.filter(Boolean);
}

/** Deduplicate pragma tokens by key (text before "="), keeping the last value. */
export function mergePragmas(parts) {
	const map = new Map();
	for (const raw of parts) {
		const token = String(raw ?? "").trim();
		if (!token) continue;
		const eq = token.indexOf("=");
		const key = (eq < 0 ? token : token.slice(0, eq)).toLowerCase();
		map.delete(key);
		map.set(key, token);
	}
	return [...map.values()];
}

function buildDynamicSets() {
	return {
		"@locked-manifest": lockedManifestPaths(),
		"@resource-manifest": new Set(
			readResourceManifest().resources.map(
				(entry) => `/${String(entry.path).replace(/^\/+/, "")}`,
			),
		),
	};
}

export function normalizeHashManifestConfig(raw) {
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
		throw new Error("[hash-manifest] config root must be an object");
	}
	const outRaw = raw.output ?? {};
	const manifestDir = String(outRaw.manifestDir ?? "hash").replace(
		/^\/+|\/+$/g,
		"",
	);
	const output = {
		manifestDir,
		indexFile: String(outRaw.indexFile ?? "_index"),
		childPrefix: String(outRaw.childPrefix ?? "_"),
		maxEntriesPerManifest: Number(outRaw.maxEntriesPerManifest ?? 500),
		externManifest: String(
			outRaw.externManifest ?? `${manifestDir}/extern`,
		).replace(/^\/+/, ""),
	};
	if (!manifestDir || !output.indexFile || !output.childPrefix) {
		throw new Error(
			"[hash-manifest] output.manifestDir/indexFile/childPrefix must be non-empty",
		);
	}
	if (
		!Number.isInteger(output.maxEntriesPerManifest) ||
		output.maxEntriesPerManifest <= 0
	) {
		throw new Error(
			"[hash-manifest] output.maxEntriesPerManifest must be a positive integer",
		);
	}

	const filter = {
		excludeDotFiles: raw.filter?.excludeDotFiles ?? true,
		alwaysExclude: asArray(raw.filter?.alwaysExclude, "filter.alwaysExclude"),
		exclude: asArray(raw.filter?.exclude, "filter.exclude"),
		include: asArray(raw.filter?.include, "filter.include"),
	};
	const rules = asArray(raw.rules, "rules").map((rule, i) => {
		if (!rule || typeof rule !== "object" || Array.isArray(rule)) {
			throw new Error(`[hash-manifest] rules[${i}] must be an object`);
		}
		return {
			match: asArray(rule.match, `rules[${i}].match`),
			pragmas: normalizePragmas(rule.pragmas, `rules[${i}].pragmas`),
		};
	});
	const inject = asArray(raw.inject, "inject").map((item, i) => {
		if (
			!item ||
			typeof item !== "object" ||
			typeof item.path !== "string" ||
			!item.path.trim()
		) {
			throw new Error(
				`[hash-manifest] inject[${i}].path must be a non-empty string`,
			);
		}
		const path = item.path.trim();
		return {
			path: path.startsWith("/") ? path : `/${path}`,
			hash: String(item.hash ?? "0"),
			pragmas: normalizePragmas(item.pragmas, `inject[${i}].pragmas`),
		};
	});

	const dynamicSets = buildDynamicSets();
	const isStructuralExcluded = compilePatternList(
		filter.alwaysExclude,
		dynamicSets,
		"filter.alwaysExclude",
	);
	const isExcludedByRule = compilePatternList(
		filter.exclude,
		dynamicSets,
		"filter.exclude",
	);
	const isIncludedByRule = compilePatternList(
		filter.include,
		dynamicSets,
		"filter.include",
	);
	const ruleMatchers = rules.map((rule, i) => ({
		applies: compilePatternList(rule.match, dynamicSets, `rules[${i}].match`),
		pragmas: rule.pragmas,
	}));

	const isExcluded = (path) =>
		isStructuralExcluded(path) || isExcludedByRule(path);
	const isIncluded = (path) =>
		!isExcluded(path) &&
		(filter.include.length === 0 || isIncludedByRule(path));
	const pragmasFor = (path) => {
		const parts = [];
		for (const rule of ruleMatchers) {
			if (rule.applies(path)) parts.push(...rule.pragmas);
		}
		return mergePragmas(parts);
	};

	return {
		output,
		filter,
		rules,
		inject,
		isStructuralExcluded,
		isExcluded,
		isIncluded,
		pragmasFor,
	};
}

export async function loadHashManifestConfig(
	configPath = DEFAULT_HASH_MANIFEST_CONFIG,
) {
	const mod = await import(pathToFileURL(resolve(configPath)).href);
	const raw = mod.default ?? mod;
	return normalizeHashManifestConfig(raw);
}
