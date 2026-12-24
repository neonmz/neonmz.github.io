#!/usr/bin/env node
// scripts/ci/sync-content-repos.mjs
//
// Keep the `CONTENT_REPOS` secret maintainable: edit a normal, formatted JSON
// file locally, then let this script minify it into the single line GitHub wants.
// Each item is { repository, id?, token?, ref? }; copy/ignore rules live in the
// content repo's own Content Rope config (.rope.json / .rope/*.json).
//
// Why single line: GitHub splits multi-line secrets into one mask per line, and
// lines like `[` / `]` become 1-character masks that replace every bracket in the
// logs — which mangles ANSI colors and `##[group]`. See README.
//
// Usage:
//   node scripts/ci/sync-content-repos.mjs              # minify + copy to clipboard
//   node scripts/ci/sync-content-repos.mjs --check      # validate only
//   node scripts/ci/sync-content-repos.mjs --print      # print the minified JSON
//   node scripts/ci/sync-content-repos.mjs --out <file> # write it to a file instead
//   node scripts/ci/sync-content-repos.mjs --file <file> --verbose
//
// Input defaults to scripts/config/content-repos.local.json (git-ignored).
// Clipboard support: pbcopy (macOS), clip (Windows), wl-copy / xclip / xsel (Linux).
// When none of them exists, the JSON is printed so it can be copied by hand.

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const DEFAULT_INPUT = resolve(ROOT, "scripts/config/content-repos.local.json");
const MAX_SECRET_BYTES = 48 * 1024;
const ALLOWED_KEYS = new Set(["repository", "id", "token", "ref"]);

const args = process.argv.slice(2);
const hasFlag = (name) => args.includes(`--${name}`);
const option = (name) => {
	const index = args.indexOf(`--${name}`);
	return index >= 0 ? args[index + 1] : undefined;
};

const INPUT = resolve(ROOT, option("file") || DEFAULT_INPUT);
const VERBOSE = hasFlag("verbose");

function fail(message) {
	console.error(`  ✗ ${message}`);
	process.exitCode = 1;
}

const REPO_ID_HASH_LENGTH = 8;

function maskRepo(item, items) {
	if (VERBOSE) return item.repository;
	const id = String(item.id ?? "").trim();
	if (id) {
		const hash = createHash("sha256")
			.update(id)
			.digest("hex")
			.slice(0, REPO_ID_HASH_LENGTH);
		return `[repo/${hash}]`;
	}
	const sorted = Array.from(
		new Set((items || []).map((entry) => String(entry.repository))),
	).sort();
	const index = sorted.indexOf(String(item.repository));
	return `[repo/${index >= 0 ? index + 1 : "?"}]`;
}

function describeParseError(text, error) {
	// Node already appends "(line X column Y)"; we report it in our own words.
	const message = error.message.replace(/\s*\(line \d+ column \d+\)$/, "");
	const position = /position (\d+)/.exec(message)?.[1];
	if (position === undefined) return message;
	const offset = Number(position);
	const before = text.slice(0, offset);
	const line = before.split("\n").length;
	const column = offset - before.lastIndexOf("\n");
	return `${message}（第 ${line} 行第 ${column} 列）`;
}

function validate(items) {
	let ok = true;
	const seen = new Map();

	items.forEach((item, index) => {
		const at = `第 ${index + 1} 项`;
		if (item === null || typeof item !== "object" || Array.isArray(item)) {
			fail(`${at} 必须是对象`);
			ok = false;
			return;
		}

		for (const key of Object.keys(item)) {
			if (!ALLOWED_KEYS.has(key)) {
				fail(`${at} 有未知字段 "${key}"（拼写错误会被静默忽略）`);
				ok = false;
			}
		}

		if (typeof item.repository !== "string" || !item.repository.trim()) {
			fail(`${at} 缺少 repository`);
			ok = false;
		} else if (seen.has(item.repository)) {
			fail(
				`${at} 与第 ${seen.get(item.repository)} 项重复：${item.repository}`,
			);
			ok = false;
		} else {
			seen.set(item.repository, index + 1);
		}

		if (item.id !== undefined && typeof item.id !== "string") {
			fail(`${at} 的 id 必须是字符串`);
			ok = false;
		}

		if (item.token !== undefined && typeof item.token !== "string") {
			fail(`${at} 的 token 必须是字符串`);
			ok = false;
		}

	});

	return ok;
}

function summarize(items) {
	for (const item of items) {
		const details = [];
		if (item.ref) details.push(`ref=${item.ref}`);
		console.log(
			`  ${maskRepo(item, items)} (rope config)` +
				`${details.length ? ` (${details.join(", ")})` : ""}` +
				` token ${item.token ? "✓" : "-"}`,
		);
	}
}

const CLIPBOARD_COMMANDS = {
	darwin: [["pbcopy", []]],
	win32: [["clip", []]],
	linux: [
		["wl-copy", []],
		["xclip", ["-selection", "clipboard"]],
		["xsel", ["--clipboard", "--input"]],
	],
};

function copyToClipboard(text) {
	const commands =
		CLIPBOARD_COMMANDS[process.platform] ?? CLIPBOARD_COMMANDS.linux;
	for (const [command, commandArgs] of commands) {
		const result = spawnSync(command, commandArgs, { input: text });
		if (!result.error && result.status === 0) return command;
	}
	return null;
}

function main() {
	if (!existsSync(INPUT)) {
		fail(`找不到 ${INPUT}`);
		console.error(
			"  先把 scripts/config/content-repos.example.json 复制为 content-repos.local.json 再改。",
		);
		return;
	}

	const text = readFileSync(INPUT, "utf8");
	let parsed;
	try {
		parsed = JSON.parse(text);
	} catch (error) {
		fail(`JSON 解析失败：${describeParseError(text, error)}`);
		return;
	}

	if (!Array.isArray(parsed)) {
		fail("顶层必须是数组");
		return;
	}
	if (!parsed.length) {
		fail("数组为空；至少配置一个仓库");
		return;
	}

	console.log(`[content-repos] ${INPUT}`);
	if (!validate(parsed)) {
		console.error("[content-repos] 校验失败，未生成 secret");
		return;
	}

	const minified = JSON.stringify(parsed);
	const bytes = Buffer.byteLength(minified, "utf8");
	console.log(`[content-repos] ${parsed.length} 个仓库，JSON 有效`);
	summarize(parsed);
	console.log(`[content-repos] 单行长度 ${bytes} 字节（secret 上限 48KB）`);

	if (bytes > MAX_SECRET_BYTES) {
		fail("超过 GitHub secret 的 48KB 限制");
		return;
	}
	if (hasFlag("check")) {
		console.log("[content-repos] --check 通过");
		return;
	}
	if (hasFlag("print")) {
		process.stdout.write(`${minified}\n`);
		return;
	}

	const out = option("out");
	if (out) {
		const file = resolve(ROOT, out);
		writeFileSync(file, `${minified}\n`);
		console.log(`[content-repos] 已写入 ${file}`);
		return;
	}

	const tool = copyToClipboard(minified);
	if (tool) {
		console.log(
			`[content-repos] 已复制到剪贴板（${tool}）→ GitHub → Settings → Secrets and variables → Actions → CONTENT_REPOS`,
		);
		return;
	}
	console.warn(
		"[content-repos] 没找到剪贴板工具（pbcopy / clip / wl-copy / xclip / xsel），已改为输出，请手动复制：",
	);
	process.stdout.write(`${minified}\n`);
}

main();
