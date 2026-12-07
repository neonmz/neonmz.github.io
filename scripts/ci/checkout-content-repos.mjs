// scripts/ci/checkout-content-repos.mjs
// Checkout one or more content repositories before Astro builds.
//
// Secret format (JSON string in CONTENT_REPOS):
// [
//   {
//     "repository": "owner/private-posts",   // required: owner/repo or git URL
//     "token": "ghp_...",                    // optional: required for private repos
//     "target": "src/content/posts",         // optional, default: src/content/posts
//     "source": "content/posts",             // optional: subdir inside the repo
//     "ref": "main",                         // optional: branch/tag
//     "mode": "merge"                        // "merge" (default) | "replace"
//   }
// ]
//
// Public and private repos can write into the same target. Duplicate relative
// paths are a hard error — no silent overwrite.
// Legacy fallback: LOCKED_POSTS_REPO + LOCKED_POSTS_TOKEN -> one repo merged
// into src/content/posts.
//
// Files copied from a content repo are filtered by `.content-reposignore`
// (gitignore-like syntax, resolved from the repo root). Anchoring follows
// .gitignore: patterns are relative to the directory holding the ignore file,
// so `/README.md` in this repo's file means "<content repo>/README.md" — it does
// NOT reach into a `source` subdir. Override the file location with
// CONTENT_REPOS_IGNORE.
//
// A content repo can also ship its own `.content-reposignore` (next to the
// copied content, or at the repo root). Those rules are appended after the
// global ones, so they win on conflicts and can `!`-re-include anything the
// defaults excluded — for that repo only. A file inside `content/` speaks in
// paths relative to `content/`. The file itself is never copied.
//
// Built-in defaults, always applied and not overridable:
//   - `.git/` and symlinks are never copied
//   - `.gitkeep` placeholders are skipped
//   - dotfiles/dotdirs are skipped unless a `!pattern` rule re-includes them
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
} from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";

const ROOT = resolve(process.cwd());
const CONTENT_ROOT = resolve(ROOT, "src/content");
const DEFAULT_TARGET = "src/content/posts";
const TEMP_ROOT = resolve(ROOT, ".content-repos");
const IGNORE_FILE = resolve(
	ROOT,
	(process.env.CONTENT_REPOS_IGNORE || "").trim() || ".content-reposignore",
);

function mask(value) {
	if (!value) return;
	process.stdout.write(`::add-mask::${value}\n`);
}

function parseRepos() {
	const raw = (process.env.CONTENT_REPOS || "").trim();
	if (raw) {
		let parsed;
		try {
			parsed = JSON.parse(raw);
		} catch (error) {
			throw new Error(`CONTENT_REPOS is not valid JSON: ${error.message}`);
		}
		if (!Array.isArray(parsed))
			throw new Error("CONTENT_REPOS must be a JSON array");
		return parsed
			.filter((item) => item?.repository)
			.map((item) => ({ ...item, target: item.target || DEFAULT_TARGET }));
	}

	const legacyRepo = (process.env.LOCKED_POSTS_REPO || "").trim();
	if (!legacyRepo) return [];
	return [
		{
			repository: legacyRepo,
			token: process.env.LOCKED_POSTS_TOKEN || "",
			target: DEFAULT_TARGET,
			mode: "merge",
		},
	];
}

function validateTarget(target) {
	if (typeof target !== "string" || !target.trim()) {
		throw new Error("Each content repo needs a target directory");
	}
	const full = resolve(ROOT, target);
	if (full !== CONTENT_ROOT && !full.startsWith(CONTENT_ROOT + sep)) {
		throw new Error(`Refusing to write outside src/content/: ${target}`);
	}
	return full;
}

function cloneUrl(repository, token) {
	const repo = repository.trim();
	mask(token);
	// Local paths are handy for offline testing and monorepo layouts.
	if (/^(?:\/|\.{1,2}\/|file:)/.test(repo)) return repo;
	if (/^git@/i.test(repo)) return repo;
	if (!/^https?:\/\//i.test(repo)) {
		return token
			? `https://x-access-token:${encodeURIComponent(token)}@github.com/${repo}.git`
			: `https://github.com/${repo}.git`;
	}
	if (!token) return repo;
	const url = new URL(repo);
	url.username = "x-access-token";
	url.password = token;
	return url.toString();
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
 * Parse the ignore file.
 * Supported: blank lines, `#` comments, `!` negation, trailing `/` for
 * directory-only, leading `/` (or any inner `/`) to anchor.
 *
 * Anchoring follows .gitignore: patterns are relative to the directory that
 * holds the ignore file, passed in as `base` (repo-relative, "" = repo root).
 * A nested `content/.content-reposignore` therefore governs `content/` only.
 */
function parseIgnore(text, base = "") {
	const rules = [];
	for (const line of text.split(/\r?\n/)) {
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
		// A slash anywhere but at the end anchors the pattern. `docs/` stays
		// relative, `/docs/` does not.
		const anchored = pattern.includes("/");
		if (pattern.startsWith("/")) pattern = pattern.slice(1);
		if (!pattern) continue;

		rules.push({
			base,
			negate,
			dirOnly,
			anchored,
			regex: globToRegExp(pattern),
		});
	}
	return rules;
}

/** @param {string} repoRel path relative to the content repo root */
function ruleMatches(rule, repoRel, isDir) {
	if (rule.dirOnly && !isDir) return false;
	let subject = repoRel;
	if (rule.base) {
		// Rule lives in a subdirectory: only governs paths below it.
		if (!subject.startsWith(`${rule.base}/`)) return false;
		subject = subject.slice(rule.base.length + 1);
	}
	if (rule.anchored) return rule.regex.test(subject);
	return rule.regex.test(subject.slice(subject.lastIndexOf("/") + 1));
}

/** @param {string} repoRel @returns {"ignored" | "included" | null} last matching rule wins */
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

/** @returns {{ rules: object[], hasNegations: boolean } | null} */
function readIgnoreFile(file, label, base = "") {
	if (!existsSync(file)) return null;
	const rules = parseIgnore(readFileSync(file, "utf8"), base);
	console.log(`[content-repos] ${label}: ${rules.length} ignore rule(s)`);
	return { rules, hasNegations: rules.some((rule) => rule.negate) };
}

/** Root-relative label for logs; absolute when the path lives outside the repo. */
function displayPath(file) {
	const rel = relative(ROOT, file);
	return rel.startsWith("..") ? file : rel;
}

function loadGlobalIgnore() {
	const ctx = readIgnoreFile(IGNORE_FILE, displayPath(IGNORE_FILE));
	if (ctx) return ctx;
	console.log(
		`[content-repos] no ignore file at ${displayPath(IGNORE_FILE)}; using built-in defaults only`,
	);
	return { rules: [], hasNegations: false };
}

/**
 * A content repo may ship its own `.content-reposignore`. It is appended after
 * the global rules, so it wins on conflicts (last match wins) and can re-include
 * anything the defaults excluded — for this repo only.
 *
 * Lookup order: next to the copied content (`source`), then the repo root.
 * Its patterns are anchored to the directory the file sits in, so
 * `content/.content-reposignore` speaks in paths relative to `content/`.
 */
function repoIgnoreContext(globalCtx, temp, safeSource, sourceSubdir) {
	const candidates = [
		{ file: join(safeSource, ".content-reposignore"), base: sourceSubdir },
		{ file: join(temp, ".content-reposignore"), base: "" },
	];
	const seen = new Set();
	for (const { file, base } of candidates) {
		if (seen.has(file)) continue;
		seen.add(file);
		const local = readIgnoreFile(
			file,
			`repo-local ${relative(temp, file)}`,
			base,
		);
		if (!local) continue;
		console.log(
			"[content-repos] repo-local rules take precedence over the global ones",
		);
		return {
			rules: [...globalCtx.rules, ...local.rules],
			hasNegations: globalCtx.hasNegations || local.hasNegations,
		};
	}
	return globalCtx;
}

/**
 * Walk a tree and return the relative paths that should be copied.
 * @param {{ rules: object[], hasNegations: boolean, sourcePrefix?: string }} ctx
 *   `sourcePrefix` is the `source` subdir, used to rebuild repo-relative paths
 *   for rule matching (anchors are relative to the content repo root).
 * @returns {string[]}
 */
function listFiles(dir, ctx, stats, base = dir) {
	if (!existsSync(dir)) return [];
	const out = [];
	for (const dirent of readdirSync(dir, { withFileTypes: true })) {
		const name = dirent.name;
		if (name === ".git") continue;
		// Config, never content — even when a `!` rule would match it.
		if (name === ".content-reposignore") {
			stats.ignored++;
			continue;
		}

		const full = join(dir, name);
		if (dirent.isSymbolicLink()) {
			console.warn(`[content-repos] skipping symlink: ${full}`);
			stats.ignored++;
			continue;
		}

		const rel = relative(base, full).replace(/\\/g, "/");
		const repoRel = ctx.sourcePrefix ? `${ctx.sourcePrefix}/${rel}` : rel;
		const isDir = dirent.isDirectory();
		const own = matchPath(repoRel, isDir, ctx.rules);
		// A rule on the path itself wins; otherwise inherit from the parent dir.
		const ignored =
			own === null ? parentIgnored(repoRel, ctx.rules) : own === "ignored";

		if (ignored) {
			// Keep walking ignored directories when `!pattern` rules exist, so a
			// negation deeper in the tree can still re-include a file.
			if (!(isDir && ctx.hasNegations)) {
				stats.ignored++;
				continue;
			}
		} else if (name.startsWith(".") && own !== "included") {
			// Dotfiles are metadata by default; an explicit `!pattern` re-includes them.
			stats.ignored++;
			continue;
		}

		if (isDir) out.push(...listFiles(full, ctx, stats, base));
		else if (name !== ".gitkeep") out.push(rel);
		else stats.ignored++;
	}
	return out;
}

function copyFile(source, target, rel) {
	const from = join(source, rel);
	const to = join(target, rel);
	mkdirSync(dirname(to), { recursive: true });
	cpSync(from, to);
}

const repos = parseRepos();
if (!repos.length) {
	console.log("[content-repos] no repositories configured; skipping");
} else {
	const globalIgnoreCtx = loadGlobalIgnore();
	rmSync(TEMP_ROOT, { recursive: true, force: true });
	mkdirSync(TEMP_ROOT, { recursive: true });

	// Content repos own src/content/posts. Clear the framework repo's local
	// copy before the first clone so tracked legacy posts cannot collide.
	// Set CLEAR_LOCAL_POSTS=0 to keep them (e.g. for local hybrid testing).
	const targetsPosts = repos.some(
		(item) => validateTarget(item.target) === resolve(ROOT, DEFAULT_TARGET),
	);
	const clearLocal =
		targetsPosts &&
		!["0", "false", "no", "off"].includes(
			(process.env.CLEAR_LOCAL_POSTS || "").trim().toLowerCase(),
		);
	if (clearLocal) {
		const postsDir = validateTarget(DEFAULT_TARGET);
		rmSync(postsDir, { recursive: true, force: true });
		console.log(`[content-repos] cleared local ${DEFAULT_TARGET}`);
	}

	/** target absolute path -> relative paths already written there */
	const written = new Map();

	for (const [index, item] of repos.entries()) {
		const repository = String(item.repository);
		const token = String(item.token || "");
		const target = validateTarget(item.target);
		const sourceSubdir = String(item.source || "").replace(/^\/+/, "");
		const ref = String(item.ref || "").trim();
		const mode = String(item.mode || "merge").toLowerCase();
		if (mode !== "merge" && mode !== "replace") {
			throw new Error(`Invalid mode for ${repository}: ${mode}`);
		}

		const temp = join(TEMP_ROOT, String(index));
		const args = ["clone", "--depth", "1"];
		if (ref) args.push("--branch", ref);
		args.push(cloneUrl(repository, token), temp);
		console.log(
			`[content-repos] [repo/${createHash("sha256").update(repository).digest("hex").slice(0, 8)}] -> ${item.target} (${mode})`,
		);
		execFileSync("git", args, { cwd: ROOT, stdio: "inherit" });

		const source = sourceSubdir ? resolve(temp, sourceSubdir) : temp;
		const safeSource = resolve(source);
		if (
			safeSource !== resolve(temp) &&
			!safeSource.startsWith(resolve(temp) + sep)
		) {
			throw new Error(`source escapes repository: ${sourceSubdir}`);
		}
		if (!existsSync(safeSource))
			throw new Error(`Source path not found in repo: ${sourceSubdir}`);

		// Files already in the target came from other repos. List them without
		// ignore filtering: duplicate detection must see every existing path.
		if (mode === "replace" || !written.has(target)) {
			const set = new Set(
				mode === "replace"
					? []
					: listFiles(
							target,
							{ rules: [], hasNegations: false },
							{ ignored: 0 },
						),
			);
			written.set(target, set);
		}
		if (mode === "replace") rmSync(target, { recursive: true, force: true });

		const owned = written.get(target);
		// Anchors are relative to the content repo root, so listing the source
		// subdir has to prepend it to rebuild repo-relative paths.
		const sourcePrefix = sourceSubdir.replace(/\\/g, "/").replace(/\/+$/, "");
		const ignoreCtx = {
			...repoIgnoreContext(globalIgnoreCtx, temp, safeSource, sourcePrefix),
			sourcePrefix,
		};
		const stats = { ignored: 0 };
		const files = listFiles(safeSource, ignoreCtx, stats);
		if (stats.ignored)
			console.log(
				`[content-repos] skipped ${stats.ignored} path(s) by ignore rules`,
			);

		for (const rel of files) {
			if (owned.has(rel)) {
				throw new Error(
					`Duplicate content path "${rel}" in ${item.target} (from ${repository}); refusing to overwrite`,
				);
			}
			owned.add(rel);
			copyFile(safeSource, target, rel);
		}
	}

	rmSync(TEMP_ROOT, { recursive: true, force: true });
	console.log(`[content-repos] checked out ${repos.length} repo(s)`);
}
