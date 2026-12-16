/// <reference lib="webworker" />
/* ==========================================================================
 * prefs.ts —— 控制面板下发的运行时偏好（SW 侧）
 *
 * 为什么需要这一层：src/sw/config.ts 的常量在构建期就被 terser 内联了，
 * 页面无法在运行时改。这里维护一份可变的 prefs 对象，初值取自构建期默认值，
 * 页面通过 sw:prefs-set 覆盖，并持久化到 meta 缓存 —— SW 进程被回收后
 * 重新启动时 ensurePrefs() 会把上次的选择读回来。
 *
 * 注意：本文件刻意只依赖 config.ts，不依赖 core.ts（core 反过来要读 prefs，
 * 形成环会导致初始化顺序问题），存储直接用 caches.open(META_CACHE_NAME)。
 * ========================================================================== */

import {
	DEFAULT_SW_PREFS,
	type SwPrefs,
	sanitizeSwPrefs,
} from "../types/prefs";
import { META_CACHE_NAME } from "./config";

/** meta 缓存里的键；sw:clear 会连带清掉，调用方随后会重新落盘 */
export const PREFS_KEY = "/__prefs__.json";

/** 可变偏好对象：与 security / routing 一样用原地修改，避免各处持有旧引用 */
export const prefs: SwPrefs = { ...DEFAULT_SW_PREFS };

let loaded = false;
let loading: Promise<void> | null = null;

export function prefsSnapshot(): SwPrefs {
	return { ...prefs };
}

async function readStored(): Promise<Partial<SwPrefs>> {
	try {
		const meta = await caches.open(META_CACHE_NAME);
		const res = await meta.match(PREFS_KEY);
		if (!res) return {};
		return sanitizeSwPrefs(await res.json());
	} catch {
		return {};
	}
}

/**
 * 读取持久化偏好（幂等、并发去重）。
 * SW 每次被唤醒时模块状态都会重置，因此需要在用到偏好的异步路径上 await 一次；
 * 已加载后直接 resolve，开销可以忽略。
 */
export function ensurePrefs(): Promise<void> {
	if (loaded) return Promise.resolve();
	if (loading) return loading;
	loading = readStored()
		.then((stored) => {
			Object.assign(prefs, stored);
		})
		.catch(() => {
			/* 读取失败就用默认值 */
		})
		.finally(() => {
			loaded = true;
			loading = null;
		});
	return loading;
}

/** 把当前偏好写回 meta 缓存；失败（配额等）不影响本次会话生效 */
export async function persistPrefs(): Promise<void> {
	try {
		const meta = await caches.open(META_CACHE_NAME);
		await meta.put(
			PREFS_KEY,
			new Response(JSON.stringify(prefs), {
				headers: { "content-type": "application/json" },
			}),
		);
	} catch {
		/* noop */
	}
}

/** 应用一组补丁并持久化，返回应用后的完整快照 */
export async function applyPrefs(patch: unknown): Promise<SwPrefs> {
	await ensurePrefs();
	Object.assign(prefs, sanitizeSwPrefs(patch));
	await persistPrefs();
	return prefsSnapshot();
}

/**
 * 把运行时偏好重置为构建期默认值：删除 meta 缓存里的持久化副本，
 * 并将内存对象复位。用于偏好被面板调乱后的恢复（magic URL /_sw/reset）。
 */
export async function resetPrefs(): Promise<SwPrefs> {
	try {
		const meta = await caches.open(META_CACHE_NAME);
		await meta.delete(PREFS_KEY);
	} catch {
		/* meta 缓存不可用时仅复位内存 */
	}
	Object.assign(prefs, DEFAULT_SW_PREFS);
	return prefsSnapshot();
}
