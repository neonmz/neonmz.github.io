/// <reference lib="dom" />
/* ==========================================================================
 * update.ts —— 「有新版本可用」检测（页面侧）
 *
 * 两条更新通道：
 *  1) 内容更新：SW 的清单 diff（sw:update 广播）。本项目 sw.js 与内容解耦，
 *     日常发版只会改清单（/hash/_index 与子清单），所以这才是「新版本」的主路径。
 *     只有入口文件（html/js/css）变化才提示 —— 纯静态资源变化不影响当前页面。
 *  2) SW 脚本更新：/sw.js 自身变化 → 注册表里出现 waiting worker。
 *
 * 为什么不复用 sw/register 的 on()：
 *   页头内联脚本与 Svelte 岛可能被 Vite 打成两个入口、各自持有一份模块状态，
 *   岛里注册的监听收不到页头那份实例分发的事件。这里直接监听
 *   navigator.serviceWorker 的 message，并把结果同时落到 sessionStorage，
 *   保证「广播早于岛水合」时提示也不会丢。
 * ========================================================================== */

/** 一次「可更新」事件 */
export interface UpdateInfo {
	/** content = 站点内容更新；worker = sw.js 本身更新 */
	kind: "content" | "worker";
	/** 变化条目数（worker 恒为 0） */
	count: number;
	/** 是否包含入口文件变化（决定刷新是否真的有意义） */
	hasEntryUpdate: boolean;
	/** 去重指纹：同一次更新只提示一次 */
	signature: string;
}

/** 忽略标记（按标签页会话，关掉标签页即失效） */
const DISMISS_KEY = "sw-update-dismissed";
/** 待提示的更新（广播可能早于 UI 挂载，先存一份） */
const PENDING_KEY = "sw-update-pending";
/** 轮询 sw.js 的间隔（内容更新由 SW 自己广播，这里只管脚本本身） */
const WORKER_CHECK_INTERVAL_MS = 30 * 60 * 1000;

function fingerprint(list: string[]): string {
	// djb2：只需要「同一次更新指纹相同」，不用于安全场景
	let h = 5381;
	const s = list.join("|");
	for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
	return (h >>> 0).toString(36);
}

function storeGet(key: string): string {
	try {
		return sessionStorage.getItem(key) || "";
	} catch {
		return "";
	}
}

function storeSet(key: string, value: string): void {
	try {
		sessionStorage.setItem(key, value);
	} catch {
		/* 隐私模式等：忽略即可 */
	}
}

function storeDel(key: string): void {
	try {
		sessionStorage.removeItem(key);
	} catch {
		/* noop */
	}
}

/** 用户选择「稍后」：记住这次更新的指纹，本标签页内不再打扰 */
export function dismissUpdate(signature: string): void {
	if (signature) storeSet(DISMISS_KEY, signature);
}

/** 是否已被忽略 */
export function isUpdateDismissed(signature: string): boolean {
	return !!signature && storeGet(DISMISS_KEY) === signature;
}

/* ============================ 订阅与广播 ============================ */

const subscribers = new Set<(info: UpdateInfo) => void>();
const notified = new Set<string>();
const seenWorkers = new WeakSet<ServiceWorker>();
let workerSeq = 0;
let started = false;
let timer: ReturnType<typeof setInterval> | null = null;
/** 本次页面加载的标识（同一页面里的多份模块实例共享） */
let pageId = "";

/**
 * 当前文档的标识。
 * 用 performance.timeOrigin 而不是随机数：同一文档里页头脚本与 Svelte 岛即使
 * 各自持有一份模块状态，算出来的值也相同；换一次页面加载值就变，用来作废
 * 上一次加载遗留的待提示记录（手动刷新后页面已是新版，不该再提示）。
 */
function currentPageId(): string {
	if (pageId) return pageId;
	const origin =
		typeof performance !== "undefined" && performance.timeOrigin
			? Math.round(performance.timeOrigin)
			: Date.now();
	pageId = String(origin);
	return pageId;
}

function emit(info: UpdateInfo): void {
	if (!info.signature) return;
	if (notified.has(info.signature)) return;
	if (isUpdateDismissed(info.signature)) return;
	notified.add(info.signature);

	storeSet(
		PENDING_KEY,
		JSON.stringify({ ...info, page: currentPageId(), ts: Date.now() }),
	);
	for (const cb of Array.from(subscribers)) {
		try {
			cb(info);
		} catch (err) {
			console.error("[sw-update] listener error", err);
		}
	}
}

function onSwMessage(event: MessageEvent): void {
	const data = event.data as Record<string, unknown> | null;
	if (data?.type !== "sw:update") return;
	// 首次同步：全量都是「新增」，不是新版本
	if (data.initial) return;
	// 只有静态资源变了：当前页面引用的东西没变，无需刷新
	if (!data.hasEntryUpdate) return;
	// 页面还没被 SW 接管（首次安装 / 刚取消注册）：提示没有意义
	if (!navigator.serviceWorker.controller) return;
	const updated = Array.isArray(data.updated) ? (data.updated as string[]) : [];
	emit({
		kind: "content",
		count: updated.length,
		hasEntryUpdate: true,
		signature: `content:${fingerprint(updated)}`,
	});
}

function notifyWorker(worker: ServiceWorker): void {
	if (seenWorkers.has(worker)) return;
	seenWorkers.add(worker);
	emit({
		kind: "worker",
		count: 0,
		hasEntryUpdate: true,
		signature: `worker:${Date.now().toString(36)}:${workerSeq++}`,
	});
}

async function checkWorker(): Promise<void> {
	// 首次安装没有 controller：此时的 waiting 属于首装流程，不提示
	if (!navigator.serviceWorker.controller) return;
	try {
		const reg = await navigator.serviceWorker.getRegistration();
		const waiting = reg?.waiting;
		if (waiting) notifyWorker(waiting);
	} catch {
		/* noop */
	}
}

function onUpdateFound(): void {
	void navigator.serviceWorker.getRegistration().then((reg) => {
		const installing = reg?.installing;
		if (!installing) return;
		installing.addEventListener("statechange", () => {
			// installed 且已有 controller → 新 worker 在 waiting，可提示更新
			if (installing.state === "installed") void checkWorker();
		});
	});
}

function onVisible(): void {
	if (document.visibilityState === "visible") void checkWorker();
}

/** 开始监听（幂等）。页头脚本尽早调用，避免错过广播 */
export function startUpdateWatch(): void {
	if (started) return;
	if (typeof navigator === "undefined" || !("serviceWorker" in navigator))
		return;
	started = true;
	// 尽早确定本次页面加载的标识（页头脚本先跑，岛随后复用同一个值）
	currentPageId();

	navigator.serviceWorker.addEventListener("message", onSwMessage);
	navigator.serviceWorker.addEventListener("updatefound", onUpdateFound);
	document.addEventListener("visibilitychange", onVisible);
	void checkWorker();

	if (WORKER_CHECK_INTERVAL_MS > 0) {
		timer = setInterval(() => {
			// update() 才会真的去拉 sw.js（浏览器自身的检查最长 24h 一次）
			void navigator.serviceWorker
				.getRegistration()
				.then((reg) => reg?.update())
				.catch(() => undefined);
			void checkWorker();
		}, WORKER_CHECK_INTERVAL_MS);
	}
}

/**
 * 订阅「有新版本」事件，返回取消订阅函数。
 * 同一次更新只回调一次；已被忽略的更新不再回调；挂载时补发挂载前收到的更新。
 */
export function watchForUpdate(cb: (info: UpdateInfo) => void): () => void {
	startUpdateWatch();
	subscribers.add(cb);

	// 补发：广播可能早于本组件挂载
	const raw = storeGet(PENDING_KEY);
	if (raw) {
		try {
			const pending = JSON.parse(raw) as UpdateInfo & {
				page?: string;
				ts?: number;
			};
			// 只补发本次页面加载内的记录：手动刷新后页面已是新版，旧记录已过期
			if (pending?.signature && pending.page === currentPageId()) {
				if (!isUpdateDismissed(pending.signature)) {
					notified.add(pending.signature);
					cb(pending);
				}
			}
		} catch {
			storeDel(PENDING_KEY);
		}
	}

	return () => {
		subscribers.delete(cb);
	};
}

/** 停止监听并清理（一般不需要调用） */
export function stopUpdateWatch(): void {
	if (timer) {
		clearInterval(timer);
		timer = null;
	}
	if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
		navigator.serviceWorker.removeEventListener("message", onSwMessage);
		navigator.serviceWorker.removeEventListener("updatefound", onUpdateFound);
	}
	if (typeof document !== "undefined") {
		document.removeEventListener("visibilitychange", onVisible);
	}
	subscribers.clear();
	started = false;
}

/* ============================ 应用更新 ============================ */

/**
 * 应用更新并刷新页面。
 * 有 waiting worker 时先让它接管（skipWaiting），等 controllerchange 再刷新，
 * 避免刷新后又被旧 SW 接管导致「刷新了还是旧版」。
 */
export async function applyUpdateAndReload(signature?: string): Promise<void> {
	if (typeof location === "undefined") return;
	// 已经刷新了，别让挂载时的补发逻辑再弹一次
	storeDel(PENDING_KEY);
	// 同意更新也标记为已处理：刷新后若同一更新被再次广播，就不会又弹出来
	if (signature) dismissUpdate(signature);

	let waiting: ServiceWorker | null = null;
	try {
		const reg = await navigator.serviceWorker.getRegistration();
		waiting = reg?.waiting ?? null;
	} catch {
		waiting = null;
	}

	if (!waiting) {
		location.reload();
		return;
	}

	await new Promise<void>((resolve) => {
		let settled = false;
		const finish = (): void => {
			if (settled) return;
			settled = true;
			resolve();
		};
		navigator.serviceWorker.addEventListener("controllerchange", finish, {
			once: true,
		});
		waiting?.postMessage({ type: "sw:skip-waiting" });
		// 兜底：skipWaiting 迟迟不生效也不能把用户卡住
		setTimeout(finish, 2000);
	});

	location.reload();
}
