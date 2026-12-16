/// <reference lib="webworker" />
/* ==========================================================================
 * maintenance.ts —— 缓存维护操作
 *
 * sw:clear 消息（控制面板）与 magic URL /_sw/clear 共用，从 messages.ts 抽出：
 * magic.ts 也要调用，而 messages.ts 的 sw:magic 通道会调 magic.ts，
 * 放在 messages.ts 会形成循环依赖。
 * ========================================================================== */

import { CACHE_NAME, META_CACHE_NAME } from "./config";
import { memClear, resetCacheHandles } from "./core";
import { ensureHeaderRules } from "./headers";
import { sync } from "./manifest";
import { ensurePrefs, persistPrefs, prefs } from "./prefs";

/** 清空全部缓存（内容 + meta + 内存 LRU）并重新同步；控制面板偏好刻意保留 */
export async function clearAllCaches(): Promise<void> {
	// 先确保偏好已读入，否则清掉 meta 缓存后会把默认值写回去
	await ensurePrefs();
	memClear(); // 内存 LRU 一并清空，否则 warmMemory 会误判「已预热」而保留旧字节
	await Promise.all([
		caches.delete(CACHE_NAME),
		caches.delete(META_CACHE_NAME),
	]);
	await resetCacheHandles();
	// meta 缓存被删了，把面板偏好重新落盘，避免清缓存把用户设置一起清掉
	await persistPrefs();
	await sync({
		mode: prefs.prefetchOnInstall ? "install" : "background",
	});
	await ensureHeaderRules();
}
