/// <reference lib="webworker" />
/* ==========================================================================
 * manifest/graveyard.ts —— 旧资源宽限期
 *
 * 清单移除的资源不立即删除：还在缓存的旧 HTML 引用着它们，立刻删会让旧页面
 * 变成「HTML 还在、JS/CSS 全 404」的死页 —— 页面 JS 一死就没人再触发 sync，
 * 更新彻底停摆（死亡螺旋）。先进宽限期名单，到期后的下一次 sync 再真正删除；
 * 宽限期内这些资源继续由缓存伺服（manifestOnly 的 orphan 通道）。
 * ========================================================================== */

import { REMOVED_KEY, REMOVED_TTL_MS } from "../config";
import { absUrl, getCache, memDel, metaGetJSON, metaPutJSON } from "../core";

interface GraveyardEntry {
	url: string;
	ts: number;
}

let graveyardCache: GraveyardEntry[] | null = null;

async function loadGraveyard(): Promise<GraveyardEntry[]> {
	if (graveyardCache) return graveyardCache;
	const v = await metaGetJSON<GraveyardEntry[]>(REMOVED_KEY);
	graveyardCache = Array.isArray(v) ? v : [];
	return graveyardCache;
}

async function saveGraveyard(list: GraveyardEntry[]): Promise<void> {
	graveyardCache = list;
	await metaPutJSON(REMOVED_KEY, list);
}

/** 每次 sync 开头调用：把宽限期已到的旧资源真正删掉 */
export async function purgeRemoved(): Promise<void> {
	const list = await loadGraveyard();
	if (!list.length) return;
	const now = Date.now();
	const keep: GraveyardEntry[] = [];
	const cache = await getCache();
	let changed = false;
	for (const e of list) {
		if (now - e.ts >= REMOVED_TTL_MS) {
			await cache.delete(e.url).catch(() => false);
			memDel(e.url);
			changed = true;
		} else {
			keep.push(e);
		}
	}
	if (changed) await saveGraveyard(keep);
}

/** 新移除的条目进入宽限期 */
export async function deferRemoval(keys: string[]): Promise<void> {
	const list = await loadGraveyard();
	const known = new Set(list.map((e) => e.url));
	const now = Date.now();
	let changed = false;
	for (const k of keys) {
		const url = absUrl(k);
		if (!known.has(url)) {
			list.push({ url, ts: now });
			changed = true;
		}
	}
	if (changed) await saveGraveyard(list);
}

/** 该 key 是否处于宽限期（清单已不登记、但老 HTML 仍引用的旧资源） */
export async function isDeferredRemoved(key: string): Promise<boolean> {
	const list = await loadGraveyard();
	return list.some((e) => e.url === absUrl(key));
}
