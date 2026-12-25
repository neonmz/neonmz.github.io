// scripts/postbuild/encrypt-locked.mjs
// Astro prebuilds each locked article as a full HTML page at
// /locked-source/<hash>/index.html. This step encrypts that HTML into
// /locked/<buildId>/<hash>.json, then deletes the temporary source page. The public
// /posts/<hash>/ page is the generic lock shell Astro already generated.
//
// It also seals `::resource{src="./file" password="..."}` declarations that
// are encrypted independently from their article, reusing the same payload
// format (/locked/<buildId>/<id>.json), PBKDF2 + AES-GCM envelope and sealed-asset chunks
// as locked posts.
//
// Format must stay in sync with src/utils/locked-crypto.ts:
// AES-256-GCM, PBKDF2-SHA-256, 250000 iterations, 16-byte salt, 12-byte IV.
// Locked article HTML/JSON payloads are gzip-compressed before encryption when
// that shrinks them, and their payload records `compression: "gzip"`. The JSON
// payload keeps metadata only; raw ciphertext (with GCM tag) is written next to
// it as `<name>.bin` (same folder, never base64-encoded).

import { pbkdf2Sync, randomBytes } from "node:crypto";
import {
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { gzipSync } from "node:zlib";
import {
	CONTENT_VIEW_REL,
	contentRootOf,
	contentSectionOfFile,
} from "../../src/utils/content-sections.ts";
import { readPasswordMeta } from "../../src/utils/lock-meta.ts";
import {
	isLockedInlineType,
	lockedChunkPath,
	lockedMimeType,
} from "../../src/utils/locked-asset-format.ts";
import {
	formatResourceSize,
	resolveResourceFile,
	resourceLockId,
	resourceTypeLabel,
} from "../../src/utils/resource-assets.ts";
import {
	hashLockedSlug,
	lockedEntryId,
	lockedPayloadPath,
	readBuildId,
	readFrontmatterTitle,
	readLockedManifest,
	writeLockedResourceKeys,
} from "../lib/locked-manifest.mjs";
import { prepareLockedAssets, sealAsset } from "./lib/locked-assets.mjs";

const DIST = resolve(process.argv[2] || "dist");
const ROOT = process.cwd();
const CONTENT_ROOT = resolve(ROOT, CONTENT_VIEW_REL);
const EXTERNAL_URL = /^(?:[a-z][a-z\d+.-]*:|\/\/)/i;
const MARKDOWN = /\.mdx?$/i;
// remark-directive also accepts directives nested in lists/blockquotes, where
// the raw line can carry arbitrary container indentation or `>` markers.
// Quoted attribute values may contain `}` (CTF-style passwords often do), so
// only an unquoted `}` closes the directive block.
const DIRECTIVE =
	/^[ \t]*(?:>[ \t]*)*::resource(?:\[([^\]\n]*)\])?\{((?:[^}"'\n]|"[^"\n]*"|'[^'\n]*')*)\}/gm;
const ATTRIBUTE = /([A-Za-z_][\w-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s}]+))/g;
const ITERATIONS = 250_000;
const SALT_BYTES = 16;
const IV_BYTES = 12;
const encoder = new TextEncoder();
// Random per-build id: lets clients detect a rebuild from the payload JSON and
// lets the backend group/cache key tables per build.
const BUILD_ID = readBuildId();

function toBase64(bytes) {
	let binary = "";
	const chunk = 0x8000;
	for (let i = 0; i < bytes.length; i += chunk) {
		binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
	}
	return btoa(binary);
}

function arrayBuffer(bytes) {
	return bytes.buffer.slice(
		bytes.byteOffset,
		bytes.byteOffset + bytes.byteLength,
	);
}

async function encrypt(text, password, version, compress = false) {
	let bytes = encoder.encode(text);
	let compression;
	if (compress) {
		const gz = gzipSync(bytes, { level: 9 });
		if (gz.length < bytes.length) {
			bytes = new Uint8Array(gz);
			compression = "gzip";
		}
	}
	const salt = globalThis.crypto.getRandomValues(new Uint8Array(SALT_BYTES));
	const iv = globalThis.crypto.getRandomValues(new Uint8Array(IV_BYTES));
	const material = await globalThis.crypto.subtle.importKey(
		"raw",
		arrayBuffer(encoder.encode(password)),
		{ name: "PBKDF2" },
		false,
		["deriveKey"],
	);
	const key = await globalThis.crypto.subtle.deriveKey(
		{
			name: "PBKDF2",
			salt: arrayBuffer(salt),
			iterations: ITERATIONS,
			hash: "SHA-256",
		},
		material,
		{ name: "AES-GCM", length: 256 },
		false,
		["encrypt"],
	);
	const ciphertext = await globalThis.crypto.subtle.encrypt(
		{ name: "AES-GCM", iv: arrayBuffer(iv) },
		key,
		arrayBuffer(bytes),
	);
	return {
		payload: {
			v: version,
			algorithm: "aes-256-gcm",
			kdf: {
				name: "PBKDF2",
				hash: "SHA-256",
				iterations: ITERATIONS,
				salt: toBase64(salt),
			},
			iv: toBase64(iv),
			...(compression ? { compression } : {}),
		},
		ciphertext: new Uint8Array(ciphertext),
	};
}

/** Drop fenced blocks and inline code so documented examples are not scanned. */
function stripCode(text) {
	return text
		.replace(/^([ \t]*)(`{3,}|~{3,})[^\n]*\n[\s\S]*?^\1\2[ \t]*$/gm, "")
		.replace(/`[^`\n]*`/g, "");
}

function readAttribute(attributes, name) {
	for (const match of attributes.matchAll(ATTRIBUTE)) {
		if (match[1] !== name) continue;
		return (match[2] ?? match[3] ?? match[4] ?? "").trim() || null;
	}
	return null;
}

function* markdownFiles(dir) {
	for (const item of readdirSync(dir, { withFileTypes: true })) {
		if (item.name.startsWith(".")) continue;
		const full = join(dir, item.name);
		if (item.isDirectory()) yield* markdownFiles(full);
		else if (MARKDOWN.test(item.name)) yield full;
	}
}

const lockedEntries = readLockedManifest();
const lockedPosts = new Map(
	lockedEntries.map((entry) => [
		resolve(contentRootOf(entry.section ?? "posts", ROOT), entry.file),
		entry.password,
	]),
);
const lockedEntriesByFile = new Map(
	lockedEntries.map((entry) => [
		resolve(contentRootOf(entry.section ?? "posts", ROOT), entry.file),
		entry,
	]),
);

/** Article hash / title / public URL for an independent resource's owning post. */
function owningPost(file) {
	const entry = lockedEntriesByFile.get(file);
	if (entry) {
		const section = contentSectionOfFile(file, ROOT);
		return {
			postHash: entry.urlSlug,
			title: entry.title || readFrontmatterTitle(file),
			url: entry.url || `${section?.basePath ?? "/posts"}/${entry.urlSlug}/`,
		};
	}
	const section = contentSectionOfFile(file, ROOT) ?? {
		name: "posts",
		basePath: "/posts",
	};
	const slug = lockedEntryId(contentRootOf(section.name, ROOT), file);
	return {
		postHash: hashLockedSlug(slug),
		title: readFrontmatterTitle(file),
		url: `${section.basePath}/${slug}/`,
	};
}

/**
 * Seal resources that carry a password different from their article password
 * (or any password on a public post). They reuse `sealAsset` for chunks and
 * the locked-post payload format for the encrypted descriptor.
 */
async function sealIndependentResources() {
	let count = 0;
	const resourceKeys = [];
	for (const file of markdownFiles(CONTENT_ROOT)) {
		const text = stripCode(readFileSync(file, "utf8"));
		const postFile = relative(ROOT, file).split(sep).join("/");
		const postPassword = lockedPosts.get(file);
		const occurrences = new Map();

		for (const match of text.matchAll(DIRECTIVE)) {
			const label = match[1]?.trim() || null;
			const attributes = match[2];
			const src = readAttribute(attributes, "src");
			if (!src) continue;
			const occurrence = occurrences.get(src) ?? 0;
			occurrences.set(src, occurrence + 1);

			let password = readAttribute(attributes, "password");
			const rawMeta =
				readAttribute(attributes, "password-meta") ??
				readAttribute(attributes, "passwordMeta");
			let passwordMeta = null;
			if (rawMeta) {
				try {
					passwordMeta = readPasswordMeta(rawMeta);
				} catch (error) {
					throw new Error(`[encrypt-locked] ${error.message}（${postFile}）`);
				}
			}
			if (password && passwordMeta) {
				throw new Error(
					`[encrypt-locked] 资源不能同时设置 password 与 password-meta（${postFile}）`,
				);
			}
			if (passwordMeta === "inherit") {
				if (!postPassword) {
					throw new Error(
						`[encrypt-locked] 公开文章的资源不能使用 password-meta="inherit"（${postFile}）`,
					);
				}
				// 跟随文章密码封存，不生成独立加密载荷
				continue;
			}
			if (passwordMeta === "random") {
				// 构建时生成随机密码且不对外公开：资源在此次构建后密码学锁死
				password = `rnd_${randomBytes(32).toString("base64url")}`;
			}
			const independent =
				!!password && (!postPassword || password !== postPassword);
			if (!independent) continue;

			if (EXTERNAL_URL.test(src) || src.startsWith("/")) {
				throw new Error(
					`[encrypt-locked] 独立加密资源必须使用相对路径：${src}（${postFile}）`,
				);
			}
			const section = contentSectionOfFile(file, ROOT);
			const contentRoot = contentRootOf(section?.name ?? "posts", ROOT);
			const source = resolveResourceFile(src, dirname(file), contentRoot);
			if (!source) {
				throw new Error(
					`[encrypt-locked] 找不到资源文件 "${src}"（${postFile}）`,
				);
			}

			const id = resourceLockId(postFile, src, occurrence);
			const chunkDir = dirname(
				join(DIST, "." + lockedChunkPath(id, 0, BUILD_ID)),
			);
			rmSync(chunkDir, { recursive: true, force: true });

			const asset = await sealAsset(
				DIST,
				source,
				basename(source),
				id,
				BUILD_ID,
			);
			const sourceName = src.split(/[?#]/, 1)[0].split("/").pop() ?? "";
			const displayName =
				readAttribute(attributes, "name") ||
				readAttribute(attributes, "title") ||
				label ||
				sourceName;
			const description =
				readAttribute(attributes, "description") ??
				readAttribute(attributes, "desc") ??
				"";
			const wantsOpen =
				String(readAttribute(attributes, "download") ?? "true") === "false";
			const openable = isLockedInlineType(lockedMimeType(sourceName));
			const descriptor = {
				...asset,
				displayName,
				description,
				sizeLabel: formatResourceSize(asset.size),
				badge: resourceTypeLabel(displayName) || resourceTypeLabel(src) || "",
				mode: !wantsOpen || !openable ? "download" : "open",
			};

			// Same v1 payload shape as a plain encrypted post: v1 means the
			// decrypted text is returned as-is (here a JSON descriptor).
			const { payload, ciphertext } = await encrypt(
				JSON.stringify(descriptor),
				password,
				1,
			);
			const publicPayloadPath = lockedPayloadPath(id, BUILD_ID);
			const payloadPath = join(DIST, publicPayloadPath.replace(/^\/+/, ""));
			mkdirSync(dirname(payloadPath), { recursive: true });
			writeFileSync(payloadPath, JSON.stringify({ ...payload, build: BUILD_ID }));
			writeFileSync(payloadPath.replace(/\.json$/, ".bin"), ciphertext);
			const rawKey = pbkdf2Sync(
				password,
				Buffer.from(payload.kdf.salt, "base64"),
				ITERATIONS,
				32,
				"sha256",
			).toString("hex");
			const owner = owningPost(file);
			resourceKeys.push({
				id,
				rawKey,
				payload: publicPayloadPath,
				kind: "resource",
				postHash: owner.postHash,
				title: owner.title,
				url: owner.url,
				name: displayName,
			});
			count += 1;
		}
	}
	writeLockedResourceKeys(resourceKeys);
	return count;
}

const entries = readLockedManifest();
const sourceRoot = join(DIST, "locked-source");
if (!entries.length && existsSync(sourceRoot)) {
	throw new Error(
		"[encrypt-locked] temporary pages exist without a locked manifest",
	);
}
const { pages, prune } = await prepareLockedAssets(DIST, entries, BUILD_ID);
for (const entry of entries) {
	const source = join(DIST, entry.source.replace(/^\/+/, ""));
	const shell = join(DIST, entry.page.replace(/^\/+/, ""));
	if (!existsSync(source)) {
		throw new Error(
			`[encrypt-locked] missing prebuilt article: ${entry.source}`,
		);
	}
	if (!existsSync(shell)) {
		throw new Error(`[encrypt-locked] missing lock shell: ${entry.page}`);
	}
	if (!entry.password) {
		throw new Error(`[encrypt-locked] no password for ${entry.slug}`);
	}

	const page = pages.get(entry.urlSlug);
	const html = page.html;
	const { payload, ciphertext } = page.assets.length
		? await encrypt(
				JSON.stringify({ html, assets: page.assets }),
				entry.password,
				2,
				true,
			)
		: await encrypt(html, entry.password, 1, true);
	const payloadPath = join(DIST, entry.payload.replace(/^\/+/, ""));
	mkdirSync(dirname(payloadPath), { recursive: true });
	writeFileSync(payloadPath, JSON.stringify({ ...payload, build: BUILD_ID }));
	writeFileSync(payloadPath.replace(/\.json$/, ".bin"), ciphertext);

	rmSync(dirname(source), { recursive: true, force: true });
	console.log(
		`[encrypt-locked] *** -> ${entry.urlSlug} (${(html.length / 1024).toFixed(1)} KB encrypted)`,
	);
}

const independentCount = await sealIndependentResources();
await prune();
if (existsSync(sourceRoot))
	rmSync(sourceRoot, { recursive: true, force: true });
console.log(
	`[encrypt-locked] processed ${entries.length} article(s), sealed ${independentCount} independent resource(s)`,
);
