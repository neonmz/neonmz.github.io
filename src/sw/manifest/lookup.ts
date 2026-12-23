/// <reference lib="webworker" />
/* ==========================================================================
 * manifest/lookup.ts —— 清单查询：就位保障、目录 URL 规范化、按 scope 判定空桶
 * ========================================================================== */

import type { Manifest, ManifestEntry, ManifestSpec } from "../config";
import {
	MANIFEST_ONLY_INDEX_FILES,
	MANIFEST_ONLY_RESOLVE_DIRECTORY_INDEX,
	MANIFEST_ONLY_TRY_HTML_EXTENSION,
} from "../config";
import { manifestKeyOf, manifestPathOf, ORIGIN } from "../core";
import { isReachable, markNetFail, markNetOk } from "../net";
import { getManifestSpecs } from "./registry";
import { scopeMatches } from "./shared";
import {
	bucketIdOf,
	fetchAllSpecBuckets,
	getManifestMemory,
	loadStoredManifest,
	loadStoredSet,
	type SourceSet,
	saveSet,
} from "./store";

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
