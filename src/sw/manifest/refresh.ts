/// <reference lib="webworker" />
/* ==========================================================================
 * manifest/refresh.ts —— 单桶刷新与 scope 条件触发刷新（on-request）
 *
 * 语义（对应清单 spec 的 update:"on-request" + scope + ttl）：
 *
 *   scope 内任意请求到达时，若该清单距上次成功拉取已超过 ttl，
 *   就在后台独立刷新这一份清单 —— 不等待、不参与响应链，绝不阻塞前台。
 *
 * 关键约束：
 *   1) 用 waitUntil 托管延长 SW 生命周期（调用方传入 FetchEvent.waitUntil）；
 *   2) 并发去重 + 触发冷却，scope 内高频请求不会反复拉清单；
 *   3) 只更新自己的桶：其它 scope 的清单与合并视图的其余部分原样保留。
 * ========================================================================== */

import type { ManifestSpec } from "../config";
import { MANIFEST_SCOPE_TRIGGER_COOLDOWN_MS } from "../config";
import { broadcast, ORIGIN } from "../core";
import { isReachable } from "../net";
import { prefs } from "../prefs";
import { deferRemoval } from "./graveyard";
import { parseManifest } from "./parse";
import { getManifestSpecs } from "./registry";
import {
	cachedKeySet,
	invalidateCached,
	isEntryFile,
	sameManifest,
	scopeMatches,
	staleCachedNoPrefetch,
} from "./shared";
import {
	bucketIdOf,
	containerHashOf,
	fetchManifestText,
	getSourceSet,
	loadStoredSet,
	saveSet,
} from "./store";

const scopeRunning = new Set<string>();
const scopeLastTrigger = new Map<string, number>();

/**
 * 独立刷新一份清单：拉取 → 只替换自己的桶 → 重融合并视图。
 * 返回桶内容是否发生变化；失败时抛错（由调用方吞掉）。
 */
export async function refreshSpecBucket(
	spec: ManifestSpec,
	options: { broadcast?: boolean; expectedHash?: string | null } = {},
): Promise<boolean> {
	const shouldBroadcast = options.broadcast !== false;
	const bid = bucketIdOf(spec);
	const text = await fetchManifestText(bid, options.expectedHash);
	const entries = parseManifest(text, bid, {
		mode: spec.metaMode,
		base: spec.metaBase,
	});
	const set = await loadStoredSet();
	const prev = set.buckets[bid];
	const changed = !sameManifest(prev, entries);
	const updated = Object.keys(entries).filter(
		(k) => !prev?.[k] || prev[k].hash !== entries[k].hash,
	);
	const removedKeys = prev ? Object.keys(prev).filter((k) => !entries[k]) : [];
	const stale = await staleCachedNoPrefetch(
		entries,
		prev,
		await cachedKeySet(),
	);
	await invalidateCached(stale);
	set.buckets[bid] = entries;
	set.stamps[bid] = Date.now();
	await saveSet(set);
	// 该清单移除的条目进宽限期（到期后的下一次 sync 真正删除）
	if (removedKeys.length) await deferRemoval(removedKeys);
	// 只有真正会下载落盘的条目算预更新；noprefetch 只在「之前下载过」时
	// 额外算一次更新提示（缓存已失效，下一次请求会拉新版本）。
	const downloadable = updated.filter((k) => {
		const pragmas = entries[k].pragmas;
		return !pragmas.nocache && !pragmas.noprefetch && !pragmas.manifest;
	});
	const announced = [...downloadable, ...stale];
	if (shouldBroadcast && announced.length) {
		broadcast({
			type: "sw:update",
			updated: announced,
			removed: removedKeys,
			hasEntryUpdate: announced.some(isEntryFile) || stale.length > 0,
			initial: false,
			manifest: spec.url,
		});
	}
	return changed;
}

/**
 * 请求侧触发入口：key 落在某个 update:"on-request" 清单的 scope 内、
 * 该清单 ttl 已超时且过了触发冷却时，后台刷新该清单。fire-and-forget。
 */
export function triggerScopeRefresh(
	key: string | null | undefined,
	waitUntil?: (p: Promise<unknown>) => void,
): void {
	if (!prefs.backgroundSync || !key) return;
	const spec = getManifestSpecs().find(
		(s) => s.update === "on-request" && scopeMatches(s.scope, key),
	);
	if (!spec) return;
	// 被容器清单以真实 hash 托管的清单：自身更新机制整体失效，
	// 刷新由容器清单的 hash 变化驱动（见 doSync 的 delegatedRefresh）
	const set = getSourceSet();
	if (set && containerHashOf(set.buckets, spec)) return;
	const bid = bucketIdOf(spec);
	const now = Date.now();
	// ttl 超时才刷新；从未拉过的桶不在这里拉（sync bootstrap 负责，避免离线时白拉）
	const stamp = set?.stamps[bid] || 0;
	if (!stamp || now - stamp < spec.ttl) return;
	if (!isReachable(ORIGIN)) return;
	// 触发冷却 + 并发去重
	const last = scopeLastTrigger.get(bid) || 0;
	if (now - last < MANIFEST_SCOPE_TRIGGER_COOLDOWN_MS) return;
	if (scopeRunning.has(bid)) return;
	scopeLastTrigger.set(bid, now);
	const job = refreshSpecBucket(spec)
		.catch(() => false)
		.finally(() => {
			scopeRunning.delete(bid);
		});
	scopeRunning.add(bid);
	if (waitUntil) waitUntil(job);
	else void job;
}
