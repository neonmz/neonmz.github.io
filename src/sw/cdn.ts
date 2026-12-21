/// <reference lib="webworker" />
/* ==========================================================================
 * cdn.ts —— 本站自有外部 CDN 支持（多源站测速 + 完整性校验 + 前缀替换重定向）
 *
 * 行为：
 *   1) 没有配置 EXTERNAL_CDN_SOURCES 时完全不发起任何探测请求；
 *   2) 闲时（P.IDLE 后台额度）测量：
 *        - hosted 源站基线：MANIFEST_URL 内容 + PROBE_PATH 延迟/速度
 *        - 每个 CDN 源站：请求 `${base}${MANIFEST_URL}`，与源站清单逐字节比较；
 *          同时以 CORS 模式请求探针路径测试 CORS 与延迟/速度；
 *   3) 只有同时满足以下条件的 CDN 才可能被采用：
 *        - CORS 可用（response.type === "cors"）；
 *        - 清单逐字节一致（完整性已测试且通过）；
 *        - 延迟不慢于 hosted 源站且速度不慢于 hosted 源站；
 *      否则不采用该 CDN；所有源站都不合格时 preferred = null；
 *   4) EXTERNAL_CDN_ENABLED 开启且存在未过期的 preferred 时，对本站请求做透明
 *      代理：SW 用「前缀替换法」把取网络地址换成 CDN（站内前缀 → 选中 CDN base），
 *      响应仍以源站 URL 返回；缓存 key 保持源站 URL 不变，不向页面返回 302。
 * ========================================================================== */

import {
	EXTERNAL_CDN_DESTINATIONS,
	EXTERNAL_CDN_ENABLED,
	EXTERNAL_CDN_EXCLUDE_PREFIXES,
	EXTERNAL_CDN_MAX_STATS_AGE_MS,
	EXTERNAL_CDN_PROBE_INTERVAL_MS,
	EXTERNAL_CDN_PROBE_PATH,
	EXTERNAL_CDN_PROBE_TIMEOUT_MS,
	EXTERNAL_CDN_SITE_PREFIX,
	EXTERNAL_CDN_SOURCES,
	MANIFEST_URL,
	P,
	QUEUE_TIMEOUT_MS,
} from "./config";
import { isManifestPath, metaGetJSON, metaPutJSON, ORIGIN, sw } from "./core";
import { fetchWithTimeout, isOnline, scheduler } from "./net";

const CDN_STATE_KEY = "/__cdn_state__.json";

export interface CdnProbeStats {
	url: string;
	ok: boolean;
	/** CORS 请求成功且响应类型为 cors（源站基线为同源 basic/cors） */
	cors: boolean;
	/** 清单与源站逐字节一致；null = 未测试完整性（基线 / 失败） */
	integrity: boolean | null;
	latencyMs: number | null;
	downloadMs: number | null;
	totalMs: number | null;
	bytes: number;
	speedBps: number | null;
	score: number | null;
	status: number;
	error: string | null;
	ts: number;
}

export interface CdnSourceStats extends CdnProbeStats {
	/** 是否满足采用条件（CORS + 完整性 + 不慢于 hosted 源站） */
	eligible: boolean;
}

export interface CdnState {
	updatedAt: number;
	/** hosted 源站测速基线 */
	baseline: CdnProbeStats | null;
	sources: Record<string, CdnSourceStats>;
	preferred: string | null;
}

const EMPTY_STATE = (): CdnState => ({
	updatedAt: 0,
	baseline: null,
	sources: {},
	preferred: null,
});

let cdnState: CdnState | null = null;
let stateLoading: Promise<CdnState> | null = null;
let probing: Promise<CdnState> | null = null;

/** 规范化 CDN base：去掉尾部斜杠；无效返回 null */
export function normalizeCdnSource(raw: string): string | null {
	const value = String(raw || "").trim();
	if (!value) return null;
	try {
		const u = new URL(value);
		if (u.protocol !== "http:" && u.protocol !== "https:") return null;
		return u.href.replace(/\/+$/, "");
	} catch {
		return null;
	}
}

/** 配置里的有效 CDN 源站（去重，保持顺序） */
export function getCdnSources(): string[] {
	const out: string[] = [];
	for (const raw of EXTERNAL_CDN_SOURCES) {
		const normalized = normalizeCdnSource(raw);
		if (normalized && out.indexOf(normalized) < 0) out.push(normalized);
	}
	return out;
}

/** 该 origin 是否属于本站配置的 CDN（第三方拦截需放行） */
export function isSiteCdnOrigin(origin: string): boolean {
	for (const base of getCdnSources()) {
		try {
			if (new URL(base).origin === origin) return true;
		} catch {
			/* 忽略 */
		}
	}
	return false;
}

function appendToBase(base: string, path: string): string {
	const cleanPath = path.startsWith("/") ? path : `/${path}`;
	return `${base.replace(/\/+$/, "")}${cleanPath}`;
}

function manifestPathAndSearch(): string {
	try {
		const u = new URL(MANIFEST_URL, sw.location.href);
		return u.pathname + u.search;
	} catch {
		return "/hash/_index";
	}
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
	if (a.byteLength !== b.byteLength) return false;
	for (let i = 0; i < a.byteLength; i++) {
		if (a[i] !== b[i]) return false;
	}
	return true;
}

interface TimedResult {
	res: Response;
	bytes: Uint8Array;
	latencyMs: number;
	downloadMs: number;
	totalMs: number;
}

async function timedFetch(
	url: string,
	expectCdnCors: boolean,
): Promise<TimedResult> {
	const t0 = performance.now();
	const res = await fetchWithTimeout(url, EXTERNAL_CDN_PROBE_TIMEOUT_MS, {
		cache: "no-store",
		mode: "cors",
		credentials: "omit",
		redirect: "follow",
	});
	const headersAt = performance.now();
	if (!res.ok) {
		throw new Error(`HTTP ${res.status}`);
	}
	if (expectCdnCors && res.type !== "cors") {
		throw new Error(`cors unavailable (${res.type})`);
	}
	const body = new Uint8Array(await res.arrayBuffer());
	const end = performance.now();
	const latencyMs = headersAt - t0;
	const downloadMs = Math.max(0, end - headersAt);
	return {
		res,
		bytes: body,
		latencyMs,
		downloadMs,
		totalMs: latencyMs + downloadMs,
	};
}

function scoreOf(
	latencyMs: number,
	downloadMs: number,
	bytes: number,
): { speedBps: number | null; score: number } {
	const seconds = downloadMs / 1000;
	const speedBps = bytes > 0 && seconds > 0 ? bytes / seconds : null;
	return { speedBps, score: latencyMs + downloadMs };
}

function baseStats(url: string): CdnProbeStats {
	return {
		url,
		ok: false,
		cors: false,
		integrity: null,
		latencyMs: null,
		downloadMs: null,
		totalMs: null,
		bytes: 0,
		speedBps: null,
		score: null,
		status: 0,
		error: null,
		ts: Date.now(),
	};
}

async function measureHostBaseline(
	manifestBytes: Uint8Array,
): Promise<CdnProbeStats | null> {
	const url = new URL(EXTERNAL_CDN_PROBE_PATH, ORIGIN).href;
	const stats = baseStats(url);
	stats.integrity = true;
	try {
		const timed = await timedFetch(url, false);
		stats.ok = true;
		stats.cors = timed.res.type === "cors" || timed.res.type === "basic";
		stats.status = timed.res.status;
		stats.latencyMs = timed.latencyMs;
		stats.downloadMs = timed.downloadMs;
		stats.totalMs = timed.totalMs;
		stats.bytes = timed.bytes.byteLength;
		const scored = scoreOf(
			timed.latencyMs,
			timed.downloadMs,
			timed.bytes.byteLength,
		);
		stats.speedBps = scored.speedBps;
		stats.score = scored.score;
	} catch (err) {
		stats.error = (err as Error)?.message || "baseline failed";
	}
	if (!manifestBytes.byteLength)
		stats.error = stats.error || "empty baseline manifest";
	return stats;
}

async function probeOneSource(
	base: string,
	manifestPath: string,
	hostManifest: Uint8Array,
): Promise<CdnSourceStats> {
	const manifestUrl = appendToBase(base, manifestPath);
	const probeUrl = appendToBase(base, EXTERNAL_CDN_PROBE_PATH);
	const stats: CdnSourceStats = {
		...baseStats(probeUrl),
		eligible: false,
	};
	try {
		const manifest = await timedFetch(manifestUrl, true);
		stats.cors = manifest.res.type === "cors";
		stats.integrity = sameBytes(manifest.bytes, hostManifest);
	} catch (err) {
		stats.error = `manifest: ${(err as Error)?.message || "failed"}`;
		stats.integrity = false;
		return stats;
	}
	try {
		const probe = await timedFetch(probeUrl, true);
		stats.ok = true;
		stats.cors = probe.res.type === "cors";
		stats.status = probe.res.status;
		stats.latencyMs = probe.latencyMs;
		stats.downloadMs = probe.downloadMs;
		stats.totalMs = probe.totalMs;
		stats.bytes = probe.bytes.byteLength;
		const scored = scoreOf(
			probe.latencyMs,
			probe.downloadMs,
			probe.bytes.byteLength,
		);
		stats.speedBps = scored.speedBps;
		stats.score = scored.score;
	} catch (err) {
		stats.error = `probe: ${(err as Error)?.message || "failed"}`;
		return stats;
	}
	return stats;
}

function isEligible(
	stats: CdnSourceStats,
	baseline: CdnProbeStats | null,
): boolean {
	if (!stats.ok || !stats.cors || stats.integrity !== true) return false;
	if (!baseline?.ok || !baseline.cors) return false;
	if (
		stats.latencyMs == null ||
		stats.speedBps == null ||
		stats.score == null ||
		baseline.latencyMs == null ||
		baseline.speedBps == null ||
		baseline.score == null
	)
		return false;
	// 慢于 hosted 源站（延迟更差或速度更慢）不采用
	if (stats.latencyMs > baseline.latencyMs) return false;
	if (stats.speedBps < baseline.speedBps) return false;
	if (stats.score > baseline.score) return false;
	return true;
}

function sanitizeState(raw: unknown): CdnState | null {
	if (!raw || typeof raw !== "object") return null;
	const r = raw as Partial<CdnState>;
	if (typeof r.updatedAt !== "number") return null;
	const sources: Record<string, CdnSourceStats> = Object.create(null);
	if (r.sources && typeof r.sources === "object") {
		for (const key of Object.keys(r.sources)) {
			const value = r.sources[key];
			if (value && typeof value === "object")
				sources[key] = value as CdnSourceStats;
		}
	}
	return {
		updatedAt: r.updatedAt,
		baseline: (r.baseline as CdnProbeStats | null) ?? null,
		sources,
		preferred: typeof r.preferred === "string" ? r.preferred : null,
	};
}

export async function loadCdnState(): Promise<CdnState> {
	if (cdnState) return cdnState;
	if (!stateLoading) {
		stateLoading = metaGetJSON<unknown>(CDN_STATE_KEY)
			.then((raw) => {
				cdnState = sanitizeState(raw) ?? EMPTY_STATE();
				return cdnState;
			})
			.catch(() => {
				cdnState = EMPTY_STATE();
				return cdnState;
			})
			.finally(() => {
				stateLoading = null;
			});
	}
	return stateLoading;
}

export function cdnStateSnapshot(): CdnState | null {
	return cdnState;
}

/** 实际执行一次探测（不检查 interval；已去重） */
export function probeCdnSources(): Promise<CdnState> {
	const sources = getCdnSources();
	// 没有 CDN 地址：完全不发起任何探测请求
	if (!sources.length) {
		const empty = EMPTY_STATE();
		cdnState = empty;
		return Promise.resolve(empty);
	}
	if (probing) return probing;
	probing = (async (): Promise<CdnState> => {
		const next = EMPTY_STATE();
		next.updatedAt = Date.now();
		if (!isOnline()) return next;

		const manifestPath = manifestPathAndSearch();
		const hostManifestUrl = new URL(manifestPath, ORIGIN).href;
		let hostManifest: Uint8Array | null = null;
		try {
			const r = await scheduler.add(
				P.IDLE,
				() => timedFetch(hostManifestUrl, false),
				QUEUE_TIMEOUT_MS,
			);
			hostManifest = r.bytes;
		} catch (err) {
			next.baseline = null;
			for (const base of sources) {
				const stats: CdnSourceStats = {
					...baseStats(appendToBase(base, EXTERNAL_CDN_PROBE_PATH)),
					eligible: false,
				};
				stats.error = `host manifest: ${(err as Error)?.message || "failed"}`;
				next.sources[base] = stats;
			}
			await metaPutJSON(CDN_STATE_KEY, next);
			cdnState = next;
			return next;
		}

		next.baseline = await measureHostBaseline(hostManifest);
		const probes = await Promise.all(
			sources.map((base) =>
				scheduler
					.add(
						P.IDLE,
						() => probeOneSource(base, manifestPath, hostManifest),
						QUEUE_TIMEOUT_MS,
					)
					.catch((err) => {
						const stats: CdnSourceStats = {
							...baseStats(appendToBase(base, EXTERNAL_CDN_PROBE_PATH)),
							eligible: false,
						};
						stats.error = (err as Error)?.message || "probe failed";
						return stats;
					}),
			),
		);

		let preferred: string | null = null;
		let bestScore = Number.POSITIVE_INFINITY;
		sources.forEach((base, i) => {
			const stats = probes[i];
			stats.eligible = isEligible(stats, next.baseline);
			next.sources[base] = stats;
			if (stats.eligible && stats.score != null && stats.score < bestScore) {
				bestScore = stats.score;
				preferred = base;
			}
		});
		next.preferred = preferred;
		await metaPutJSON(CDN_STATE_KEY, next);
		cdnState = next;
		return next;
	})().finally(() => {
		probing = null;
	});
	return probing;
}

/**
 * 闲时调度探测：没有配置源站直接返回；未到间隔直接复用已有结果。
 * 可通过 waitUntil 延长 SW 生命周期。
 */
export function maybeProbeCdn(
	waitUntil?: (p: Promise<unknown>) => void,
	force = false,
): Promise<CdnState> {
	const sources = getCdnSources();
	if (!sources.length) {
		return Promise.resolve(EMPTY_STATE());
	}
	const job = (async (): Promise<CdnState> => {
		const state = await loadCdnState();
		const now = Date.now();
		if (
			!force &&
			state.updatedAt > 0 &&
			now - state.updatedAt < EXTERNAL_CDN_PROBE_INTERVAL_MS
		) {
			return state;
		}
		return probeCdnSources();
	})();
	if (waitUntil) waitUntil(job);
	return job;
}

/** 前缀替换：本站 origin+前缀 → CDN base；返回 null 表示不适用 */
export function cdnTargetUrl(url: URL, base: string): string | null {
	if (url.origin !== ORIGIN) return null;
	const prefix = EXTERNAL_CDN_SITE_PREFIX.trim().replace(/\/+$/, "");
	let rest = url.pathname;
	if (prefix) {
		if (rest === prefix || rest === `${prefix}/`) rest = "/";
		else if (rest.startsWith(`${prefix}/`)) rest = rest.slice(prefix.length);
		else return null;
	}
	const cleanBase = base.replace(/\/+$/, "");
	const rel = rest.startsWith("/") ? rest : `/${rest}`;
	return `${cleanBase}${rel}${url.search}`;
}

function excludedFromCdn(pathname: string): boolean {
	if (isManifestPath(pathname)) return true;
	if (pathname.endsWith("/sw.js")) return true;
	return EXTERNAL_CDN_EXCLUDE_PREFIXES.some((prefix) =>
		pathname.startsWith(prefix),
	);
}

/**
 * 判断该请求是否可透明走 CDN：返回 CDN 目标 URL 或 null。
 * 仅对本站 GET 请求、非排除路径、测速数据未过期且 preferred 合格时生效。
 */
export async function cdnTransparentTarget(
	url: URL,
	dest?: string | null,
): Promise<string | null> {
	if (!EXTERNAL_CDN_ENABLED) return null;
	if (url.origin !== ORIGIN) return null;
	if (excludedFromCdn(url.pathname)) return null;
	if (
		dest &&
		EXTERNAL_CDN_DESTINATIONS &&
		EXTERNAL_CDN_DESTINATIONS.indexOf(dest) < 0
	)
		return null;
	const state = await loadCdnState();
	if (!state.preferred || !state.updatedAt) return null;
	if (Date.now() - state.updatedAt > EXTERNAL_CDN_MAX_STATS_AGE_MS) return null;
	const stats = state.sources[state.preferred];
	if (!stats?.eligible) return null;
	return cdnTargetUrl(url, state.preferred);
}

/**
 * 透明 CDN 取回：成功返回包装后的响应（缓存 key 仍由调用方使用源站 URL），
 * 失败/未命中返回 null，由调用方回源到 hosted 源站。
 * fetcher 由调用方提供以复用其调度优先级与超时策略。
 */
export async function tryFetchFromCdn(
	url: URL,
	dest: string | null | undefined,
	fetcher: (target: string) => Promise<Response>,
): Promise<Response | null> {
	const target = await cdnTransparentTarget(url, dest);
	if (!target) return null;
	try {
		const res = await fetcher(target);
		if (!res?.ok) return null;
		const headers = new Headers(res.headers);
		headers.set("X-SW-CDN", cdnState?.preferred || "1");
		// 重新包装为普通响应：Cache API 与页面侧都按源站请求处理
		return new Response(res.body, {
			status: res.status,
			statusText: res.statusText,
			headers,
		});
	} catch {
		return null;
	}
}
