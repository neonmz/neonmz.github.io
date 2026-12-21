/// <reference lib="webworker" />
/* ==========================================================================
 * manifest/store.ts —— 清单的分桶存储与「已下载」记账（状态层）
 *
 * 多清单模式：每份清单（config.MANIFEST_SPECS）一个条目桶（bucket）+ 各自的
 * 「上次成功拉取」时间戳（stamps），持久化在 meta 缓存的 MANIFEST_KEY 下：
 *   { v: 2, buckets: { <绝对URL>: Manifest }, stamps: { <绝对URL>: ts } }
 * 查询用扁平合并视图（manifestMemory）按配置顺序合并（后者覆盖前者）。
 * v1 旧格式（整体清单）自动挂到 legacy 桶，spec 桶刷新后覆盖同名条目。
 * ========================================================================== */

import type { Manifest, ManifestEntry, ManifestSpec, Pragmas } from "../config";
import { MANIFEST_KEY, MANIFEST_STAMPS_KEY } from "../config";
import { manifestPathOf, metaGetJSON, metaPutJSON, sw } from "../core";
import { cacheModeFor } from "../net";
import { EMPTY_PRAGMAS, parseManifest } from "./parse";
import { getManifestSpecs, syncDynamicSpecs } from "./registry";

/**
 * 子清单文本缓存 key 前缀。父清单（如 /hash/_index）给出子清单的真实 hash，
 * hash 相同则内容不变，可按「URL + hash」直接命中缓存，免去重复拉取。
 */
const SUBMANIFEST_CACHE_PREFIX = "/__submanifest__/";

function submanifestCacheKey(url: string): string {
	return `${SUBMANIFEST_CACHE_PREFIX}${encodeURIComponent(url)}`;
}

/**
 * 拉取单份清单的原文；非 2xx 直接抛错（由调用方决定失败范围）。
 * @param url 清单绝对 URL
 * @param expectedHash 父清单登记的该清单 hash；传入且命中缓存时不发起网络请求
 */
export async function fetchManifestText(
	url: string,
	expectedHash?: string | null,
): Promise<string> {
	const hash = typeof expectedHash === "string" ? expectedHash.trim() : "";
	const cacheKey = hash ? submanifestCacheKey(url) : "";
	if (cacheKey) {
		const cached = await metaGetJSON<{ hash?: unknown; text?: unknown }>(
			cacheKey,
		);
		if (cached?.hash === hash && typeof cached.text === "string") {
			return cached.text;
		}
	}
	const res = await fetch(url, {
		cache: cacheModeFor("manifest"),
		credentials: "same-origin",
		mode: "cors",
	});
	if (!res.ok) throw new Error(`manifest ${url} ${res.status}`);
	const text = await res.text();
	if (cacheKey) await metaPutJSON(cacheKey, { hash, text });
	return text;
}

/** spec.url → 绝对 URL（桶 id） */
export function bucketIdOf(spec: ManifestSpec): string {
	return new URL(spec.url, sw.location.href).href;
}

/** 清单文件作为「条目」被别的清单登记时的 key（同源 → pathname，跨源 → href） */
export function specEntryKeyOf(spec: ManifestSpec): string {
	return manifestPathOf(bucketIdOf(spec));
}

/**
 * 在桶集合里查找「清单文件被哪个【其它】清单登记」的 hash（跳过它自己的桶）。
 * 返回找到的第一个登记 hash（可能是占位符空串）；null = 未被任何清单登记。
 */
export function containerEntryOf(
	buckets: Record<string, Manifest>,
	spec: ManifestSpec,
): ManifestEntry | null {
	const sid = bucketIdOf(spec);
	const k = specEntryKeyOf(spec);
	for (const bid of Object.keys(buckets)) {
		if (bid === sid) continue;
		const e = buckets[bid][k];
		if (e) return e;
	}
	return null;
}

export function containerHashOf(
	buckets: Record<string, Manifest>,
	spec: ManifestSpec,
): string | null {
	const e = containerEntryOf(buckets, spec);
	return e ? e.hash || "" : null;
}

/**
 * 父清单条目的完整签名（hash + meta pragma）：子清单刷新/托管判定要连
 * 父条目上的 meta 变化一起感知，否则 hash 不变时新的 base/mode 不生效。
 */
export function containerSignatureOf(
	buckets: Record<string, Manifest>,
	spec: ManifestSpec,
): string | null {
	const e = containerEntryOf(buckets, spec);
	if (!e) return null;
	return [
		e.hash || "",
		e.pragmas.metaMode || "",
		e.pragmas.metaBase || "",
	].join("|");
}

/**
 * 容器托管判定：清单文件被另一份清单以【真实 hash】登记（如 /hash/_index 里写了
 * "/hash/_0 <hash>,manifest"）→ 该清单忽略自身 update 配置，刷新完全由容器清单
 * 的 hash 变化驱动（容器 hash 变了 → 重拉清单本体并做内部更新检查）。
 * 以占位符登记的清单不视为托管，仍走自身 update 配置。
 */
export function delegatedSpecIds(
	buckets: Record<string, Manifest>,
): Set<string> {
	const ids = new Set<string>();
	for (const spec of getManifestSpecs()) {
		if (spec.primary) continue;
		const h = containerHashOf(buckets, spec);
		if (h) ids.add(bucketIdOf(spec));
	}
	return ids;
}

/** 旧版整体清单（v1 升级残留）的桶 id：合并时排最前，spec 桶覆盖之 */
const LEGACY_BUCKET = "__legacy__";

/** 每份清单一个桶 + 各自的「上次成功拉取」时间戳（update 调度依据） */
export interface SourceSet {
	buckets: Record<string, Manifest>;
	stamps: Record<string, number>;
}

const emptyManifest = (): Manifest => Object.create(null) as Manifest;

/** v2 桶内的旧条目兼容（value 直接是 hash 字符串等） */
function normalizeBucket(raw: unknown): Manifest {
	const out = emptyManifest();
	if (!raw || typeof raw !== "object") return out;
	for (const k of Object.keys(raw as Record<string, unknown>)) {
		const v = (raw as Record<string, unknown>)[k];
		if (typeof v === "string")
			out[k] = { hash: v, pragmas: { ...EMPTY_PRAGMAS } };
		else if (v && typeof v === "object") {
			const e = v as Partial<ManifestEntry>;
			const pragmas = Object.assign(
				{ ...EMPTY_PRAGMAS },
				e.pragmas || {},
			) as Pragmas;
			// 旧清单没有 group 字段；且 group 只在 noprefetch 条目上成立
			pragmas.group =
				typeof pragmas.group === "string" && pragmas.group
					? pragmas.group
					: null;
			if (!pragmas.noprefetch) pragmas.group = null;
			pragmas.groupTrigger =
				!!pragmas.groupTrigger && typeof pragmas.group === "string";
			pragmas.manifest = !!pragmas.manifest;
			pragmas.manifestScope =
				typeof pragmas.manifestScope === "string" &&
				pragmas.manifestScope.trim()
					? pragmas.manifestScope.trim()
					: null;
			pragmas.metaMode =
				pragmas.metaMode === "url" || pragmas.metaMode === "host"
					? pragmas.metaMode
					: null;
			pragmas.metaBase =
				typeof pragmas.metaBase === "string" && pragmas.metaBase.trim()
					? pragmas.metaBase.trim()
					: null;
			out[k] = { hash: String(e.hash || ""), pragmas };
		}
	}
	return out;
}

/** 按配置顺序合并全部桶（后者覆盖前者同名 key），产出查询用的扁平视图 */
export function mergeBuckets(set: SourceSet): Manifest {
	const merged = emptyManifest();
	const legacy = set.buckets[LEGACY_BUCKET];
	if (legacy) Object.assign(merged, legacy);
	for (const spec of getManifestSpecs()) {
		const b = set.buckets[bucketIdOf(spec)];
		if (b) Object.assign(merged, b);
	}
	// 配置里已移除的清单：桶不再参与合并，其条目自然从视图中消失
	return merged;
}

/**
 * 并发拉取全部清单并分桶（bootstrap 用）。
 * 逐份独立容错：单份失败只跳过该份（对应 scope 因「未就绪」自动放行回源，
 * 由下一次 sync 补齐），不再拖垮整个 bootstrap —— scope 级 failOpen 已保证
 * 半份清单是安全的。
 */
export async function fetchAllSpecBuckets(): Promise<Record<string, Manifest>> {
	const specs = getManifestSpecs();
	const ids = specs.map(bucketIdOf);
	const results = await Promise.allSettled(
		ids.map((id) => fetchManifestText(id)),
	);
	const buckets: Record<string, Manifest> = Object.create(null);
	results.forEach((r, i) => {
		if (r.status === "fulfilled")
			buckets[ids[i]] = parseManifest(r.value, ids[i], {
				mode: specs[i].metaMode,
				base: specs[i].metaBase,
			});
		else
			console.warn(
				`[sw] manifest ${ids[i]} bootstrap failed, skip until next sync`,
			);
	});
	return buckets;
}

/** 查询用合并视图（entryFor / groupsNow / isManifestReady 都读它） */
let manifestMemory: Manifest | null = null;
let sourceSet: SourceSet | null = null;
let sourceSetLoading: Promise<SourceSet> | null = null;

/** 当前内存中的分桶集合（未加载时 null；供触发器读 stamps） */
export function getSourceSet(): SourceSet | null {
	return sourceSet;
}

/** 当前内存中的合并视图（未加载时 null） */
export function getManifestMemory(): Manifest | null {
	return manifestMemory;
}

/** 读入分桶清单（v2）；v1 整体清单挂到 legacy 桶，行为向后兼容 */
export async function loadStoredSet(): Promise<SourceSet> {
	if (sourceSet) return sourceSet;
	if (!sourceSetLoading) {
		sourceSetLoading = (async () => {
			const raw = await metaGetJSON<
				| (SourceSet & { v?: number })
				| Record<string, ManifestEntry>
				| Record<string, string>
			>(MANIFEST_KEY);
			const set: SourceSet = {
				buckets: Object.create(null),
				stamps: Object.create(null),
			};
			const v2 = raw as SourceSet & { v?: number };
			if (
				raw &&
				typeof raw === "object" &&
				v2.buckets &&
				typeof v2.buckets === "object"
			) {
				for (const bid of Object.keys(v2.buckets))
					set.buckets[bid] = normalizeBucket(v2.buckets[bid]);
				if (v2.stamps && typeof v2.stamps === "object")
					Object.assign(set.stamps, v2.stamps);
			} else if (raw && Object.keys(raw).length) {
				// v1：无法拆分来源，整体挂 legacy 桶；spec 桶刷新后会覆盖同名条目
				set.buckets[LEGACY_BUCKET] = normalizeBucket(raw);
			}
			// 独立时间戳优先：避免为了 periodic 刷新重写整个 buckets
			const stampRaw =
				await metaGetJSON<Record<string, number>>(MANIFEST_STAMPS_KEY);
			if (stampRaw && typeof stampRaw === "object")
				Object.assign(set.stamps, stampRaw);
			// 从持久化的桶恢复动态清单注册（manifest pragma 条目自描述）
			const restored = syncDynamicSpecs(set.buckets);
			for (const bid of restored.removedBucketIds) delete set.buckets[bid];
			sourceSet = set;
			manifestMemory = mergeBuckets(set);
			return set;
		})().finally(() => {
			sourceSetLoading = null;
		});
	}
	return sourceSetLoading;
}

export async function loadStoredManifest(): Promise<Manifest> {
	await loadStoredSet();
	return manifestMemory as Manifest;
}

/** 清单保存时间戳：晚于它的「已下载记录」才有效 */
let manifestStamp = 0;
const manifestListeners: Array<() => void> = [];

export function onManifestChange(fn: () => void): void {
	manifestListeners.push(fn);
}

/** 保存分桶清单：重建合并视图、通知监听者（group 索引等由监听者自行作废） */
export async function saveSet(set: SourceSet): Promise<void> {
	// 重新计算 manifest pragma 动态注册的清单，清掉不再被引用的桶
	const synced = syncDynamicSpecs(set.buckets);
	for (const bid of synced.removedBucketIds) delete set.buckets[bid];
	sourceSet = set;
	manifestMemory = mergeBuckets(set);
	manifestStamp = Date.now();
	await metaPutJSON(MANIFEST_KEY, {
		v: 2,
		buckets: set.buckets,
		stamps: set.stamps,
	});
	await metaPutJSON(MANIFEST_STAMPS_KEY, set.stamps);
	for (const fn of manifestListeners) {
		try {
			fn();
		} catch {
			/* noop */
		}
	}
}

/** 只更新拉取时间戳：不动合并视图、不推进 manifestStamp、不通知监听者 */
export async function saveStampsOnly(
	set: SourceSet,
	stamps: Record<string, number>,
): Promise<void> {
	set.stamps = stamps;
	await metaPutJSON(MANIFEST_STAMPS_KEY, stamps);
}

/* ============================ 「已下载」记账 ============================ */
/**
 * 前台请求未命中缓存、走网络拿到响应后，若该 URL 已在清单里，就把它当作已缓存：
 * 写入缓存 + 记账，后续 prefetch 不再二次下载。
 */
const satisfied = new Map<string, number>();

export function noteSatisfied(manifestKey: string): void {
	satisfied.set(manifestKey, Date.now());
}

export function clearSatisfied(keys: string[]): void {
	for (const k of keys) satisfied.delete(k);
}

export function isSatisfied(manifestKey: string): boolean {
	const t = satisfied.get(manifestKey);
	return typeof t === "number" && t >= manifestStamp;
}

// 清单更新后旧的记账失效
onManifestChange(() => {
	for (const [k, t] of satisfied) if (t < manifestStamp) satisfied.delete(k);
});
