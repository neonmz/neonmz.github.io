import { url } from "@utils/url-utils";

/** Client-safe helpers: no astro:content import, so Svelte can bundle them. */

export function isLockedAlgorithm(algorithm: string | undefined): boolean {
	return (
		typeof algorithm === "string" &&
		algorithm.trim().length > 0 &&
		algorithm.trim().toLowerCase() !== "none"
	);
}

/** Random id of the current build, injected by vite.define from .build-cache/build-id.json. */
export const lockedBuildId: string =
	typeof __LOCKED_BUILD_ID__ === "string" ? __LOCKED_BUILD_ID__ : "";

/**
 * Build-scoped payload URL: `/locked/<buildId>/<hash>.json`.
 *
 * GitHub Pages serves static files with `Cache-Control: max-age=600`, so a new
 * build can otherwise read the previous build's payload from the HTTP cache
 * even though the Service Worker is bypassed. Putting the build id in the path
 * (instead of a query string) guarantees a brand-new URL per build even for
 * caches/CDNs that ignore queries. Browser HTTP caching is therefore safe to
 * leave enabled (and payloads never need `no-store`).
 */
export function lockedPayloadUrl(hash: string): string {
	if (lockedBuildId) return url(`/locked/${lockedBuildId}/${hash}.json`);
	return url(`/locked/${hash}.json`);
}
