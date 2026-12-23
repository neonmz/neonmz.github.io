/// <reference lib="webworker" />
/* ==========================================================================
 * manifest/download.ts —— 有界并发批量下载与缓存写入（在途去重、进度回调）
 * ========================================================================== */

import { tryFetchFromCdn } from "../cdn";
import {
	BACKGROUND_LIMIT,
	NETWORK_TIMEOUT_MS,
	P,
	QUEUE_TIMEOUT_MS,
	REALTIME_LIMIT,
} from "../config";
import { getCache, manifestPathOf, memDel, yieldTick } from "../core";
import { cacheModeFor, fetchWithTimeout, scheduler } from "../net";
import { entryFor } from "./lookup";
import { isSatisfied, noteSatisfied } from "./store";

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
 * 正在下载中的清单 key → 下载 promise。
 * 后台批量预取与前台触发的 sync 可能覆盖同一批文件，这里做在途去重：
 * 后来的批次等前一个下载结果，而不是再发一次请求。
 */
const activeDownloads = new Map<string, Promise<void>>();

/**
 * 批量下载并写入缓存。
 * 单个失败不影响整体（下次 sync 重试）；跳过已缓存 / 已记账 / 标记 nocache 的项。
 */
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
