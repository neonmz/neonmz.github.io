/// <reference lib="webworker" />
/* ==========================================================================
 * manifest/fill.ts —— 缓存补漏与内存 LRU 预热
 * ========================================================================== */

import {
	MATCH_IGNORE_VARY,
	MEMORY_MAX_ENTRY_BYTES,
	MEMORY_WARM_MAX_BYTES,
	MEMORY_WARM_ON_INSTALL,
	P,
	PRECACHE_WARM_PATHS,
} from "../config";
import {
	absUrl,
	getCache,
	memGet,
	memSet,
	safeHeaders,
	yieldTick,
} from "../core";
import { isReachable } from "../net";
import { prefs } from "../prefs";
import { downloadIntoCache } from "./download";
import { cachedKeySet } from "./shared";
import { isSatisfied, loadStoredManifest } from "./store";

/** 只补漏：清单里有但缓存缺失的文件 */
export async function fillMissing(): Promise<{ filled: string[] }> {
	if (!isReachable()) return { filled: [] };
	const m = await loadStoredManifest();
	const cached = await cachedKeySet();
	const missing = Object.keys(m).filter(
		(k) =>
			!m[k].pragmas.nocache &&
			!m[k].pragmas.noprefetch &&
			!m[k].pragmas.manifest &&
			!cached.has(absUrl(k)) &&
			!isSatisfied(k),
	);
	if (!missing.length) return { filled: [] };
	const filled = await downloadIntoCache(missing.map(absUrl), P.IDLE);
	return { filled };
}

export async function warmMemory(): Promise<{ warmed: number; bytes: number }> {
	if (!prefs.memoryCache || !MEMORY_WARM_ON_INSTALL)
		return { warmed: 0, bytes: 0 };
	const m = await loadStoredManifest();
	const cache = await getCache();
	let warmed = 0;
	let bytes = 0;
	let sinceYield = 0;
	for (const path of Object.keys(m)) {
		if (bytes > MEMORY_WARM_MAX_BYTES) break;
		if (
			m[path].pragmas.noprefetch ||
			m[path].pragmas.nocache ||
			m[path].pragmas.manifest
		)
			continue;
		if (!/\.(html?|js|mjs|css)$/i.test(path)) continue;
		if (
			PRECACHE_WARM_PATHS &&
			!PRECACHE_WARM_PATHS.some((p) => path.startsWith(p))
		)
			continue;
		const key = absUrl(path);
		if (memGet(key)) continue;
		const res = await cache
			.match(key, { ignoreVary: MATCH_IGNORE_VARY })
			.catch(() => undefined);
		if (!res) continue;
		const buf = await res.arrayBuffer().catch(() => null);
		if (!buf || buf.byteLength > MEMORY_MAX_ENTRY_BYTES) continue;
		memSet(key, {
			body: buf,
			status: res.status,
			statusText: res.statusText,
			headers: safeHeaders(res.headers),
			bytes: buf.byteLength,
			ts: Date.now(),
		});
		warmed++;
		bytes += buf.byteLength;
		// 每 8 个（或累计 1MB）让出一次，保证实时 fetch 能立刻被处理
		if (++sinceYield >= 8 || bytes > 1024 * 1024) {
			sinceYield = 0;
			await yieldTick();
		}
	}
	return { warmed, bytes };
}
