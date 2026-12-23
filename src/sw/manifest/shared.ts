/// <reference lib="webworker" />
/* ==========================================================================
 * manifest/shared.ts —— 清单模块的共享纯工具：scope 匹配、桶比较、缓存扫描与失效
 *
 * 被 lookup / refresh / sync / fill 复用，不依赖上层模块，保持依赖图无环。
 * ========================================================================== */

import type { Manifest, ManifestEntry } from "../config";
import { absUrl, getCache, memDel } from "../core";
import { clearSatisfied, isSatisfied } from "./store";

/** key 是否落在 scope 内（前缀匹配；scope === "/" 覆盖全站） */
export function scopeMatches(scope: string, key: string): boolean {
	return key === scope || key.startsWith(scope);
}

/** 比较两份清单的单条 pragma 是否完全一致 */
export function samePragmas(
	a: ManifestEntry["pragmas"],
	b: ManifestEntry["pragmas"],
): boolean {
	return (
		a.nocache === b.nocache &&
		a.noprefetch === b.noprefetch &&
		a.permanent === b.permanent &&
		a.ttl === b.ttl &&
		a.status === b.status &&
		a.group === b.group &&
		a.groupTrigger === b.groupTrigger &&
		a.manifest === b.manifest &&
		a.manifestScope === b.manifestScope &&
		a.metaMode === b.metaMode &&
		a.metaBase === b.metaBase
	);
}

/** 比较两个清单桶内容（key / hash / pragma）是否一致 */
export function sameManifest(
	a: Manifest | undefined,
	b: Manifest | undefined,
): boolean {
	if (a === b) return true;
	if (!a || !b) return false;
	const ak = Object.keys(a);
	const bk = Object.keys(b);
	if (ak.length !== bk.length) return false;
	for (const k of ak) {
		const ea = a[k];
		const eb = b[k];
		if (!eb || ea.hash !== eb.hash) return false;
		if (!samePragmas(ea.pragmas, eb.pragmas)) return false;
	}
	return true;
}

/** 会被写进缓存 / 视为入口文件的路径判定 */
export const isEntryFile = (p: string): boolean =>
	p === "/" || p.endsWith("/") || /\.(html?|js|mjs|css)$/i.test(p);

/** 当前缓存中的全部请求 URL */
export async function cachedKeySet(): Promise<Set<string>> {
	const cache = await getCache();
	const keys = await cache.keys();
	const s = new Set<string>();
	for (const r of keys) s.add(r.url);
	return s;
}

/**
 * noprefetch 条目不预下载，但前台按需请求过就会落盘（见 handleSameOrigin）。
 * 这类条目 hash 变化后必须失效旧缓存，否则 Cache First 会一直吐旧内容；
 * 但从未下载过的条目不需要处理，也不能因此误报更新。
 */
export async function staleCachedNoPrefetch(
	next: Manifest,
	prev: Manifest | undefined,
	cached: Set<string>,
): Promise<string[]> {
	return Object.keys(next).filter((k) => {
		const p = next[k].pragmas;
		if (!p.noprefetch || p.nocache || p.manifest) return false;
		const old = prev?.[k];
		if (!old || old.hash === next[k].hash) return false;
		return cached.has(absUrl(k)) || isSatisfied(k);
	});
}

/** 失效已缓存的 noprefetch 条目：下次请求自然走网络拿新版本。 */
export async function invalidateCached(keys: string[]): Promise<void> {
	if (!keys.length) return;
	const cache = await getCache();
	await Promise.all(
		keys.map(async (k) => {
			const url = absUrl(k);
			await cache.delete(url).catch(() => false);
			memDel(url);
		}),
	);
	clearSatisfied(keys);
}
