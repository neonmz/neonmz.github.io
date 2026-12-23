/// <reference lib="webworker" />
/* ==========================================================================
 * manifest/sync.ts —— 同步编排：主清单 all-or-nothing、非主清单分模式刷新、
 * 动态清单递归发现、缓存 diff 与批量预下载
 * ========================================================================== */

import type { Manifest, ManifestSpec } from "../config";
import {
	P,
	PRECACHE_ENTRY_PRIORITY,
	PRECACHE_REPORT_PROGRESS,
	PRECACHE_REST_PRIORITY,
	pOf,
} from "../config";
import { absUrl, broadcast } from "../core";
import { markNetOk } from "../net";
import { downloadIntoCache } from "./download";
import { deferRemoval, purgeRemoved } from "./graveyard";
import { parseManifest } from "./parse";
import { refreshSpecBucket } from "./refresh";
import {
	getDynamicManifestSpecs,
	getHardcodedManifestSpecs,
	getManifestSpecs,
	syncDynamicSpecs,
} from "./registry";
import {
	cachedKeySet,
	invalidateCached,
	isEntryFile,
	sameManifest,
	staleCachedNoPrefetch,
} from "./shared";
import {
	bucketIdOf,
	clearSatisfied,
	containerHashOf,
	containerSignatureOf,
	delegatedSpecIds,
	fetchManifestText,
	getManifestMemory,
	isSatisfied,
	loadStoredSet,
	mergeBuckets,
	type SourceSet,
	saveSet,
	saveStampsOnly,
} from "./store";

type SyncMode = "install" | "background" | "manifest-only";
/** 语义强度：更强的请求会插到下一轮，优先于较弱的待办 */
const SYNC_MODE_RANK: Record<SyncMode, number> = {
	"manifest-only": 0,
	background: 1,
	install: 2,
};

function normalizeSyncMode(mode: string | undefined): SyncMode {
	return mode === "install" || mode === "manifest-only" ? mode : "background";
}

interface Deferred {
	promise: Promise<unknown>;
	resolve: (value: unknown) => void;
	reject: (reason?: unknown) => void;
}

interface PendingSync extends Deferred {
	mode: SyncMode;
}

function deferred(): Deferred {
	let resolve!: (value: unknown) => void;
	let reject!: (reason?: unknown) => void;
	const promise = new Promise<unknown>((res, rej) => {
		resolve = res;
		reject = rej;
	});
	return { promise, resolve, reject };
}

let syncing: { mode: SyncMode; promise: Promise<unknown> } | null = null;
let pendingSync: PendingSync | null = null;
/**
 * 当前进行中的 sync 的「清单已落盘」信号。
 * 前台只需要最新清单（如加密文章直链校验）时等它即可，
 * 不必跟着等后面的整批文件下载。
 */
let manifestReady: Promise<void> | null = null;
let resolveManifestReady: (() => void) | null = null;

function startSync(mode: SyncMode): Promise<unknown> {
	const promise = doSync({ mode })
		.catch((err) => {
			console.warn("[sw] sync failed", err);
			return null;
		})
		.finally(() => {
			resolveManifestReady?.();
			resolveManifestReady = null;
			manifestReady = null;
			syncing = null;
			// 语义上「插队」：更强的待办立刻占用下一轮，执行上仍串行，
			// 避免两个 doSync 同时写清单、记账和广播。
			const next = pendingSync;
			pendingSync = null;
			if (next) next.resolve(startSync(next.mode));
		});
	syncing = { mode, promise };
	return promise;
}

export function sync(options: { mode?: string } = {}): Promise<unknown> {
	const mode = normalizeSyncMode(options.mode);
	if (!syncing) return startSync(mode);
	// 当前轮已满足本次语义：直接复用（manifest-only 只关心清单落盘）
	if (SYNC_MODE_RANK[syncing.mode] >= SYNC_MODE_RANK[mode])
		return syncing.promise;
	// 当前轮不够强：登记待办；已有更强/同等待办时合并进去
	if (pendingSync && SYNC_MODE_RANK[pendingSync.mode] >= SYNC_MODE_RANK[mode])
		return pendingSync.promise;
	const next: PendingSync = { ...deferred(), mode };
	// 被顶替的较弱待办也并入这轮更强同步
	if (pendingSync) pendingSync.resolve(next.promise);
	pendingSync = next;
	return next.promise;
}

/**
 * 只等清单更新落盘（不等待随后的批量下载）。
 * 已有 sync 在跑时复用它的清单落盘信号；否则发起一次 manifest-only 同步。
 */
export async function syncManifestOnly(): Promise<void> {
	if (manifestReady) {
		await manifestReady;
		return;
	}
	await sync({ mode: "manifest-only" });
}

/**
 * 判定本次同步要拉取的「非主清单」集合。
 * 主清单永远参与（all-or-nothing），不在此列。
 * 容器托管的清单（delegated）被跳过：它们的刷新由容器清单 hash 变化驱动。
 */
function dueSecondarySpecs(
	set: SourceSet,
	now: number,
	primaryChanged: boolean,
	delegated: Set<string>,
): ManifestSpec[] {
	return getManifestSpecs().filter((spec) => {
		if (spec.primary) return false;
		const bid = bucketIdOf(spec);
		if (delegated.has(bid)) return false;
		// 桶缺失 = 从未拉过（首次安装 / 新增清单）→ 无论何种模式都必须拉，
		// 否则 manifestOnly 会把该 scope 下的路径全部判成 404。
		if (!Object.hasOwn(set.buckets, bid)) return true;
		switch (spec.update) {
			case "always":
				return true;
			case "periodic":
				return now - (set.stamps[bid] || 0) >= spec.interval;
			case "on-primary":
				// 主清单更新 且 自身 ttl 超时
				return primaryChanged && now - (set.stamps[bid] || 0) >= spec.ttl;
			case "on-request":
				// 请求侧触发，不随 sync
				return false;
			default:
				return false;
		}
	});
}

export async function doSync({
	mode = "background",
}: {
	mode?: string;
} = {}): Promise<{
	updated: string[];
	removed: string[];
}> {
	let resolveReady!: () => void;
	manifestReady = new Promise<void>((r) => {
		resolveReady = r;
	});
	resolveManifestReady = resolveReady;

	const set = await loadStoredSet();
	// 同步开始前旧桶的快照（用于判断容器 hash 是否变化）
	const baselineBuckets: Record<string, Manifest> = { ...set.buckets };
	const local = getManifestMemory() as Manifest;
	const now = Date.now();

	/**
	 * 首次同步（本地还没有任何清单）时 diff 结果等于全量，页面侧不能把它当成
	 * 「有新版本」—— 否则首次访问就会弹出更新提示。故随广播带上 initial 标记。
	 */
	const initial = Object.keys(local).length === 0;

	/* ---- 第一阶段：主清单 all-or-nothing 拉取（任一失败 → 整次 sync 失败，
	 *      保留旧清单：宁可停在旧版本，也不能拿半份清单去喂 manifestOnly） ---- */
	const primarySpecs = getHardcodedManifestSpecs().filter((s) => s.primary);
	const primaryIds = primarySpecs.map(bucketIdOf);
	const primaryTexts = await Promise.all(
		primaryIds.map((bid) => fetchManifestText(bid)),
	);
	markNetOk();

	const primaryBuckets: Record<string, Manifest> = Object.create(null);
	primarySpecs.forEach((spec, i) => {
		primaryBuckets[primaryIds[i]] = parseManifest(
			primaryTexts[i],
			primaryIds[i],
			{ mode: spec.metaMode, base: spec.metaBase },
		);
	});

	// 主清单是否发生更新（hash / pragma 变化、新增、移除或首次出现该桶）
	let primaryChanged = false;
	for (const bid of Object.keys(primaryBuckets)) {
		if (!sameManifest(set.buckets[bid], primaryBuckets[bid])) {
			primaryChanged = true;
			break;
		}
	}

	/* ---- 第二阶段：按各自 update 模式选定并拉取非主清单（互相独立，
	 *      单份失败只保留自己的旧桶，不阻塞主清单更新） ---- */
	// 容器托管判定基于「旧桶 + 新主清单桶」（容器通常是主清单）：
	// 被以真实 hash 登记的清单忽略自身 update 配置，走容器驱动刷新
	const mergedNow: Record<string, Manifest> = {
		...set.buckets,
		...primaryBuckets,
	};
	// 主清单里带 manifest pragma 的条目 → 动态注册为清单源
	const syncedNow = syncDynamicSpecs(mergedNow);
	for (const bid of syncedNow.removedBucketIds) delete mergedNow[bid];
	const delegatedIds = delegatedSpecIds(mergedNow);
	// 动态清单统一交给下面的动态循环处理（避免中间 saveSet 因主清单桶尚未落盘
	// 而误判 manifest pragma 条目消失），这里只处理硬编码清单
	const delegatedRefresh = getHardcodedManifestSpecs().filter((spec) => {
		const bid = bucketIdOf(spec);
		if (!delegatedIds.has(bid)) return false;
		// 容器里该清单文件的 hash 变化 / 首次托管 / 本地桶缺失 → 重拉本体
		if (!Object.hasOwn(set.buckets, bid)) return true;
		return (
			containerSignatureOf(mergedNow, spec) !==
			containerSignatureOf(set.buckets, spec)
		);
	});
	const dueSpecs = dueSecondarySpecs(set, now, primaryChanged, delegatedIds);
	const fetched = await Promise.all(
		dueSpecs.map(async (spec) => {
			const bid = bucketIdOf(spec);
			try {
				const m = parseManifest(await fetchManifestText(bid), bid, {
					mode: spec.metaMode,
					base: spec.metaBase,
				});
				return { bid, m };
			} catch (err) {
				console.warn(`[sw] manifest ${bid} refresh failed, keep old`, err);
				return null;
			}
		}),
	);
	// 容器驱动的清单更新：重拉清单本体并做内部更新检查。
	// 这里不单独广播：所有变更由下方合并 diff 后统一广播一次，避免一次 sync
	// 对每个容器清单各推一次 sw:update、随后末尾再推一次。
	const delegatedResults = await Promise.all(
		delegatedRefresh.map((spec) =>
			refreshSpecBucket(spec, {
				broadcast: false,
				expectedHash: containerHashOf(mergedNow, spec),
			}).catch(() => false),
		),
	);
	const delegatedChanged = delegatedResults.some(Boolean);

	/* ---- 第三阶段：装配新桶集合，产出合并视图 ---- */
	const buckets: Record<string, Manifest> = { ...set.buckets };
	const stamps: Record<string, number> = { ...set.stamps };
	let stampsDirty = false;
	// 是否有任何桶内容（含 pragma）相对同步前发生变化；否则可跳过整轮缓存扫描
	let manifestsChanged = primaryChanged || delegatedChanged;
	for (const bid of Object.keys(primaryBuckets)) {
		if (sameManifest(set.buckets[bid], primaryBuckets[bid])) continue;
		buckets[bid] = primaryBuckets[bid];
		stamps[bid] = now;
		stampsDirty = true;
	}
	for (const f of fetched) {
		if (!f) continue;
		if (!sameManifest(set.buckets[f.bid], f.m)) manifestsChanged = true;
		buckets[f.bid] = f.m;
		stamps[f.bid] = now;
		stampsDirty = true;
	}

	// 动态清单（manifest pragma）发现与拉取循环：
	//   - 新发现的动态清单桶缺失 → 拉取；
	//   - 带真实 hash 的条目由父清单条目 hash 变化驱动（对比 baseline），
	//     父 hash 不变则沿用已有桶，不额外请求；
	//   - 动态清单里若还有 manifest pragma，继续递归发现（限制深度防环）。
	const attempted = new Set<string>();
	for (const bid of primaryIds) attempted.add(bid);
	for (const f of fetched) if (f) attempted.add(f.bid);
	for (const spec of delegatedRefresh) attempted.add(bucketIdOf(spec));

	const MAX_MANIFEST_DEPTH = 16;
	for (let depth = 0; depth < MAX_MANIFEST_DEPTH; depth++) {
		const synced = syncDynamicSpecs(buckets);
		for (const bid of synced.removedBucketIds) {
			delete buckets[bid];
			delete stamps[bid];
			manifestsChanged = true;
			stampsDirty = true;
		}
		let fetchedDynamic = false;
		for (const spec of getDynamicManifestSpecs()) {
			const bid = bucketIdOf(spec);
			if (attempted.has(bid)) continue;
			attempted.add(bid);
			const hasBucket = Object.hasOwn(buckets, bid);
			const oldSignature = containerSignatureOf(baselineBuckets, spec);
			const newSignature = containerSignatureOf(buckets, spec);
			const newHash = containerHashOf(buckets, spec);
			if (hasBucket && newSignature === oldSignature) continue;
			try {
				const m = parseManifest(await fetchManifestText(bid, newHash), bid, {
					mode: spec.metaMode,
					base: spec.metaBase,
				});
				if (!hasBucket || !sameManifest(buckets[bid], m)) {
					manifestsChanged = true;
				}
				buckets[bid] = m;
				stamps[bid] = now;
				stampsDirty = true;
				fetchedDynamic = true;
			} catch (err) {
				console.warn(`[sw] manifest ${bid} refresh failed, keep old`, err);
			}
		}
		if (!fetchedDynamic && !synced.changed) break;
	}

	const remote = mergeBuckets({ buckets, stamps });
	// 清单内容完全没变（最常见的定时检查场景）：跳过缓存全量扫描与 diff。
	// 仍需落盘更新时间戳（如 periodic 清单到点重拉但内容未变），并清理宽限期。
	if (!manifestsChanged) {
		if (stampsDirty) await saveStampsOnly(set, stamps);
		resolveManifestReady?.();
		resolveManifestReady = null;
		await purgeRemoved();
		return { updated: [], removed: [] };
	}
	// 先把新清单落盘并放行等待者：清单本身已经是可用的最新版本，
	// 后面的批量下载失败也只是由下一次 sync 补齐，不该让前台干等。
	await saveSet({ buckets, stamps });
	resolveManifestReady?.();
	resolveManifestReady = null;
	const cached = await cachedKeySet();
	// 之前按需下载过的 noprefetch 条目：hash 变化时失效旧缓存，但不预下载。
	const staleNoPrefetch = await staleCachedNoPrefetch(remote, local, cached);
	await invalidateCached(staleNoPrefetch);

	// hash 变化（或新出现）的条目：必须绕过 HTTP 缓存重新下载
	const hashChanged = new Set(
		Object.keys(remote).filter((k) => {
			const prev = local[k];
			return !prev || prev.hash !== remote[k].hash;
		}),
	);
	// 透传窗口（failOpen）写入的副本无需专门验证：窗口期回源强制 cache:'no-cache'
	// （见 handleSameOrigin），写入即服务器校验过的最新内容；且本地清单为空时
	// 首次 sync 的 hashChanged = 全量，会绕过 HTTP 缓存把所有条目重新下载一遍。

	// diff：hash 变了、或清单里有但缓存里没有（且未被前台请求记账）
	const changedSet = new Set(
		Object.keys(remote).filter((k) => {
			if (hashChanged.has(k)) return true;
			return !cached.has(absUrl(k)) && !isSatisfied(k);
		}),
	);
	// hash 变化的条目绕过 HTTP 缓存强制重新下载
	const bustKeys = new Set(hashChanged);
	const removed = Object.keys(local).filter((k) => !(k in remote));

	// 旧资源不立即删除：见 graveyard.ts 的说明。先进宽限期名单，
	// 到期后的下一次 sync 再真正删除。
	await purgeRemoved();
	if (removed.length) await deferRemoval(removed);

	// manifest-only：只更新清单（用于「安装时不预取」），一个文件都不下载。
	// 清单本身仍要刷新，否则 manifestOnly 的 404 判定会停在旧版本。
	if (mode === "manifest-only") {
		return { updated: [], removed };
	}

	const changed = Array.from(changedSet).filter(
		(k) =>
			!remote[k].pragmas.nocache &&
			!remote[k].pragmas.noprefetch &&
			!remote[k].pragmas.manifest,
	);
	// hash 已变的项必须重新下载，清掉旧的「已下载」记账
	clearSatisfied(changed);
	const updated = [...changed, ...staleNoPrefetch];
	if (changed.length) {
		const entries = changed.filter(isEntryFile);
		const rest = changed.filter((k) => !isEntryFile(k));

		const entryPriority =
			mode === "background" ? P.LOW : pOf(PRECACHE_ENTRY_PRIORITY);
		const restPriority =
			mode === "background" ? P.IDLE : pOf(PRECACHE_REST_PRIORITY);

		let finished = 0;
		let lastProgressAt = 0;
		const total = changed.length;
		// 每个文件一次 broadcast = 一次 clients.matchAll；批量预取时按 200ms 节流。
		const onProgress =
			PRECACHE_REPORT_PROGRESS && mode !== "background"
				? () => {
						const done = ++finished;
						const now = Date.now();
						if (done === total || now - lastProgressAt >= 200) {
							lastProgressAt = now;
							broadcast({
								type: "sw:precache-progress",
								done,
								total,
								mode,
							});
						}
					}
				: undefined;

		await downloadIntoCache(entries.map(absUrl), entryPriority, onProgress, {
			bustKeys,
		});

		// install：只等入口文件（首屏不能被 install 拖住），其余丢后台慢慢下完
		if (mode === "install" && rest.length) {
			// 后台补下载不参与 install / sync 的等待链，否则任何 await sync
			// 的前台路径都会被整站预取堵住；进程被回收时下次 sync 自动补齐
			void downloadIntoCache(rest.map(absUrl), restPriority, onProgress, {
				bustKeys,
			})
				.then(() => {
					broadcast({ type: "sw:precache-done", total, mode: "rest" });
				})
				.catch(() => undefined);
			return { updated, removed };
		}

		await downloadIntoCache(rest.map(absUrl), restPriority, onProgress, {
			bustKeys,
		});
	}

	// nocache / 未下载过的 noprefetch 条目不入缓存，不能算更新，否则每次
	// sync 都会提示「有新版本」。已缓存过的 noprefetch 条目上面已失效，
	// 这里要和用户真正会下载的条目一起广播，避免内容悄悄变了却无提示。
	if (updated.length) {
		broadcast({
			type: "sw:update",
			updated,
			removed,
			hasEntryUpdate: updated.some(isEntryFile) || staleNoPrefetch.length > 0,
			initial,
		});
	}
	if (PRECACHE_REPORT_PROGRESS && mode !== "background") {
		broadcast({ type: "sw:precache-done", total: changed.length, mode });
	}
	return { updated, removed };
}
