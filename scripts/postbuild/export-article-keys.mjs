// Build-time collection of raw AES keys for encrypted articles.
//
// Encrypted payloads are produced by encrypt-locked.mjs: AES-256-GCM with a key
// derived from the article password via PBKDF2(password, salt, 250000, SHA-256).
// The salt/iv live in dist/locked/<buildId>/<hash>.json and the password in frontmatter;
// combining them at build time yields the same 32-byte raw key the browser can
// pass to parseRawKey()/decryptTextWithRawKey(). That key is what the backend
// later hands to signed-in users so they can unlock articles without typing a
// password.
//
// This script runs in CI (no local backend repo / no writable backend disk), so
// it ALWAYS publishes the key table over the network to the account backend:
//   POST ${ARTICLE_KEYS_POST_URL || <PUBLIC_AUTH_API_BASE>/api/admin/keys}
//   Authorization: Bearer ${ARTICLE_KEYS_TOKEN}
// Optional: set ARTICLE_KEYS_OUTPUT to also dump the table to a local JSON file
// for local debugging (never used by the backend).
import { pbkdf2Sync } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { contentRootOf } from "../../src/utils/content-sections.ts";
import {
	readBuildId,
	readFrontmatterTitle,
	readLockedManifest,
	readLockedResourceKeys,
} from "../lib/locked-manifest.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const DIST = resolve(ROOT, process.argv[2] || "dist");

const API_BASE = (
	process.env.ARTICLE_KEYS_API_BASE ||
	process.env.ACCOUNT_API_BASE ||
	process.env.PUBLIC_AUTH_API_BASE ||
	""
).replace(/\/+$/, "");
const POST_URL = process.env.ARTICLE_KEYS_POST_URL || (API_BASE ? `${API_BASE}/api/admin/keys` : "");
const TOKEN = process.env.ARTICLE_KEYS_TOKEN || process.env.ACCOUNT_ADMIN_TOKEN || "";
const OUTPUT = process.env.ARTICLE_KEYS_OUTPUT || "";

if (!POST_URL) {
	console.error(
		"[export-article-keys] missing upload target: set ARTICLE_KEYS_POST_URL or PUBLIC_AUTH_API_BASE (CI env vars.AUTH_API_BASE)",
	);
	process.exit(1);
}
if (!TOKEN) {
	console.error(
		"[export-article-keys] missing ARTICLE_KEYS_TOKEN (must match backend ACCOUNT_ADMIN_TOKEN)",
	);
	process.exit(1);
}

const entries = readLockedManifest();
const keysById = new Map();

function entryTitle(entry) {
	if (entry.title) return entry.title;
	try {
		const root = contentRootOf(entry.section ?? "posts", ROOT);
		return readFrontmatterTitle(join(root, entry.file));
	} catch {
		return "";
	}
}

function entryUrl(entry) {
	if (entry.url) return entry.url;
	if (typeof entry.page === "string" && entry.page) {
		return `/${entry.page.replace(/^\/+/, "").replace(/index\.html$/, "")}`;
	}
	return `/posts/${entry.urlSlug}/`;
}

for (const entry of entries) {
	if (!entry.payload || !entry.password) continue;
	const payloadPath = join(DIST, entry.payload.replace(/^\/+/, ""));
	if (!existsSync(payloadPath)) continue;
	try {
		const payload = JSON.parse(readFileSync(payloadPath, "utf8"));
		if (payload?.kdf?.name !== "PBKDF2" || payload.kdf.hash !== "SHA-256") {
			continue;
		}
		const salt = Buffer.from(payload.kdf.salt, "base64");
		const raw = pbkdf2Sync(
			entry.password,
			salt,
			payload.kdf.iterations,
			32,
			"sha256",
		);
		keysById.set(entry.urlSlug, {
			id: entry.urlSlug,
			// 64 hex chars — parseRawKey() accepts this directly.
			rawKey: raw.toString("hex"),
			algorithm: "aes-256-gcm",
			payload: entry.payload,
			kind: "post",
			// Assignments are keyed by post hash, which stays stable when a
			// rebuild rotates rawKey (fresh salt / random password).
			postHash: entry.urlSlug,
			title: entryTitle(entry),
			url: entryUrl(entry),
		});
	} catch {
		// A malformed payload must not break the build; the key is simply skipped.
	}
}

// Independent `::resource` payloads (their own password) recorded by
// encrypt-locked.mjs; each carries its owning article's post hash so the admin
// assignment for that article unlocks them too.
for (const resource of readLockedResourceKeys()) {
	if (!resource?.id || !resource.rawKey) continue;
	const payloadPath = join(DIST, resource.payload.replace(/^\/+/, ""));
	if (!existsSync(payloadPath)) continue;
	keysById.set(resource.id, {
		id: resource.id,
		rawKey: resource.rawKey,
		algorithm: "aes-256-gcm",
		payload: resource.payload,
		kind: "resource",
		postHash: resource.postHash,
		title: resource.title || "",
		url: resource.url || "",
		name: resource.name || "",
	});
}

const keys = [...keysById.values()];
// Random id generated at prebuild and written into every locked payload JSON;
// the backend replaces the current build and caches superseded builds briefly.
const build = readBuildId();

if (OUTPUT) {
	const file = resolve(OUTPUT);
	mkdirSync(dirname(file), { recursive: true });
	writeFileSync(file, `${JSON.stringify({ build, keys }, null, 2)}\n`);
	console.log(`[export-article-keys] wrote ${keys.length} key(s) -> ${file}`);
}

async function upload() {
	let lastError;
	for (let attempt = 1; attempt <= 3; attempt++) {
		try {
			const response = await fetch(POST_URL, {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					Authorization: `Bearer ${TOKEN}`,
				},
				body: JSON.stringify({ ...(build ? { build } : {}), keys }),
			});
			const text = await response.text();
			if (!response.ok) throw new Error(`HTTP ${response.status}: ${text.slice(0, 300)}`);
			const result = JSON.parse(text);
			if (result?.ok !== true || result?.count !== keys.length) {
				throw new Error(`unexpected response: ${text.slice(0, 300)}`);
			}
			console.log(
				`[export-article-keys] posted ${keys.length} key(s) to ${POST_URL} (build ${result.build || build || "default"})`,
			);
			return;
		} catch (error) {
			lastError = error;
			if (attempt < 3) await new Promise((r) => setTimeout(r, 500 * attempt));
		}
	}
	throw lastError;
}

try {
	await upload();
} catch (error) {
	console.error(`[export-article-keys] POST failed: ${error.message}`);
	process.exitCode = 1;
}
