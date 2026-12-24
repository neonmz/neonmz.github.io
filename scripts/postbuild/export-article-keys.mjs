// Build-time collection of raw AES keys for encrypted articles.
//
// Encrypted payloads are produced by encrypt-locked.mjs: AES-256-GCM with a key
// derived from the article password via PBKDF2(password, salt, 250000, SHA-256).
// The salt/iv live in dist/locked/<hash>.json and the password in frontmatter;
// combining them at build time yields the same 32-byte raw key the browser can
// pass to parseRawKey()/decryptTextWithRawKey(). That key is what the backend
// later hands to signed-in users so they can unlock articles without typing a
// password.
//
// Output: ../neonmz-api/data/article-keys.json  { keys: [{ id, rawKey, ... }] }
//         (override with ARTICLE_KEYS_OUTPUT; the backend lives outside this repo)
// Optional: set ARTICLE_KEYS_POST_URL to also POST the table to a running API.
import { pbkdf2Sync } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { readLockedManifest } from "../lib/locked-manifest.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const DIST = resolve(ROOT, process.argv[2] || "dist");
const OUTPUT = resolve(
	process.env.ARTICLE_KEYS_OUTPUT ||
		resolve(ROOT, "../neonmz-api/data/article-keys.json"),
);
const POST_URL = process.env.ARTICLE_KEYS_POST_URL || "";

const entries = readLockedManifest();
const keys = [];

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
		keys.push({
			id: entry.urlSlug,
			// 64 hex chars — parseRawKey() accepts this directly.
			rawKey: raw.toString("hex"),
			algorithm: "aes-256-gcm",
			payload: entry.payload,
		});
	} catch {
		// A malformed payload must not break the build; the key is simply skipped.
	}
}

mkdirSync(dirname(OUTPUT), { recursive: true });
writeFileSync(OUTPUT, `${JSON.stringify({ keys }, null, 2)}\n`);
console.log(
	`[export-article-keys] collected ${keys.length} key(s) -> ${OUTPUT.replace(`${ROOT}/`, "")}`,
);

if (POST_URL) {
	try {
		const response = await fetch(POST_URL, {
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				...(process.env.ARTICLE_KEYS_TOKEN
					? { Authorization: `Bearer ${process.env.ARTICLE_KEYS_TOKEN}` }
					: {}),
			},
			body: JSON.stringify({ keys }),
		});
		if (!response.ok) throw new Error(`HTTP ${response.status}`);
		console.log(`[export-article-keys] posted keys to ${POST_URL}`);
	} catch (error) {
		console.error(`[export-article-keys] POST failed: ${error.message}`);
		process.exitCode = 1;
	}
}
