#!/usr/bin/env node
// scripts/ci/checkout-content-repos.mjs
// Checkout one or more content repositories before Astro builds.
//
// Secret format (JSON string in CONTENT_REPOS):
// [
//   {
//     "repository": "owner/posts",   // required: owner/repo or git URL
//     "id": "my-rope",               // optional: sha256-hashed + truncated for log labels
//     "token": "ghp_...",            // optional: required for private repos
//     "ref": "main"                  // optional: branch/tag
//   }
// ]
//
// ## Content Rope self-description
//
// Every content repo must describe itself with `.rope.json` and/or extra
// fragments in `.rope/*.json` (sorted by filename). Fragments are deep-merged
// in order: objects merge recursively, arrays concatenate, later scalars win.
//
// Schema:
// {
//   "version": 1,
//   "id": "my-rope",
//   "ignore": ["README.md", "drafts/", "*.draft.md", "!drafts/keep.md"],
//   "rules": [
//     {
//       "from": "posts",                    // file / directory / glob (*, **, ?)
//       "to": "src/content/posts",          // destination dir (src/content/ or .build-cache/)
//       "mode": "copy",                     // copy | merge | replace (default: copy)
//       "isolate": false,                   // optional: write to <to>/<ropeDir>/ per repo
//       "as": "renamed.md",                 // optional rename (single-file rules only)
//       "ignore": ["**/*.tmp"]              // optional rule-local ignore
//     }
//   ]
// }
//
// Modes:
//   copy    - add files; an existing path from another rule/repo is a hard error
//   merge   - overlay files; existing paths are overwritten (last one wins)
//   replace - clear the target directory first, then copy
//
// Isolation:
//   With `"isolate": true` a rule writes into `<to>/<ropeDir>/`, so each repo
//   owns a separate subtree under the same target (the first isolated rule
//   for a target clears that target once before writing). `.rope` files are
//   never written into an isolated directory because they are ignored.
//
// Ignore syntax is gitignore-like. Sources combine in order (last match wins):
// config `ignore` → rule `ignore`.
//
// Config files (`.rope.json`, `.rope/*.json`) and `.git/` / symlinks /
// `.gitkeep` / dotfiles are never copied as content.
//
// Log labels: an explicit repo `id` (from the CONTENT_REPOS item or the rope
// config) is sha256-hashed and truncated to 8 hex chars (`[repo/<8 hex>]`).
// Without an id, the label is the repository's 1-based position in the sorted
// repository-name list (`[repo/1]`). Repository names are never hashed.
//
// Checkout happens before `pnpm build`, so pagefind / _hash / all postbuild
// scripts see the final content tree.

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
	cpSync,
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	rmSync,
	statSync,
} from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";

const ROOT = resolve(process.cwd());
const DEFAULT_TARGET = "src/content/posts";
const TEMP_ROOT = resolve(ROOT, ".content-repos");
const ALLOWED_TARGET_ROOTS = ["src/content", ".build-cache"];
const ROPE_CONFIG_FILE = ".rope.json";
const ROPE_CONFIG_DIR = ".rope";
const ALLOWED_RULE_MODES = new Set(["copy", "merge", "replace"]);
const REPO_ID_HASH_LENGTH = 8;

/** Hash a repo id and truncate it to 8 hex chars; empty id -> "". */
function hashRepoId(id) {
	const text = String(id ?? "").trim();
	if (!text) return "";
	return createHash("sha256")
		.update(text)
		.digest("hex")
		.slice(0, REPO_ID_HASH_LENGTH);
}

function mask(value) {
	if (!value) return;
	process.stdout.write(`::add-mask::${value}\n`);
}

function parseRepos() {
	const raw = (process.env.CONTENT_REPOS || "").trim();
	if (!raw) return [];
	let parsed;
	try {
		parsed = JSON.parse(raw);
	} catch {
		// V8 includes a snippet of the raw input in JSON.parse errors; echoing it
		// would leak tokens from the secret before they can be masked.
		throw new Error("CONTENT_REPOS is not valid JSON");
	}
	if (!Array.isArray(parsed))
		throw new Error("CONTENT_REPOS must be a JSON array");
	return parsed.filter((item) => item?.repository).map((item) => {
		// Register secrets before git or error paths can echo them.
		if (item.token) mask(String(item.token));
		return item;
	});
}

function normalizeTarget(target) {
	const normalized = String(target || "")
		.trim()
		.replace(/\\/g, "/")
		.replace(/^\.\//, "")
		.replace(/\/+$/, "");
	const allowed =
		normalized !== "" &&
		!normalized.includes("..") &&
		ALLOWED_TARGET_ROOTS.some(
			(root) => normalized === root || normalized.startsWith(`${root}/`),
		);
	if (!allowed) {
		throw new Error(
			`Refusing to write outside ${ALLOWED_TARGET_ROOTS.map((root) => `${root}/`).join(" or ")}: ${target}`,
		);
	}
	return normalized;
}

/**
 * Resolve a rule target to an absolute directory.
 * Isolated rules write into `<to>/<ropeDir>/` so every repo keeps its own
 * subtree under the target directory.
 */
function resolveRuleTarget(rule, ropeDir) {
	const base = resolve(ROOT, rule.to);
	if (!rule.isolate) return base;
	const full = join(base, ropeDir);
	if (full !== base && !full.startsWith(base + sep)) {
		throw new Error(`Refusing isolated target outside ${rule.to}: ${ropeDir}`);
	}
	return full;
}

/** Build a URL with no credentials. Auth is supplied via GIT_CONFIG_* env below. */
function cloneUrl(repository) {
	const repo = String(repository).trim();
	// Local paths are handy for offline testing and monorepo layouts.
	if (/^(?:\/|\.{1,2}\/|file:)/.test(repo)) return repo;
	if (/^git@/i.test(repo)) return repo;
	if (!/^https?:\/\//i.test(repo)) return `https://github.com/${repo}.git`;
	const url = new URL(repo);
	// Strip any userinfo embedded in the configured URL so it cannot land in
	// argv, .git/config, or error messages.
	url.username = "";
	url.password = "";
	return url.toString();
}

/** Pass the token as a one-shot http header: not in argv, URL, or .git/config. */
function gitEnv(token, url) {
	const env = { ...process.env, GIT_TERMINAL_PROMPT: "0" };
	if (!token || !/^https?:\/\//i.test(url)) return env;
	const parsed = new URL(url);
	const basic = Buffer.from(`x-access-token:${token}`).toString("base64");
	// ::add-mask:: only hides the literal value it receives, so register the
	// exact base64 form that is handed to git as well.
	mask(basic);
	// Preserve any GIT_CONFIG_* entries the runner already set.
	const index = Math.max(0, Number(env.GIT_CONFIG_COUNT) || 0);
	env.GIT_CONFIG_COUNT = String(index + 1);
	env[`GIT_CONFIG_KEY_${index}`] =
		`http.${parsed.protocol}//${parsed.host}/.extraheader`;
	env[`GIT_CONFIG_VALUE_${index}`] = `AUTHORIZATION: basic ${basic}`;
	return env;
}

/* -------------------------------------------------------------------------- *
 * Ignore rules
 * -------------------------------------------------------------------------- */

/** Translate a gitignore-ish glob into a RegExp. `*` stays inside a segment, `**` crosses segments. */
function globToRegExp(glob) {
	let out = "";
	for (let i = 0; i < glob.length; i++) {
		const char = glob[i];
		if (char === "*") {
			if (glob[i + 1] === "*") {
				if (glob[i + 2] === "/") {
					// "**/" -> zero or more leading segments
					out += "(?:[^/]+/)*";
					i += 2;
				} else {
					// "**" -> anything, including slashes
					out += ".*";
					i += 1;
				}
			} else {
				out += "[^/]*";
			}
		} else if (char === "?") {
			out += "[^/]";
		} else {
			out += char.replace(/[.+^${}()|[\]\\]/g, "\\$&");
		}
	}
	return new RegExp(`^${out}$`);
}

/**
 * Parse ignore lines (gitignore-like): blank lines, `#` comments, `!` negation,
 * trailing `/` directory-only, leading `/` or any inner `/` anchors to root.
 */
function parseIgnore(text) {
	const rules = [];
	for (const line of String(text || "").split(/\r?\n/)) {
		let pattern = line.trim();
		if (!pattern || pattern.startsWith("#")) continue;

		let negate = false;
		if (pattern.startsWith("!")) {
			negate = true;
			pattern = pattern.slice(1).trim();
		}

		let dirOnly = false;
		if (pattern.endsWith("/")) {
			dirOnly = true;
			pattern = pattern.replace(/\/+$/, "");
		}
		const anchored = pattern.includes("/");
		if (pattern.startsWith("/")) pattern = pattern.slice(1);
		if (!pattern) continue;

		rules.push({
			negate,
			dirOnly,
			anchored,
			regex: globToRegExp(pattern),
		});
	}
	return rules;
}

function ruleMatches(rule, repoRel, isDir) {
	if (rule.dirOnly && !isDir) return false;
	const subject = repoRel;
	if (rule.anchored) return rule.regex.test(subject);
	return rule.regex.test(subject.slice(subject.lastIndexOf("/") + 1));
}

/** @returns {"ignored" | "included" | null} last matching rule wins */
function matchPath(repoRel, isDir, rules) {
	let state = null;
	for (const rule of rules) {
		if (ruleMatches(rule, repoRel, isDir))
			state = rule.negate ? "included" : "ignored";
	}
	return state;
}

/** A rule matching a parent directory also ignores everything below it. */
function parentIgnored(repoRel, rules) {
	const parts = repoRel.split("/");
	for (let i = 1; i < parts.length; i++) {
		if (matchPath(parts.slice(0, i).join("/"), true, rules) === "ignored")
			return true;
	}
	return false;
}

function isIgnored(repoRel, isDir, rules) {
	const own = matchPath(repoRel, isDir, rules);
	return own === null ? parentIgnored(repoRel, rules) : own === "ignored";
}

/* -------------------------------------------------------------------------- *
 * Rope self-description config
 * -------------------------------------------------------------------------- */

const isPlainObject = (v) =>
	v !== null && typeof v === "object" && !Array.isArray(v);

/** Objects merge recursively, arrays concatenate, later scalars win. */
function deepMerge(base, extra) {
	if (Array.isArray(base) && Array.isArray(extra)) return [...base, ...extra];
	if (isPlainObject(base) && isPlainObject(extra)) {
		const out = { ...base };
		for (const key of Object.keys(extra)) {
			out[key] = key in base ? deepMerge(base[key], extra[key]) : extra[key];
		}
		return out;
	}
	return extra === undefined ? base : extra;
}

function readJsonFile(file, label) {
	const text = readFileSync(file, "utf8");
	try {
		return JSON.parse(text);
	} catch (error) {
		throw new Error(`${label}: invalid JSON: ${error.message}`);
	}
}

function normalizeFrom(value) {
	return String(value)
		.trim()
		.replace(/\\/g, "/")
		.replace(/^\.\//, "")
		.replace(/\/+$/, "");
}

function validateRule(rule, index, label) {
	const at = `${label} rules[${index}]`;
	if (!isPlainObject(rule)) throw new Error(`${at} must be an object`);
	if (typeof rule.from !== "string" || !rule.from.trim())
		throw new Error(`${at}.from is required`);
	if (typeof rule.to !== "string" || !rule.to.trim())
		throw new Error(`${at}.to is required`);
	normalizeTarget(rule.to);
	const mode = String(rule.mode || "copy").toLowerCase();
	if (!ALLOWED_RULE_MODES.has(mode))
		throw new Error(
			`${at}.mode must be copy, merge or replace (got ${rule.mode})`,
		);
	const from = normalizeFrom(rule.from);
	if (!from || from.startsWith("/") || from.split("/").includes(".."))
		throw new Error(
			`${at}.from must stay inside the content repo: ${rule.from}`,
		);
	if (rule.as !== undefined) {
		const as = normalizeFrom(rule.as);
		if (!as || as.startsWith("/") || as.split("/").includes(".."))
			throw new Error(`${at}.as must be a safe relative path: ${rule.as}`);
	}
	if (rule.ignore !== undefined && !Array.isArray(rule.ignore))
		throw new Error(`${at}.ignore must be an array of patterns`);
	if (rule.isolate !== undefined && typeof rule.isolate !== "boolean")
		throw new Error(`${at}.isolate must be a boolean`);
	return {
		...rule,
		from,
		to: normalizeTarget(rule.to),
		mode,
		isolate: rule.isolate === true,
		as: rule.as === undefined ? undefined : normalizeFrom(rule.as),
		ignore: (rule.ignore || []).map(String),
	};
}

/**
 * Load `.rope.json` + `.rope/*.json` (sorted) and deep-merge them.
 * Every content repo must provide one of these config files.
 */
function loadRopeConfig(temp, repository) {
	const files = [];
	const rootFile = join(temp, ROPE_CONFIG_FILE);
	if (existsSync(rootFile)) files.push(rootFile);
	const dir = join(temp, ROPE_CONFIG_DIR);
	if (existsSync(dir) && statSync(dir).isDirectory()) {
		const fragments = readdirSync(dir)
			.filter((name) => name.endsWith(".json"))
			.sort();
		for (const name of fragments) files.push(join(dir, name));
	}
	if (!files.length) {
		throw new Error(
			`Missing Content Rope config in ${repository}: add .rope.json or .rope/*.json`,
		);
	}

	let merged = {};
	for (const file of files) {
		const label = relative(temp, file);
		const part = readJsonFile(file, label);
		if (!isPlainObject(part))
			throw new Error(`${label}: top-level config must be a JSON object`);
		merged = deepMerge(merged, part);
	}
	if (merged.version !== undefined && merged.version !== 1)
		throw new Error(`Unsupported rope config version: ${merged.version}`);
	if (merged.ignore !== undefined && !Array.isArray(merged.ignore))
		throw new Error("rope config `ignore` must be an array of patterns");
	if (merged.rules !== undefined && !Array.isArray(merged.rules))
		throw new Error("rope config `rules` must be an array");

	const rules = (merged.rules || []).map((rule, index) =>
		validateRule(rule, index, "rope config"),
	);
	return {
		files: files.map((f) => relative(temp, f)),
		id: merged.id === undefined ? undefined : String(merged.id),
		ignore: (merged.ignore || []).map(String),
		rules,
	};
}

/* -------------------------------------------------------------------------- *
 * File listing / rule resolution / copying
 * -------------------------------------------------------------------------- */

/**
 * Walk a content repo root and return repo-relative file paths to copy,
 * applying the ignore rules.
 */
function listRepoFiles(repoDir, rules, stats) {
	const hasNegations = rules.some((rule) => rule.negate);
	const out = [];
	const walk = (dir) => {
		for (const dirent of readdirSync(dir, { withFileTypes: true })) {
			const name = dirent.name;
			if (name === ".git") continue;
			// Config, never content — even when a `!` rule would match it.
			if (
				name === ROPE_CONFIG_FILE ||
				(name === ROPE_CONFIG_DIR && dirent.isDirectory())
			) {
				stats.ignored++;
				continue;
			}

			const full = join(dir, name);
			if (dirent.isSymbolicLink()) {
				console.warn(`[content-repos] skipping symlink: ${full}`);
				stats.ignored++;
				continue;
			}

			const repoRel = relative(repoDir, full).replace(/\\/g, "/");
			const isDir = dirent.isDirectory();
			const own = matchPath(repoRel, isDir, rules);
			const ignored = isIgnored(repoRel, isDir, rules);

			if (ignored) {
				// Keep walking ignored directories when `!pattern` rules exist, so a
				// negation deeper in the tree can still re-include a file.
				if (!(isDir && hasNegations)) {
					stats.ignored++;
					continue;
				}
			} else if (name.startsWith(".") && own !== "included") {
				// Dotfiles are metadata by default; an explicit `!pattern` re-includes them.
				stats.ignored++;
				continue;
			}

			if (isDir) walk(full);
			else if (name !== ".gitkeep") out.push(repoRel);
			else stats.ignored++;
		}
	};
	walk(repoDir);
	return out;
}

/** List every file currently under a target directory (no ignore filtering). */
function listTargetFiles(dir) {
	const out = [];
	if (!existsSync(dir)) return out;
	const walk = (current) => {
		for (const dirent of readdirSync(current, { withFileTypes: true })) {
			const full = join(current, dirent.name);
			if (dirent.isDirectory()) walk(full);
			else if (dirent.isFile())
				out.push(relative(dir, full).replace(/\\/g, "/"));
		}
	};
	walk(dir);
	return out;
}

const hasGlob = (value) => /[*?]/.test(value);

/** Longest directory prefix before the first glob segment. */
function globBase(pattern) {
	const parts = pattern.split("/");
	const index = parts.findIndex((part) => hasGlob(part));
	if (index <= 0) return "";
	return parts.slice(0, index).join("/");
}

/**
 * Resolve one rule against the repo's file list.
 * @returns {{ repoRel: string, destRel: string }[]}
 */
function resolveRuleMatches(repoFiles, rule, repoDir) {
	const matches = [];
	if (hasGlob(rule.from)) {
		const regex = globToRegExp(rule.from);
		const base = globBase(rule.from);
		for (const repoRel of repoFiles) {
			if (!regex.test(repoRel)) continue;
			const destRel = base ? repoRel.slice(base.length + 1) : repoRel;
			if (!destRel) continue;
			matches.push({ repoRel, destRel });
		}
	} else if (rule.from === "." || rule.from === "") {
		for (const repoRel of repoFiles)
			matches.push({ repoRel, destRel: repoRel });
	} else {
		const exact = rule.from;
		const full = resolve(repoDir, exact);
		const root = resolve(repoDir);
		if (full !== root && !full.startsWith(root + sep))
			throw new Error(`Rule from escapes repository: ${exact}`);
		if (!existsSync(full))
			throw new Error(`Rule source not found in repo: ${exact}`);
		const info = statSync(full);
		if (info.isDirectory()) {
			const prefix = `${exact}/`;
			for (const repoRel of repoFiles) {
				if (!repoRel.startsWith(prefix)) continue;
				matches.push({
					repoRel,
					destRel: repoRel.slice(prefix.length),
				});
			}
		} else if (info.isFile()) {
			if (repoFiles.includes(exact)) {
				const basename = exact.slice(exact.lastIndexOf("/") + 1);
				matches.push({
					repoRel: exact,
					destRel: rule.as || basename,
				});
			}
		}
	}
	if (rule.as && matches.length > 1)
		throw new Error(
			`Rule "as" can only be used when from matches a single file (matched ${matches.length})`,
		);
	return matches;
}

function copyFile(sourceRoot, targetRoot, repoRel, destRel) {
	const from = join(sourceRoot, repoRel);
	const to = join(targetRoot, destRel);
	mkdirSync(dirname(to), { recursive: true });
	cpSync(from, to);
}

/* -------------------------------------------------------------------------- *
 * Main
 * -------------------------------------------------------------------------- */

const repos = parseRepos();
if (!repos.length) {
	console.log("[content-repos] no repositories configured; skipping");
} else {
	// Log labels: explicit repo id (hashed + truncated) when set, otherwise the
	// 1-based position in the sorted repository-name list.
	const sortedNames = Array.from(
		new Set(repos.map((item) => String(item.repository))),
	).sort();
	const repoIdOf = new Map();
	for (const item of repos) {
		const id = hashRepoId(item.id);
		if (id && !repoIdOf.has(String(item.repository)))
			repoIdOf.set(String(item.repository), id);
	}
	const repoLabel = (repository, overrideId) => {
		const id = hashRepoId(overrideId) || repoIdOf.get(String(repository));
		if (id) return `[repo/${id}]`;
		const index = sortedNames.indexOf(String(repository));
		return `[repo/${index >= 0 ? index + 1 : "?"}]`;
	};

	rmSync(TEMP_ROOT, { recursive: true, force: true });
	mkdirSync(TEMP_ROOT, { recursive: true });

	// Clear local src/content/posts before the first write into it so tracked
	// legacy posts cannot collide. CLEAR_LOCAL_POSTS=0 keeps them for hybrid tests.
	const shouldClearLocalPosts = !["0", "false", "no", "off"].includes(
		(process.env.CLEAR_LOCAL_POSTS || "").trim().toLowerCase(),
	);
	const postsTargetAbs = resolve(ROOT, DEFAULT_TARGET);
	let localPostsCleared = false;

	/** target absolute path -> relative paths already written there */
	const written = new Map();
	/** absolute base targets already cleared for isolated rules this run */
	const clearedIsolatedTargets = new Set();

	for (const [index, item] of repos.entries()) {
		const repository = String(item.repository);
		const token = String(item.token || "");
		const ref = String(item.ref || "").trim();

		const temp = join(TEMP_ROOT, String(index));
		const url = cloneUrl(repository);
		const args = ["clone", "--depth", "1"];
		if (ref) args.push("--branch", ref);
		args.push(url, temp);
		execFileSync("git", args, {
			cwd: ROOT,
			stdio: "inherit",
			env: gitEnv(token, url),
		});

		const rope = loadRopeConfig(temp, url);
		const label = rope.id
			? repoLabel(repository, rope.id)
			: repoLabel(repository);
		// Directory name for isolated rules: same hashed id used in log labels,
		// falling back to the 1-based sorted repo index (`repo-<n>`).
		const ropeDir =
			hashRepoId(rope.id) ||
			repoIdOf.get(String(repository)) ||
			`repo-${sortedNames.indexOf(String(repository)) + 1}`;
		console.log(
			`[content-repos] ${label} rope config: ${rope.files.join(", ")}` +
				`${rope.id ? ` (id=${hashRepoId(rope.id)})` : ""}, ${rope.rules.length} rule(s)`,
		);

		const configRules = parseIgnore(rope.ignore.join("\n"));
		const stats = { ignored: 0 };
		const repoFiles = listRepoFiles(temp, configRules, stats);
		if (stats.ignored)
			console.log(
				`[content-repos] ${label} skipped ${stats.ignored} path(s) by ignore rules`,
			);

		if (!rope.rules.length) {
			console.log(
				`[content-repos] ${label} rope config has no rules; nothing to copy`,
			);
			continue;
		}

		rope.rules.forEach((rule, ruleIndex) => {
			const baseAbs = resolve(ROOT, rule.to);
			const targetAbs = resolveRuleTarget(rule, ropeDir);
			const targetLabel = rule.isolate ? `${rule.to}/${ropeDir}` : rule.to;

			if (rule.isolate && !clearedIsolatedTargets.has(baseAbs)) {
				// Isolated targets are regenerated on every checkout so removed
				// repos do not leave stale files behind.
				rmSync(baseAbs, { recursive: true, force: true });
				clearedIsolatedTargets.add(baseAbs);
				for (const key of [...written.keys()]) {
					if (key === baseAbs || key.startsWith(baseAbs + sep)) {
						written.delete(key);
					}
				}
			}

			if (
				targetAbs === postsTargetAbs &&
				shouldClearLocalPosts &&
				!localPostsCleared
			) {
				rmSync(targetAbs, { recursive: true, force: true });
				written.delete(targetAbs);
				localPostsCleared = true;
				console.log(`[content-repos] cleared local ${DEFAULT_TARGET}`);
			}

			const ruleIgnore = parseIgnore(rule.ignore.join("\n"));
			const ruleRules = [...configRules, ...ruleIgnore];
			const matches = resolveRuleMatches(repoFiles, rule, temp).filter(
				(m) => !isIgnored(m.repoRel, false, ruleRules),
			);

			if (rule.mode === "replace") {
				rmSync(targetAbs, { recursive: true, force: true });
				written.set(targetAbs, new Set());
			} else if (!written.has(targetAbs)) {
				written.set(targetAbs, new Set(listTargetFiles(targetAbs)));
			}
			const owned = written.get(targetAbs);

			for (const { repoRel, destRel } of matches) {
				const safeDest = normalizeFrom(destRel);
				if (
					!safeDest ||
					safeDest.startsWith("/") ||
					safeDest.split("/").includes("..")
				)
					throw new Error(`Refusing unsafe destination path: ${destRel}`);
				if (rule.mode === "copy" && owned.has(safeDest)) {
					throw new Error(
						`Duplicate content path "${safeDest}" in ${rule.to} (from ${url}); refusing to overwrite`,
					);
				}
				owned.add(safeDest);
				copyFile(temp, targetAbs, repoRel, safeDest);
			}

			console.log(
				`[content-repos] ${label} rule ${ruleIndex + 1}: ${rule.from} -> ${targetLabel} (${rule.mode}) ${matches.length} file(s)`,
			);
		});
	}

	rmSync(TEMP_ROOT, { recursive: true, force: true });
	console.log(`[content-repos] checked out ${repos.length} repo(s)`);
}
