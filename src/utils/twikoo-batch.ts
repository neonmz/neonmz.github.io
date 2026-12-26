/**
 * Twikoo 请求批处理（客户端）。
 *
 * 同一后端地址在短时间窗口内的多条事件合并成一次 `TWIKOO_BATCH` POST：
 * - 只有一条时仍按普通单事件发送，保持与旧后端/单次调用的兼容；
 * - 多条时发 `{ event: "TWIKOO_BATCH", requests: [...] }`，后端按顺序返回 results；
 * - 按 URL 分桶（忽略末尾斜杠差异），Twikoo 评论区与 MoeCounter 共用同一队列。
 */
import { fetchText } from "@/components/twikoo/utils/http";

/** 批量事件名（与后端 api-src/index.js 保持一致） */
export const TWIKOO_BATCH_EVENT = "TWIKOO_BATCH";
/** 合并窗口（毫秒） */
export const TWIKOO_BATCH_WINDOW_MS = 100;
/** 单批最多条数（与后端上限一致） */
export const TWIKOO_BATCH_MAX = 20;

/** HTTP 非 200 响应 */
export class TwikooHttpStatusError extends Error {
	status: number;
	text: string;

	constructor(status: number, text: string) {
		super(`HTTP ${status}`);
		this.name = "TwikooHttpStatusError";
		this.status = status;
		this.text = text;
	}
}

/** 200 但响应体不是合法 JSON 对象 */
export class TwikooProtocolError extends Error {
	text: string;

	constructor(text: string) {
		super("后端返回格式异常");
		this.name = "TwikooProtocolError";
		this.text = text;
	}
}

interface PendingItem {
	payload: Record<string, unknown>;
	resolve: (value: Record<string, unknown>) => void;
	reject: (reason: unknown) => void;
}

interface PendingQueue {
	url: string;
	token: string | null;
	items: PendingItem[];
	timer: ReturnType<typeof setTimeout>;
}

const queues = new Map<string, PendingQueue>();

/** URL 分桶键：忽略末尾斜杠差异 */
function queueKey(url: string): string {
	return url.replace(/\/+$/, "");
}

/**
 * 发送 JSON 请求并解析响应对象。
 * @param url 后端地址
 * @param body 请求载荷
 * @returns 解析后的响应对象
 */
async function postJson(
	url: string,
	body: unknown,
	token?: string | null,
): Promise<Record<string, unknown>> {
	const headers: Record<string, string> = {
		"Content-Type": "application/json",
	};
	if (token) headers.Authorization = `Bearer ${token}`;
	const { response, text } = await fetchText(url, {
		method: "POST",
		headers,
		body: JSON.stringify(body),
	});
	if (response.status !== 200) {
		throw new TwikooHttpStatusError(response.status, text);
	}
	try {
		const parsed = JSON.parse(text) as unknown;
		if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
			throw new Error("not object");
		}
		return parsed as Record<string, unknown>;
	} catch {
		throw new TwikooProtocolError(text);
	}
}

/**
 * 发送一批请求（单条走普通事件，多条走 TWIKOO_BATCH）。
 * @param queue 队列快照
 * @returns 完成信号
 */
async function sendQueue(queue: PendingQueue): Promise<void> {
	const { url, items, token } = queue;
	if (items.length === 1) {
		const item = items[0];
		try {
			const result = await postJson(
				url,
				{ ...item.payload, envId: url },
				token,
			);
			item.resolve(result);
		} catch (error) {
			item.reject(error);
		}
		return;
	}
	const tokens = items
		.map((item) => item.payload.accessToken)
		.filter(
			(value): value is string => typeof value === "string" && value.length > 0,
		);
	const sharedToken =
		tokens.length > 0 && tokens.every((token) => token === tokens[0])
			? tokens[0]
			: undefined;
	const requests = items.map((item) => {
		const payload: Record<string, unknown> = { ...item.payload, envId: url };
		if (sharedToken) delete payload.accessToken;
		return payload;
	});
	try {
		const result = await postJson(
			url,
			{
				event: TWIKOO_BATCH_EVENT,
				envId: url,
				...(sharedToken ? { accessToken: sharedToken } : {}),
				requests,
			},
			token,
		);
		if (typeof result.code === "number" && result.code !== 0) {
			const failure = {
				code: result.code,
				message:
					typeof result.message === "string" ? result.message : "批量请求失败",
			};
			for (const item of items) item.resolve(failure);
			return;
		}
		const results = result.results;
		if (!Array.isArray(results) || results.length !== items.length) {
			throw new TwikooProtocolError(JSON.stringify(result));
		}
		items.forEach((item, index) => {
			const value = results[index];
			if (value && typeof value === "object" && !Array.isArray(value)) {
				item.resolve(value as Record<string, unknown>);
			} else {
				item.resolve({ code: 1000, message: "批量响应结果格式异常" });
			}
		});
	} catch (error) {
		for (const item of items) item.reject(error);
	}
}

/** 取出并清空某个 URL 队列 */
function takeQueue(key: string): PendingQueue | undefined {
	const queue = queues.get(key);
	if (!queue) return undefined;
	queues.delete(key);
	clearTimeout(queue.timer);
	return queue;
}

/** 立即冲刷某个 URL 的待发队列 */
function flush(key: string): void {
	const queue = takeQueue(key);
	if (queue) void sendQueue(queue);
}

/**
 * 入队一条 Twikoo 事件请求；窗口结束或达到单批上限后统一发送。
 * @param url 后端地址
 * @param payload 事件载荷（含 event 及事件参数）
 * @returns 对应子请求的响应体
 */
export function enqueueTwikooRequest(
	url: string,
	payload: Record<string, unknown>,
	options: { token?: string | null } = {},
): Promise<Record<string, unknown>> {
	const token = options.token || null;
	// 不同身份令牌不合并到同一批（batch 只有一个 Authorization 头）
	const key = `${queueKey(url)}|${token ?? ""}`;
	return new Promise((resolve, reject) => {
		let queue = queues.get(key);
		if (!queue) {
			queue = {
				url,
				token,
				items: [],
				timer: setTimeout(() => flush(key), TWIKOO_BATCH_WINDOW_MS),
			};
			queues.set(key, queue);
		}
		queue.items.push({ payload, resolve, reject });
		if (queue.items.length >= TWIKOO_BATCH_MAX) flush(key);
	});
}
