/// <reference lib="webworker" />
/* ==========================================================================
 * manifest/index.ts —— 清单模块门面：查询、下载、group 预取、scope 刷新、同步
 *
 * 行格式与多清单语义见 ./parse.ts；分桶存储与记账见 ./store.ts；
 * 旧资源宽限期见 ./graveyard.ts。
 *
 * 多清单模式（config.MANIFEST_URLS）：
 *   每项可为字符串（= 主清单，scope "/"）或
 *   { url, scope, primary, update, interval, ttl } 描述对象。
 *   - 主清单（primary）：每次同步 all-or-nothing 拉取，任一失败整体失败
 *   - 非主清单按 update 模式独立刷新：
 *       always     —— 每次同步都拉（失败不阻塞主清单）
 *       periodic   —— 距上次拉取超过 interval 后随同步拉
 *       on-request —— scope 被请求且 ttl 超时 → 后台拉（不随 sync）
 *       on-primary —— 主清单发生更新且 ttl 超时 → 随同步拉
 *   - 容器托管：清单文件被其它清单以真实 hash 登记 → 自身 update 配置失效，
 *     刷新由容器清单的 hash 变化驱动（重拉本体 + 内部更新检查）
 *   - 合并语义：按数组顺序合并各清单的条目桶，后者覆盖前者同名 key；
 *     每份清单的条目独立存储（bucket），刷新互不干扰。
 *   - manifestOnly 的 404 判定按 scope 独立：覆盖某路径的清单没全部下载过
 *     → 该路径放行回源（相当于 excludePath），已就绪的 scope 不受影响。
 * ========================================================================== */

import { tryFetchFromCdn } from "../cdn";
import type { Manifest, ManifestEntry, ManifestSpec } from "../config";
import {
	BACKGROUND_LIMIT,
	GROUP_PREFETCH_COOLDOWN_MS,
	GROUP_PREFETCH_PRIORITY,
	MANIFEST_ONLY_INDEX_FILES,
	MANIFEST_ONLY_RESOLVE_DIRECTORY_INDEX,
	MANIFEST_ONLY_TRY_HTML_EXTENSION,
	MANIFEST_SCOPE_TRIGGER_COOLDOWN_MS,
	MATCH_IGNORE_VARY,
	MEMORY_MAX_ENTRY_BYTES,
	MEMORY_WARM_MAX_BYTES,
	MEMORY_WARM_ON_INSTALL,
	NETWORK_TIMEOUT_MS,
	P,
	PRECACHE_ENTRY_PRIORITY,
	PRECACHE_REPORT_PROGRESS,
	PRECACHE_REST_PRIORITY,
	PRECACHE_WARM_PATHS,
	pOf,
	QUEUE_TIMEOUT_MS,
	REALTIME_LIMIT,
} from "../config";
import {
	absUrl,
	broadcast,
	getCache,
	manifestKeyOf,
	manifestPathOf,
	memDel,
	memGet,
	memSet,
	ORIGIN,
	safeHeaders,
	yieldTick,
} from "../core";
import {
	cacheModeFor,
	fetchWithTimeout,
	isReachable,
	markNetFail,
	markNetOk,
	scheduler,
} from "../net";
import { prefs } from "../prefs";
import { deferRemoval, purgeRemoved } from "./graveyard";
import { parseManifest } from "./parse";
import {
	getDynamicManifestSpecs,
	getHardcodedManifestSpecs,
	getManifestSpecs,
	syncDynamicSpecs,
} from "./registry";
import {
	bucketIdOf,
	clearSatisfied,
	containerHashOf,
	containerSignatureOf,
	delegatedSpecIds,
	fetchAllSpecBuckets,
	fetchManifestText,
	getManifestMemory,
	getSourceSet,
	isSatisfied,
	loadStoredManifest,
	loadStoredSet,
	mergeBuckets,
	noteSatisfied,
	onManifestChange,
	type SourceSet,
	saveSet,
	saveStampsOnly,
} from "./store";

/* ---------------- 门面 re-export：消费方 import 路径保持不变 ---------------- */

export { isDeferredRemoved } from "./graveyard";
export { EMPTY_PRAGMAS, parseManifest, serializeManifest } from "./parse";
export { getManifestSpecs } from "./registry";
export {
	clearSatisfied,
	loadStoredManifest,
	noteSatisfied,
	onManifestChange,
} from "./store";

/* ============================ 查询 ============================ */

let ensuring: Promise<Manifest> | null = null;

/** 清单未就位时（SW 刚装上就被用来处理 404）补拉一次（全部清单，逐份容错） */
export async function ensureManifest(): Promise<Manifest> {
	const m = await loadStoredManifest();
	if (Object.keys(m).length) return m;
	if (!isReachable(ORIGIN)) return m; // 本源不可达 → 别浪费一次注定失败的请求
	if (ensuring) return ensuring;
	ensuring = (async () => {
		try {
			const buckets = await fetchAllSpecBuckets();
			markNetOk();
			const set: SourceSet = {
				buckets,
				stamps: Object.create(null),
			};
			const now = Date.now();
			for (const bid of Object.keys(buckets)) set.stamps[bid] = now;
			await saveSet(set);
			return getManifestMemory() as Manifest;
		} catch {
			markNetFail(ORIGIN);
			return loadStoredManifest();
		} finally {
			ensuring = null;
		}
	})();
	return ensuring;
}

/**
 * 请求路径专用的非阻塞版本：清单未就位时立刻返回空清单（调用方按 failOpen
 * 直接透传），同时在后台补拉清单。请求不为清单拉取等待；透传的回源由
 * handleSameOrigin 强制 cache:'no-cache' 绕过 HTTP 缓存，保证写入的副本最新。
 */
export async function ensureManifestNonBlocking(): Promise<Manifest> {
	const m = await loadStoredManifest();
	if (Object.keys(m).length) return m;
	void ensureManifest().catch(() => undefined);
	return m;
}

/** 清单是否已就位（failOpen 透传窗口的判定） */
export function isManifestReady(): boolean {
	const m = getManifestMemory();
	return !!m && Object.keys(m).length > 0;
}

/** 按请求 URL 查清单条目；先精确（含 search），再退到纯路径 */
export async function entryForUrl(href: string): Promise<ManifestEntry | null> {
	const m = await ensureManifestNonBlocking();
	const exact = manifestKeyOf(href);
	if (Object.hasOwn(m, exact)) return m[exact];
	const path = manifestPathOf(href);
	if (Object.hasOwn(m, path)) return m[path];
	return null;
}

/** 目录 URL 规范化后的候选 key：/about/ 与 /about → /about/index.html 等 */
export function directoryCandidates(key: string): string[] {
	if (!MANIFEST_ONLY_RESOLVE_DIRECTORY_INDEX) return [];
	const out: string[] = [];
	const push = (k: string): void => {
		if (k && k !== key && out.indexOf(k) < 0) out.push(k);
	};
	// 末段带扩展名的路径（/a.css）不是目录，不做目录规范化
	const lastSeg = key.slice(key.lastIndexOf("/") + 1);
	const looksLikeFile = lastSeg.indexOf(".") > 0;

	if (key.endsWith("/")) {
		for (const f of MANIFEST_ONLY_INDEX_FILES) push(key + f);
	} else if (!looksLikeFile) {
		for (const f of MANIFEST_ONLY_INDEX_FILES) push(`${key}/${f}`);
		if (MANIFEST_ONLY_TRY_HTML_EXTENSION) push(`${key}.html`);
	}
	return out;
}

export interface LookupResult {
	/**
	 * 「不能判 404」：
	 *  - 合并清单整体为空（未加载），或
	 *  - 该 scope 尚未就绪 —— 覆盖此 key 的清单还没全部下载过（各 scope 的
	 *    状态互不影响：A scope 没就绪不会把 B scope 的未登记路径放行）。
	 * 调用方（manifestOnly）应放行回源。
	 */
	empty: boolean;
	/** 命中的条目；null 表示确实没登记 */
	entry: ManifestEntry | null;
	/** 命中的 key（可能与传入的 key 不同，如目录规范化） */
	key: string | null;
}

/** key 是否落在 scope 内（前缀匹配；scope === "/" 覆盖全站） */
function scopeMatches(scope: string, key: string): boolean {
	return key === scope || key.startsWith(scope);
}

/** 覆盖该 key 的全部清单 spec */
function specsForScope(key: string): ManifestSpec[] {
	return getManifestSpecs().filter((s) => scopeMatches(s.scope, key));
}

/**
 * 查清单，含目录 URL 规范化。
 *
 * 为什么必须规范化：静态站生成器的清单里是 `/about/index.html`，
 * 而用户访问的是 `/about/` 或 `/about`。不规范化会把整个站点的目录 URL 全判成 404。
 *
 * empty（404 判定的放行条件）按 scope 独立判定：
 * 覆盖此 key 的清单中任何一份还没下载过 → empty=true（该 scope 相当于
 * 配置了 excludePath），已就绪的其它 scope 不受影响。
 */
export async function manifestLookup(key: string): Promise<LookupResult> {
	const m = await ensureManifestNonBlocking();
	if (!m || !Object.keys(m).length)
		return { empty: true, entry: null, key: null };
	if (Object.hasOwn(m, key)) return { empty: false, entry: m[key], key };
	for (const c of directoryCandidates(key)) {
		if (Object.hasOwn(m, c)) return { empty: false, entry: m[c], key: c };
	}
	// 未命中 → 仅当该 scope 的全部清单都已下载过，才允许判 404
	const set = await loadStoredSet();
	const ready = specsForScope(key).every((s) =>
		Object.hasOwn(set.buckets, bucketIdOf(s)),
	);
	return { empty: !ready, entry: null, key: null };
}

/** 按清单 key 查条目（同步版本，要求清单已在内存） */
export function entryFor(key: string): ManifestEntry | null {
	const m = getManifestMemory();
	if (!m) return null;
	if (Object.hasOwn(m, key)) return m[key];
	return null;
}

/* ============================ 下载 ============================ */

export interface DownloadResult {
	done: string[];
}

export interface DownloadOpts {
	/**
	 * 需要绕过浏览器 HTTP 缓存强制重新下载的清单 key 集合。
	 * hash 已变化的文件必须用 cache:'reload' 拉取 —— 默认策略下浏览器 HTTP 缓存
	 * （GH Pages 对 HTML 有 max-age）可能直接返回旧 body，导致「清单说变了、
	 * 实际下到的还是旧的」，更新永远落不了地。
	 */
	bustKeys?: Set<string>;
	/**
	 * 允许下载 noprefetch 条目 —— 仅 group 联动预取使用。
	 * 组内成员之所以标 noprefetch，是不想被 install/sync 全量预下载；
	 * 一旦同组资源被真实请求，就说明用户正在消费这组内容，此时补齐是划算的。
	 * nocache 条目始终跳过：它们按约定永不落盘。
	 */
	allowNoPrefetch?: boolean;
}

/**
 * 批量下载并写入缓存。
 * 单个失败不影响整体（下次 sync 重试）；跳过已缓存 / 已记账 / 标记 nocache 的项。
 */
/**
 * 正在下载中的清单 key → 下载 promise。
 * 后台批量预取与前台触发的 sync 可能覆盖同一批文件，这里做在途去重：
 * 后来的批次等前一个下载结果，而不是再发一次请求。
 */
const activeDownloads = new Map<string, Promise<void>>();

export async function downloadIntoCache(
	urls: string[],
	priority: number,
	onProgress?: (done: number, total: number) => void,
	opts: DownloadOpts = {},
): Promise<string[]> {
	const cache = await getCache();
	const done: string[] = [];
	const total = urls.length;
	const queueTimeout = priority >= P.LOW ? QUEUE_TIMEOUT_MS : 0;

	/**
	 * 关键：绝不能把整批 URL 一次性同步塞进调度队列。
	 * 批量预取往往成百上千项，一次性 map + scheduler.add 会在 SW 单线程上
	 * 同步跑很久（入队、排序、给每项挂超时 timer），期间 fetch 事件得不到
	 * 处理，前台请求就被「卡住」了。改为有界 worker 池：任意时刻只有
	 * concurrency 个任务在队列里，每完成一项就 await 让出事件循环。
	 */
	const concurrency = Math.max(
		1,
		Math.min(
			urls.length,
			priority >= P.LOW ? BACKGROUND_LIMIT : REALTIME_LIMIT,
		),
	);
	let next = 0;
	let finished = 0;

	const runOne = async (url: string): Promise<void> => {
		const key = manifestPathOf(url);
		// 已记账 = 前台请求刚下载过，别再拉一次
		if (isSatisfied(key)) {
			done.push(url);
			return;
		}
		const e = entryFor(key);
		if (
			e &&
			(e.pragmas.nocache ||
				e.pragmas.manifest ||
				(e.pragmas.noprefetch && !opts.allowNoPrefetch))
		)
			return;
		// 同一文件已在别的批次里下载：等它结束，成功则直接算完成
		const busy = activeDownloads.get(key);
		if (busy) {
			await busy.catch(() => undefined);
			if (isSatisfied(key)) {
				done.push(url);
				return;
			}
		}
		const bust = opts.bustKeys ? opts.bustKeys.has(key) : false;
		const job = (async () => {
			const init: RequestInit = {
				cache: bust ? "reload" : cacheModeFor("normal"),
			};
			const res =
				(await tryFetchFromCdn(new URL(url), undefined, (target) =>
					fetchWithTimeout(target, NETWORK_TIMEOUT_MS, {
						...init,
						mode: "cors",
						credentials: "omit",
					}),
				)) || (await fetchWithTimeout(url, NETWORK_TIMEOUT_MS, init));
			if (!res?.ok) throw new Error(`bad ${res?.status}`);
			// 直接消费响应体，不做 clone：clone 会 tee 出两条流，
			// 未读取的那条会在内存里堆积并拖住连接复用
			await cache.put(url, res);
			// 关键修复：同步覆盖磁盘缓存后，立即丢弃内存 LRU 里的旧副本。
			// cacheMatch 先查内存，不失效的话 SW 进程存活期内会一直吐旧内容。
			memDel(url);
			noteSatisfied(key);
		})();
		activeDownloads.set(key, job);
		try {
			await job;
			done.push(url);
		} finally {
			if (activeDownloads.get(key) === job) activeDownloads.delete(key);
		}
	};

	const worker = async (): Promise<void> => {
		while (next < urls.length) {
			const url = urls[next++];
			try {
				await scheduler.add(priority, () => runOne(url), queueTimeout);
			} catch {
				/* 单项失败不影响整体，下次 sync 重试 */
			}
			finished++;
			if (onProgress) onProgress(finished, total);
			// 让出事件循环：给排队的 fetch 事件（前台请求）插队执行的机会
			await yieldTick();
		}
	};

	await Promise.all(Array.from({ length: concurrency }, () => worker()));
	return done;
}

/* ============================ group 联动预取 ============================ */
/**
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
 */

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

/* ============================ scope 条件触发刷新（on-request） ============================ */
/**
 * 语义（对应清单 spec 的 update:"on-request" + scope + ttl）：
 *
 *   scope 内任意请求到达时，若该清单距上次成功拉取已超过 ttl，
 *   就在后台独立刷新这一份清单 —— 不等待、不参与响应链，绝不阻塞前台。
 *
 * 关键约束：
 *   1) 用 waitUntil 托管延长 SW 生命周期（调用方传入 FetchEvent.waitUntil）；
 *   2) 并发去重 + 触发冷却，scope 内高频请求不会反复拉清单；
 *   3) 只更新自己的桶：其它 scope 的清单与合并视图的其余部分原样保留。
 */

const scopeRunning = new Set<string>();
const scopeLastTrigger = new Map<string, number>();

/** 比较两份清单的单条 pragma 是否完全一致 */
function samePragmas(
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
function sameManifest(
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

/**
 * noprefetch 条目不预下载，但前台按需请求过就会落盘（见 handleSameOrigin）。
 * 这类条目 hash 变化后必须失效旧缓存，否则 Cache First 会一直吐旧内容；
 * 但从未下载过的条目不需要处理，也不能因此误报更新。
 */
async function staleCachedNoPrefetch(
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
async function invalidateCached(keys: string[]): Promise<void> {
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

/**
 * 独立刷新一份清单：拉取 → 只替换自己的桶 → 重融合并视图。
 * 返回桶内容是否发生变化；失败时抛错（由调用方吞掉）。
 */
async function refreshSpecBucket(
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

/* ============================ 同步 ============================ */

export const isEntryFile = (p: string): boolean =>
	p === "/" || p.endsWith("/") || /\.(html?|js|mjs|css)$/i.test(p);

async function cachedKeySet(): Promise<Set<string>> {
	const cache = await getCache();
	const keys = await cache.keys();
	const s = new Set<string>();
	for (const r of keys) s.add(r.url);
	return s;
}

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

/* ============================ 补漏 / 内存预热 ============================ */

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
