/**
 * Shared helpers for the `::resource` markdown directive.
 *
 * Imported by the remark plugin (bundled by esbuild through astro.config) and by
 * the postbuild steps (plain Node), so it must stay free of astro/i18n imports.
 */
import { createHash } from "node:crypto";
import { statSync } from "node:fs";
import { basename, isAbsolute, relative, resolve, sep } from "node:path";

/**
 * Public copies of post resources are emitted into Astro's own asset directory,
 * so the feature does not introduce another top-level URL prefix.
 */
export const RESOURCE_ASSET_DIRECTORY: string = "/_astro/";

/** Build record written by the postbuild copy step. */
export const RESOURCE_MANIFEST_PATH: string = ".astro/resource-manifest.json";

export const RESOURCE_MANIFEST_VERSION: number = 1;

export interface ResourceAssetEntry {
	/** dist-relative path of the copy, without a leading slash. */
	path: string;
	/** Project-root-relative source path. */
	file: string;
	size: number;
}

export interface ResourceManifest {
	version: number;
	resources: ResourceAssetEntry[];
}

const SIZE_UNITS: string[] = ["B", "KB", "MB", "GB", "TB"];

/** 0 → "0 B", 1536 → "1.5 KB", 10485760 → "10.0 MB". */
export function formatResourceSize(bytes: number): string {
	if (!Number.isFinite(bytes) || bytes < 0) return "";
	if (bytes < 1024) return `${Math.round(bytes)} B`;
	let value: number = bytes;
	let unit = 0;
	while (value >= 1024 && unit < SIZE_UNITS.length - 1) {
		value /= 1024;
		unit += 1;
	}
	return `${value >= 100 ? value.toFixed(0) : value.toFixed(1)} ${SIZE_UNITS[unit]}`;
}

/** "handbook.final.pdf" → "PDF"; extensionless or weird files → "". */
export function resourceTypeLabel(name: string): string {
	const dot: number = name.lastIndexOf(".");
	if (dot < 0 || dot === name.length - 1) return "";
	const ext: string = name
		.slice(dot + 1)
		.replace(/[^a-z\d]/gi, "")
		.toUpperCase();
	return ext.length > 0 && ext.length <= 5 ? ext : "";
}

/**
 * URL-safe, ASCII-only file name. The readable name still travels in the
 * `download` attribute, so non-ASCII names survive the round trip.
 */
export function resourceFileName(name: string, digest: string): string {
	const safe: string =
		name.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^[-.]+|[-.]+$/g, "") ||
		"file";
	const dot: number = safe.lastIndexOf(".");
	const stem: string = dot > 0 ? safe.slice(0, dot) : safe;
	const ext: string = dot > 0 ? safe.slice(dot) : "";
	return `${stem}.${digest}${ext}`;
}

export function resourceDigest(value: string): string {
	return createHash("sha256").update(value).digest("hex").slice(0, 12);
}

/**
 * Stable 32-hex id for an independently encrypted `::resource` declaration.
 * The rendered markdown is cached by Astro, so the id must depend only on the
 * markdown source, never on build-time secrets or random values.
 */
export function resourceLockId(
	postFile: string,
	src: string,
	occurrence: number,
): string {
	const key: string = `${postFile.split(sep).join("/")}\0${src}\0${occurrence}`;
	return createHash("sha256").update(key).digest("hex").slice(0, 32);
}

export function resourceFileSize(file: string): number | null {
	try {
		const stats = statSync(file);
		return stats.isFile() ? stats.size : null;
	} catch {
		return null;
	}
}

/** `src` without its query string or hash. */
export function resourceSourcePath(src: string): string {
	return src.split(/[?#]/, 1)[0];
}

/**
 * Resolve a relative `src` exactly like the remark plugin does: next to the
 * markdown file first, then from the owning content section root
 * (.build-cache/content/posts or .build-cache/content/changelog).
 */
export function resolveResourceFile(
	src: string,
	markdownDir: string | null,
	contentRoot: string,
): string | null {
	const clean: string = resourceSourcePath(src);
	for (const candidate of resourceCandidates(clean, markdownDir, contentRoot)) {
		if (resourceFileSize(candidate) !== null) return candidate;
	}
	return null;
}

export function resourceCandidates(
	clean: string,
	markdownDir: string | null,
	contentRoot: string,
): string[] {
	const all: string[] = [
		...(markdownDir ? [resolve(markdownDir, clean)] : []),
		resolve(contentRoot, clean),
	];
	return all.filter((candidate, index) => all.indexOf(candidate) === index);
}

/**
 * Public asset name for a source file.
 *
 * The digest is derived from the *path*, not the content: Astro caches rendered
 * markdown, so a content hash would leave already-built HTML pointing at a stale
 * file name as soon as the attachment changes without the post being edited.
 */
export function resourceAssetFor(
	file: string,
	rootDir: string,
): { url: string; path: string } {
	const rel: string = relative(rootDir, file);
	const key: string = (rel.startsWith("..") || isAbsolute(rel) ? file : rel)
		.split(sep)
		.join("/");
	const fileName: string = resourceFileName(
		basename(file),
		resourceDigest(key),
	);
	return {
		url: RESOURCE_ASSET_DIRECTORY + fileName,
		path: RESOURCE_ASSET_DIRECTORY.replace(/^\/+/, "") + fileName,
	};
}
