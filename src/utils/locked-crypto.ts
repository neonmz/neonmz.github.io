/**
 * Browser-side decryptor for Astro-prebuilt encrypted articles and encrypted
 * `::resource` descriptors (the latter use the v1 plain-text payload shape).
 */
import type { LockedDocument } from "./locked-asset-format";
import { openLockedDocument } from "./locked-assets";

export const LOCKED_DECRYPT_ERROR: string = "LOCKED_DECRYPT_FAILED";

const LOCKED_ALGORITHM: string = "aes-256-gcm";
const LOCKED_PAYLOAD_VERSION: number = 1;

export interface LockedKdf {
	name: "PBKDF2";
	hash: "SHA-256";
	iterations: number;
	salt: string;
}

export interface LockedPayload {
	v: number;
	algorithm: string;
	kdf: LockedKdf;
	iv: string;
	/** Plaintext was gzip-compressed before encryption; absent for legacy payloads. */
	compression?: "gzip";
	/** Random id of the build that produced this payload (key table version). */
	build?: string;
}

export interface LockedContent {
	/** Full HTML document prebuilt by Astro, encrypted at build time. */
	html: string;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function fromBase64(value: string): Uint8Array {
	const binary = atob(value);
	const bytes = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
	return bytes;
}

/** DOM lib requires BufferSource backed by ArrayBuffer, not ArrayBufferLike. */
function arrayBuffer(bytes: Uint8Array): ArrayBuffer {
	return bytes.buffer.slice(
		bytes.byteOffset,
		bytes.byteOffset + bytes.byteLength,
	) as ArrayBuffer;
}

async function deriveKey(
	password: string,
	salt: Uint8Array,
	iterations: number,
): Promise<CryptoKey> {
	const subtle = globalThis.crypto.subtle;
	const material = await subtle.importKey(
		"raw",
		arrayBuffer(encoder.encode(password)),
		{ name: "PBKDF2" },
		false,
		["deriveKey"],
	);
	return subtle.deriveKey(
		{
			name: "PBKDF2",
			salt: arrayBuffer(salt),
			iterations,
			hash: "SHA-256",
		},
		material,
		{ name: "AES-GCM", length: 256 },
		false,
		["decrypt"],
	);
}

/**
 * Parse a raw 32-byte AES-256 key supplied as 64 hex chars or base64url.
 * Returns null when the value does not look like a raw key, so callers can
 * fall back to treating it as a password.
 */
export function parseRawKey(value: string): Uint8Array | null {
	const text = value.trim();
	if (/^[0-9a-fA-F]{64}$/.test(text)) {
		const bytes = new Uint8Array(32);
		for (let i = 0; i < 32; i++) {
			bytes[i] = Number.parseInt(text.slice(i * 2, i * 2 + 2), 16);
		}
		return bytes;
	}
	if (/^[A-Za-z0-9_-]{43,44}$/.test(text)) {
		try {
			const bytes = fromBase64(text.replace(/-/g, "+").replace(/_/g, "/"));
			if (bytes.length === 32) return bytes;
		} catch {
			// Not a raw key; the caller may treat it as a password.
		}
	}
	return null;
}

function validatePayload(payload: LockedPayload): void {
	if (!payload || (payload.v !== LOCKED_PAYLOAD_VERSION && payload.v !== 2)) {
		throw new Error(LOCKED_DECRYPT_ERROR);
	}
	const algorithm = (payload.algorithm || "").trim().toLowerCase();
	if (algorithm !== LOCKED_ALGORITHM && algorithm !== "aes-gcm") {
		throw new Error(LOCKED_DECRYPT_ERROR);
	}
	if (payload.compression !== undefined && payload.compression !== "gzip") {
		throw new Error(LOCKED_DECRYPT_ERROR);
	}
}

/**
 * Inflate a gzip payload. Modern browsers use the native DecompressionStream;
 * older engines lazily load fflate (a compact pure-JS inflater) as fallback.
 */
async function gunzip(
	bytes: Uint8Array<ArrayBuffer>,
): Promise<Uint8Array<ArrayBuffer>> {
	if (typeof globalThis.DecompressionStream === "function") {
		try {
			const stream = new Blob([bytes])
				.stream()
				.pipeThrough(new DecompressionStream("gzip"));
			return new Uint8Array(await new Response(stream).arrayBuffer());
		} catch {
			// Native stream unavailable/broken in this engine; try the fallback.
		}
	}
	const { gunzipSync } = await import("fflate");
	return new Uint8Array(gunzipSync(new Uint8Array(bytes)));
}

/**
 * Ciphertext lives next to the JSON payload as `<name>.bin` under the
 * build-scoped directory. Because the URL changes on every build, normal
 * browser HTTP caching is safe and avoids re-downloading on repeat unlocks.
 */
async function loadCiphertext(payloadUrl: string): Promise<Uint8Array> {
	const binUrl = payloadUrl.replace(/\.json(?=$|[?#])/, ".bin");
	const response = await fetch(binUrl);
	if (!response.ok) throw new Error("Locked ciphertext unavailable");
	return new Uint8Array(await response.arrayBuffer());
}

/**
 * Decrypt to plaintext HTML/JSON, inflating gzip payloads when flagged. The v2
 * document wrapping stays outside the try in the public decrypt functions.
 */
async function decryptHtml(
	payload: LockedPayload,
	key: CryptoKey,
	ciphertext: Uint8Array,
): Promise<string> {
	const plain = await globalThis.crypto.subtle.decrypt(
		{ name: "AES-GCM", iv: arrayBuffer(fromBase64(payload.iv)) },
		key,
		arrayBuffer(ciphertext),
	);
	const bytes =
		payload.compression === "gzip"
			? await gunzip(new Uint8Array(plain))
			: new Uint8Array(plain);
	return decoder.decode(bytes);
}

async function finish(payload: LockedPayload, html: string): Promise<string> {
	return payload.v === 2
		? await openLockedDocument(JSON.parse(html) as LockedDocument)
		: html;
}

export async function decryptText(
	payload: LockedPayload,
	password: string,
	payloadUrl: string,
): Promise<string> {
	validatePayload(payload);
	if (payload.kdf?.name !== "PBKDF2" || payload.kdf?.hash !== "SHA-256") {
		throw new Error(LOCKED_DECRYPT_ERROR);
	}

	// Payload is generated by this build, but clamp iterations so a tampered
	// file cannot freeze the tab with an absurd PBKDF2 workload.
	const iterations = Math.max(
		10_000,
		Math.min(payload.kdf.iterations, 1_000_000),
	);
	const ciphertext = await loadCiphertext(payloadUrl);
	let html: string;
	try {
		const salt = fromBase64(payload.kdf.salt);
		const key = await deriveKey(password, salt, iterations);
		html = await decryptHtml(payload, key, ciphertext);
	} catch {
		throw new Error(LOCKED_DECRYPT_ERROR);
	}
	return await finish(payload, html);
}

/** Decrypt with the raw 32-byte AES-GCM key directly, skipping PBKDF2. */
export async function decryptTextWithRawKey(
	payload: LockedPayload,
	rawKey: Uint8Array,
	payloadUrl: string,
): Promise<string> {
	validatePayload(payload);
	const ciphertext = await loadCiphertext(payloadUrl);
	let html: string;
	try {
		const key = await globalThis.crypto.subtle.importKey(
			"raw",
			arrayBuffer(rawKey),
			{ name: "AES-GCM" },
			false,
			["decrypt"],
		);
		html = await decryptHtml(payload, key, ciphertext);
	} catch {
		throw new Error(LOCKED_DECRYPT_ERROR);
	}
	return await finish(payload, html);
}
