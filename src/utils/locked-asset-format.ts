export const LOCKED_CHUNK_BYTES: number = 1024 * 1024;
export const LOCKED_CHUNK_IV_BYTES: number = 12;
export const LOCKED_RESOURCE_ROUTE: string = "/_locked-resource/";
export const LOCKED_RESOURCE_MARKER: string = "/_locked-resource/@SESSION@/";
/** Single encrypted-output root: per-build dirs `<build>/<hash>.json|.bin` and chunks `<build>/<id>/<n>.bin`. */
export const LOCKED_DIRECTORY: string = "/locked/";

/**
 * MIME table shared by the sealer, the Service Worker and the `::resource`
 * plugin. Only these types get a real Content-Type; anything else is sealed as
 * an opaque attachment.
 */
export const LOCKED_MIME_TYPES: ReadonlyMap<string, string> = new Map(
	Object.entries({
		avif: "image/avif",
		bmp: "image/bmp",
		gif: "image/gif",
		ico: "image/x-icon",
		jpeg: "image/jpeg",
		jpg: "image/jpeg",
		png: "image/png",
		svg: "image/svg+xml",
		webp: "image/webp",
		apng: "image/apng",
		mp4: "video/mp4",
		m4v: "video/mp4",
		webm: "video/webm",
		ogv: "video/ogg",
		mov: "video/quicktime",
		mp3: "audio/mpeg",
		m4a: "audio/mp4",
		ogg: "audio/ogg",
		oga: "audio/ogg",
		opus: "audio/ogg",
		wav: "audio/wav",
		aac: "audio/aac",
		flac: "audio/flac",
		vtt: "text/vtt",
		txt: "text/plain",
		csv: "text/csv",
		json: "application/json",
		pdf: "application/pdf",
	}),
);

/** MIME type for a file name or a bare extension, if known. */
export function lockedMimeType(name: string): string | undefined {
	const dot: number = name.lastIndexOf(".");
	const ext: string = (dot >= 0 ? name.slice(dot + 1) : name).toLowerCase();
	return LOCKED_MIME_TYPES.get(ext);
}

/**
 * Whether the SW may serve this type inline when a reader follows a plain link.
 * SVG is excluded on purpose: it can carry script and would run same-origin.
 */
export function isLockedInlineType(type: string | undefined): boolean {
	return (
		typeof type === "string" &&
		/^(?:image\/(?!svg\+xml)|audio\/|video\/|text\/plain|text\/csv|application\/json|application\/pdf)/.test(
			type,
		)
	);
}

export interface LockedAsset {
	id: string;
	key: string;
	size: number;
	type: string;
	name: string;
	download: boolean;
	/** Build directory holding this asset's chunks; absent only on legacy descriptors. */
	build?: string;
}

export interface LockedDocument {
	html: string;
	assets: LockedAsset[];
}

/**
 * Build-scoped chunk path `/locked/<build>/<id>/<index>.bin`. Chunks are
 * encrypted with a fresh key on every build, so keeping them under the build
 * directory makes their URLs immutable and safe for browser HTTP caching.
 * Without `build` (legacy descriptor) falls back to the old flat directory.
 */
export function lockedChunkPath(
	id: string,
	index: number,
	build?: string,
): string {
	if (build) return `${LOCKED_DIRECTORY}${build}/${id}/${index}.bin`;
	return `${LOCKED_DIRECTORY}${id}/${index}.bin`;
}

export function lockedChunkContext(
	id: string,
	index: number,
): Uint8Array<ArrayBuffer> {
	return new TextEncoder().encode(`${id}:${index}`);
}
