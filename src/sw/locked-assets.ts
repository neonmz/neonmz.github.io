/// <reference lib="webworker" />
import {
	isLockedInlineType,
	LOCKED_CHUNK_BYTES,
	LOCKED_CHUNK_IV_BYTES,
	LOCKED_RESOURCE_ROUTE,
	type LockedAsset,
	lockedChunkContext,
	lockedChunkPath,
} from "../utils/locked-asset-format";
import { sw } from "./core";

interface ByteRange {
	start: number;
	end: number;
}

export function lockedByteRange(
	header: string,
	size: number,
): ByteRange | null {
	const match = /^bytes=(\d*)-(\d*)$/i.exec(header.trim());
	if (!match || !size || (!match[1] && !match[2])) return null;
	const first = Number(match[1]);
	const last = Number(match[2]);
	if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last)) return null;
	if (!match[1])
		return last ? { start: Math.max(0, size - last), end: size - 1 } : null;
	const end = match[2] ? Math.min(last, size - 1) : size - 1;
	return first <= end ? { start: first, end } : null;
}

function askClient(
	client: Client,
	session: string,
	id: string,
): Promise<LockedAsset | null> {
	const channel = new MessageChannel();
	return new Promise((resolve) => {
		function finish(asset: LockedAsset | null): void {
			clearTimeout(timeout);
			channel.port1.close();
			resolve(asset);
		}
		const timeout = setTimeout(() => finish(null), 2000);
		channel.port1.onmessage = (event) => finish(event.data);
		try {
			client.postMessage({ type: "locked-resource-lookup", session, id }, [
				channel.port2,
			]);
		} catch {
			finish(null);
		}
	});
}

async function decryptedChunk(
	asset: LockedAsset,
	key: CryptoKey,
	index: number,
	signal: AbortSignal,
): Promise<Uint8Array<ArrayBuffer>> {
	// Worker-originated fetch of a build-scoped ciphertext chunk. Because the
	// path includes the build id (`/locked/<build>/<id>/<n>.bin`), normal browser
	// HTTP caching is safe and avoids re-downloading on repeat range requests.
	const response = await fetch(
		new URL(lockedChunkPath(asset.id, index, asset.build), sw.location.origin),
		{
			redirect: "error",
			signal,
		},
	);
	if (!response.ok) throw new Error("Locked chunk download failed");
	const bytes = await response.arrayBuffer();
	const length = Math.min(
		LOCKED_CHUNK_BYTES,
		asset.size - index * LOCKED_CHUNK_BYTES,
	);
	if (bytes.byteLength !== LOCKED_CHUNK_IV_BYTES + length + 16)
		throw new Error("Invalid locked chunk length");
	const plain = await crypto.subtle.decrypt(
		{
			name: "AES-GCM",
			iv: bytes.slice(0, LOCKED_CHUNK_IV_BYTES),
			additionalData: lockedChunkContext(asset.id, index),
		},
		key,
		bytes.slice(LOCKED_CHUNK_IV_BYTES),
	);
	return new Uint8Array(plain);
}

function responseBody(
	asset: LockedAsset,
	key: CryptoKey,
	range: ByteRange,
): ReadableStream<Uint8Array> {
	const abort = new AbortController();
	let offset = range.start;
	return new ReadableStream({
		async pull(controller) {
			if (offset > range.end) {
				controller.close();
				return;
			}
			const index = Math.floor(offset / LOCKED_CHUNK_BYTES);
			const start = offset % LOCKED_CHUNK_BYTES;
			const part = await decryptedChunk(asset, key, index, abort.signal);
			const count = Math.min(part.length - start, range.end + 1 - offset);
			controller.enqueue(part.subarray(start, start + count));
			offset += count;
			if (offset > range.end) controller.close();
		},
		cancel: () => abort.abort(),
	});
}

const resourcePath = /^([a-f\d-]{36})\/([a-f\d]{32})$/;
const noStore = {
	"Cache-Control": "no-store",
	"X-Content-Type-Options": "nosniff",
};

export async function serveLockedAsset(
	event: FetchEvent,
	url: URL,
): Promise<Response> {
	const missing = (): Response =>
		new Response(null, { status: 404, headers: noStore });
	const match = resourcePath.exec(
		url.pathname.slice(LOCKED_RESOURCE_ROUTE.length),
	);
	if (!match || !event.clientId) return missing();

	const client = await sw.clients.get(event.clientId);
	if (
		client?.type !== "window" ||
		new URL(client.url).origin !== sw.location.origin
	)
		return missing();
	const asset = await askClient(client, match[1], match[2]);
	if (
		!asset ||
		asset.id !== match[2] ||
		!Number.isSafeInteger(asset.size) ||
		asset.size < 0
	)
		return missing();

	const request = event.request;
	const destination = String(request.destination);
	const image = asset.type.startsWith("image/");
	const media = /^(?:audio|video)\//.test(asset.type);
	const shown =
		(destination === "image" && image) ||
		((destination === "audio" || destination === "video") && media) ||
		(destination === "track" && asset.type === "text/vtt");
	// Following a plain link (no `download` attribute) to an inline-safe type
	// opens it in the browser instead of saving it. Unsafe or opaque types keep
	// falling through to the attachment branch below.
	const open =
		!shown &&
		request.mode === "navigate" &&
		!asset.download &&
		isLockedInlineType(asset.type);
	const download =
		!open &&
		(asset.download ||
			(!shown && (request.mode === "navigate" || !destination)));
	if (!shown && !download && !open) return missing();

	const requested = request.headers.get("range");
	const range = requested
		? lockedByteRange(requested, asset.size)
		: { start: 0, end: asset.size - 1 };
	const headers = new Headers({ ...noStore, "Accept-Ranges": "bytes" });
	if (!range) {
		headers.set("Content-Range", `bytes */${asset.size}`);
		return new Response(null, { status: 416, headers });
	}
	if (requested)
		headers.set(
			"Content-Range",
			`bytes ${range.start}-${range.end}/${asset.size}`,
		);
	headers.set("Content-Length", String(range.end - range.start + 1));
	headers.set(
		"Content-Type",
		download
			? "application/octet-stream"
			: asset.type.startsWith("text/")
				? `${asset.type}; charset=utf-8`
				: asset.type,
	);
	if (download) {
		const filename = encodeURIComponent(asset.name).replace(
			/['()*]/g,
			(char) => `%${char.charCodeAt(0).toString(16)}`,
		);
		headers.set(
			"Content-Disposition",
			`attachment; filename*=UTF-8''${filename}`,
		);
	}
	const status = requested ? 206 : 200;
	if (request.method === "HEAD" || !asset.size)
		return new Response(null, { status, headers });
	const key = await crypto.subtle.importKey(
		"raw",
		Uint8Array.from(atob(asset.key), (char) => char.charCodeAt(0)),
		"AES-GCM",
		false,
		["decrypt"],
	);
	return new Response(responseBody(asset, key, range), { status, headers });
}
