/// <reference lib="webworker" />
/* ==========================================================================
 * manifest/registry.ts —— 清单 spec 注册表（硬编码 + manifest pragma 动态发现）
 *
 * 硬编码在 config.MANIFEST_URLS 里的清单（MANIFEST_SPECS）始终存在；
 * 任意清单条目带 `manifest` pragma 时，该条目指向的文件本身也是一份清单：
 *   /hash/_0 <hash>,manifest
 *   /hash/extern <hash>,manifest=https://
 * SW 解析清单后把它注册为额外的 ManifestSpec（非主清单、scope 默认 "/"、
 * update: periodic；`manifest=<scope>` 可指定 scope），后续 sync 会拉取并合并它的条目。
 *
 * 幂等规则：
 *   - 已经硬编码在 MANIFEST_URLS 里的路径（如 /mct/_hash、/OwO/_hash）
 *     即使条目也带 manifest pragma，也不会重复注册，继续沿用硬编码配置；
 *   - 同一路径被多份清单引用只注册一次；
 *   - 只有本站路径（以 "/" 开头）会被动态注册。
 * ========================================================================== */

import type { Manifest, ManifestSpec } from "../config";
import { MANIFEST_DEFAULT_INTERVAL_MS, MANIFEST_SPECS } from "../config";

const locationHref = (): string => self.location.href;
const locationOrigin = (): string => self.location.origin;

const bucketIdOfUrl = (url: string): string =>
	new URL(url, locationHref()).href;

/** 与 core.manifestKeyOf 一致：同源取 pathname，跨源取完整 href */
function manifestKeyOf(url: string): string {
	const u = new URL(url, locationHref());
	return u.origin === locationOrigin() ? u.pathname : u.href;
}

const HARDCODED_SPECS: readonly ManifestSpec[] = MANIFEST_SPECS;
const hardcodedPaths = new Set(
	HARDCODED_SPECS.map((s) => manifestKeyOf(s.url)),
);

/** 动态发现的清单：bucket 绝对 URL → spec（Map 保持发现顺序） */
const dynamicSpecs = new Map<string, ManifestSpec>();
const dynamicPaths = new Set<string>();

/** 全部清单 spec：硬编码在前，动态发现在后（后者合并覆盖前者） */
export function getManifestSpecs(): ManifestSpec[] {
	return dynamicSpecs.size
		? [...HARDCODED_SPECS, ...dynamicSpecs.values()]
		: [...HARDCODED_SPECS];
}

/** 仅硬编码在 MANIFEST_URLS 中的清单 spec */
export function getHardcodedManifestSpecs(): readonly ManifestSpec[] {
	return HARDCODED_SPECS;
}

export function getDynamicManifestSpecs(): ManifestSpec[] {
	return [...dynamicSpecs.values()];
}

/** 请求路径是否为清单本体（硬编码路径 + 动态注册路径，幂等去重） */
export function isManifestPath(pathname: string): boolean {
	return hardcodedPaths.has(pathname) || dynamicPaths.has(pathname);
}

export interface DynamicSpecSyncResult {
	changed: boolean;
	added: string[];
	removedBucketIds: string[];
}

/**
 * 按当前全部桶里的条目重新计算动态清单集合：
 *   - 条目 pragmas.manifest 为真且是本站路径 → 需要注册为清单
 *   - 已在硬编码 MANIFEST_URLS 中 → 跳过（幂等）
 *   - 不再被任何条目引用的动态清单 → 移除，并返回其 bucket id 供调用方清理
 */
export function syncDynamicSpecs(
	buckets: Record<string, Manifest>,
): DynamicSpecSyncResult {
	const desired = new Map<
		string,
		{
			path: string;
			scope: string;
			metaMode: ManifestSpec["metaMode"];
			metaBase: string | null;
		}
	>();
	for (const bid of Object.keys(buckets)) {
		const entries = buckets[bid];
		if (!entries) continue;
		for (const key of Object.keys(entries)) {
			const entry = entries[key];
			if (!entry?.pragmas?.manifest) continue;
			if (!key.startsWith("/")) continue; // 仅本站路径可作为清单
			if (hardcodedPaths.has(key)) continue; // 与硬编码清单幂等
			const abs = bucketIdOfUrl(key);
			const scope = entry.pragmas.manifestScope || "/";
			// 后来出现的声明覆盖先前的声明（含 meta）
			desired.set(abs, {
				path: key,
				scope,
				metaMode: entry.pragmas.metaMode ?? null,
				metaBase: entry.pragmas.metaBase ?? null,
			});
		}
	}

	const added: string[] = [];
	const removedBucketIds: string[] = [];
	let scopeChanged = false;

	for (const [abs, { path, scope, metaMode, metaBase }] of desired) {
		const existing = dynamicSpecs.get(abs);
		if (existing) {
			if (
				existing.scope !== scope ||
				existing.metaMode !== metaMode ||
				existing.metaBase !== metaBase
			) {
				existing.scope = scope;
				existing.metaMode = metaMode;
				existing.metaBase = metaBase;
				scopeChanged = true;
			}
			continue;
		}
		const spec: ManifestSpec = {
			url: path,
			scope,
			primary: false,
			update: "periodic",
			interval: MANIFEST_DEFAULT_INTERVAL_MS,
			ttl: MANIFEST_DEFAULT_INTERVAL_MS,
			metaMode,
			metaBase,
		};
		dynamicSpecs.set(abs, spec);
		dynamicPaths.add(path);
		added.push(abs);
	}

	for (const [abs, spec] of [...dynamicSpecs]) {
		if (desired.has(abs)) continue;
		dynamicSpecs.delete(abs);
		dynamicPaths.delete(manifestKeyOf(spec.url));
		removedBucketIds.push(abs);
	}

	return {
		changed: added.length > 0 || removedBucketIds.length > 0 || scopeChanged,
		added,
		removedBucketIds,
	};
}

/** 仅供调试 / 测试：清空动态注册（正常流程不调用） */
export function resetDynamicSpecs(): void {
	dynamicSpecs.clear();
	dynamicPaths.clear();
}
