/// <reference lib="webworker" />
/* ==========================================================================
 * manifest/group.ts —— 清单 group 联动预取（后台额度，绝不阻塞前台）
 *
 * 语义（对应清单里的 `group=<名>` pragma，仅 noprefetch 条目有效）：
 *
 *   组内任意一项被请求时（缓存命中或回源都算），后台把组内其余条目补齐。
 *
 * 关键约束 —— 绝不阻塞前台：
 *   1) 补齐任务一律以 GROUP_PREFETCH_PRIORITY（默认 IDLE，后台额度）入队，
 *      而前台请求走实时额度，两套额度分账（见 net.ts 的 PriorityScheduler）；
 *   2) 触发点放在响应已经返回之后（调用方用 waitUntil 托管），不参与
 *      respondWith 的等待链；
 *   3) 同一组有冷却窗口 + 并发去重，连续请求不会反复重扫清单。
 * ========================================================================== */

import {
	GROUP_PREFETCH_COOLDOWN_MS,
	GROUP_PREFETCH_PRIORITY,
	MATCH_IGNORE_VARY,
	pOf,
} from "../config";
import { absUrl, getCache, ORIGIN } from "../core";
import { isReachable } from "../net";
import { prefs } from "../prefs";
import { downloadIntoCache } from "./download";
import { entryFor } from "./lookup";
import { getManifestMemory, isSatisfied, onManifestChange } from "./store";

/** group 名 → 组内清单 key 列表（懒建，清单变化即作废） */
let groupIndex: Map<string, string[]> | null = null;

// 清单变化后作废分组索引（store.saveSet 通知监听者）
onManifestChange(() => {
	groupIndex = null;
});

/** 懒建 group 索引；清单未加载时不缓存空结果 */
function groupsNow(): Map<string, string[]> {
	if (groupIndex) return groupIndex;
	const idx = new Map<string, string[]>();
	const m = getManifestMemory();
	if (!m) return idx; // 清单还没就位：返回空表，但不落缓存
	for (const k of Object.keys(m)) {
		const g = m[k].pragmas.group;
		if (!g) continue;
		const arr = idx.get(g);
		if (arr) arr.push(k);
		else idx.set(g, [k]);
	}
	groupIndex = idx;
	return idx;
}

/** 同组预取的并发去重 */
const groupRunning = new Map<string, Promise<string[]>>();
/** 同组预取的触发冷却 */
const groupLastTrigger = new Map<string, number>();

/**
 * 补齐一个 group 里尚未落盘的成员。
 * 返回真正下载成功的 URL 列表；组不存在 / 只有一个成员时返回空数组。
 */
export function prefetchGroup(group: string): Promise<string[]> {
	if (!prefs.groupPrefetch || !group) return Promise.resolve([]);
	const running = groupRunning.get(group);
	if (running) return running;

	const job = (async (): Promise<string[]> => {
		const members = groupsNow().get(group);
		if (!members || members.length < 2) return [];
		if (!isReachable(ORIGIN)) return [];
		const cache = await getCache();
		const pending: string[] = [];
		for (const key of members) {
			const e = entryFor(key);
			// nocache / manifest：约定永不落盘，预取它没有任何意义
			if (!e || e.pragmas.nocache || e.pragmas.manifest) continue;
			// 前台请求已经下载过 / 已在缓存里 → 跳过
			if (isSatisfied(key)) continue;
			const url = absUrl(key);
			const hit = await cache
				.match(url, { ignoreVary: MATCH_IGNORE_VARY })
				.catch(() => undefined);
			if (hit) continue;
			pending.push(url);
		}
		if (!pending.length) return [];
		return downloadIntoCache(pending, pOf(GROUP_PREFETCH_PRIORITY), undefined, {
			allowNoPrefetch: true,
		});
	})().catch(() => [] as string[]);

	groupRunning.set(group, job);
	void job.finally(() => {
		if (groupRunning.get(group) === job) groupRunning.delete(group);
	});
	return job;
}

/**
 * 该组是否启用了「仅带标志成员触发」模式：
 * 组内只要有一个成员带 grouptrigger 标志，就只允许带标志的成员触发整组补齐；
 * 全组都没标志时保持默认行为（任意成员可触发）。
 */
function groupRequiresTriggerFlag(group: string): boolean {
	const members = groupsNow().get(group);
	if (!members) return false;
	const m = getManifestMemory();
	if (!m) return false;
	for (const k of members) {
		if (m[k]?.pragmas.groupTrigger) return true;
	}
	return false;
}

/**
 * 请求侧触发入口：带冷却的 fire-and-forget。
 *
 * `triggeredByFlag` 为本次请求条目的 grouptrigger 标志：若该组启用了
 * 标志触发模式（组内存在带标志的成员），未带标志的成员请求不触发整组补齐。
 *
 * `waitUntil` 由调用方传入（FetchEvent.waitUntil），用于延长 SW 生命周期，
 * 保证后台补齐不会被「响应返回后进程被回收」打断；它不参与响应等待。
 */
export function triggerGroupPrefetch(
	group: string | null | undefined,
	waitUntil?: (p: Promise<unknown>) => void,
	triggeredByFlag = false,
): void {
	if (!prefs.groupPrefetch || !group) return;
	// 组内存在带标志成员时，只有带标志的成员能触发整组补齐
	if (!triggeredByFlag && groupRequiresTriggerFlag(group)) return;
	const now = Date.now();
	const last = groupLastTrigger.get(group) || 0;
	if (now - last < GROUP_PREFETCH_COOLDOWN_MS) return;
	groupLastTrigger.set(group, now);
	const job = prefetchGroup(group);
	if (waitUntil) waitUntil(job);
	else void job;
}
