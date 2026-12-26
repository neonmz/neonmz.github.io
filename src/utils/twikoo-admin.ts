/**
 * Twikoo 管理端 API 客户端（HTTP 形态，对应 ../twikoo 后端）。
 *
 * 协议：
 *  - POST JSON 到 twikooConfig.envId，载荷 `{ accessToken, event, ...data, envId }`；
 *  - 登录直接发送明文密码；成功后由后端签发随机 accessToken，存 localStorage `twikoo-access-token`；
 *  - 响应 `code !== 0` 视为业务错误，message 直接展示。
 */
import { twikooConfig } from "@/config";
import { resolveBackendAddress } from "@/utils/backend-override";
import {
	enqueueTwikooRequest,
	TwikooHttpStatusError,
	TwikooProtocolError,
} from "@/utils/twikoo-batch";
import {
	clearTwikooIdentity,
	getTwikooIdentityToken,
} from "@/utils/twikoo-identity";

/** 业务错误（服务端返回 code !== 0 或网络异常） */
export class TwikooAdminError extends Error {
	code?: number;

	constructor(message: string, code?: number) {
		super(message);
		this.name = "TwikooAdminError";
		this.code = code;
	}
}

/** 管理端评论记录（原始文档，主键 `_id`） */
export interface TwikooAdminComment {
	_id: string;
	url?: string;
	nick?: string;
	mail?: string;
	mailMd5?: string;
	link?: string;
	avatar?: string;
	comment?: string;
	markdown?: string;
	created?: number;
	updated?: number;
	ipRegion?: string;
	ua?: string;
	isSpam?: boolean;
	top?: boolean;
	rid?: string;
	pid?: string;
	ruser?: string;
	ups?: number;
	downs?: number;
}

export interface TwikooCommentPage {
	count: number;
	data: TwikooAdminComment[];
}

function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

async function call<T extends Record<string, unknown>>(
	event: string,
	data: Record<string, unknown> = {},
): Promise<T> {
	const url = resolveBackendAddress("twikoo", twikooConfig.envId ?? "");
	if (!url) throw new TwikooAdminError("Twikoo 后端地址未配置");
	for (let attempt = 0; attempt < 2; attempt++) {
		const identityToken = await getTwikooIdentityToken("admin", {
			force: attempt > 0,
		});
		if (!identityToken) {
			throw new TwikooAdminError("请先登录管理员账号", 1024);
		}
		let raw: Record<string, unknown>;
		try {
			raw = await enqueueTwikooRequest(
				url,
				{
					event,
					...data,
					envId: url,
				},
				{ token: identityToken },
			);
		} catch (error) {
			if (error instanceof TwikooHttpStatusError) {
				throw new TwikooAdminError(
					`Twikoo 后端请求失败（HTTP ${error.status}）`,
				);
			}
			if (error instanceof TwikooProtocolError) {
				throw new TwikooAdminError("Twikoo 后端返回格式异常");
			}
			throw new TwikooAdminError(
				`无法连接 Twikoo 后端（${errorMessage(error)}）`,
			);
		}
		const result = (raw.result ?? raw) as Record<string, unknown>;
		if (
			typeof result.code === "number" &&
			result.code === 1025 &&
			attempt === 0
		) {
			clearTwikooIdentity("admin");
			continue;
		}
		if (typeof result.code === "number" && result.code !== 0) {
			const message =
				typeof result.message === "string" && result.message
					? result.message
					: `错误码 ${result.code}`;
			throw new TwikooAdminError(message, result.code);
		}
		return result as T;
	}
	throw new TwikooAdminError("管理员身份令牌刷新失败，请重新登录");
}

/** 是否「需要登录」错误（code 1024） */
export function isNeedLoginError(error: unknown): boolean {
	return error instanceof TwikooAdminError && error.code === 1024;
}

/** 校验当前 token 是否管理员（GET_CONFIG.IS_ADMIN） */
export async function checkTwikooAdmin(): Promise<{
	isAdmin: boolean;
	version: string;
}> {
	const result = await call<{ config?: Record<string, unknown> }>("GET_CONFIG");
	const config = result.config ?? {};
	return {
		isAdmin: config.IS_ADMIN === true,
		version: typeof config.VERSION === "string" ? config.VERSION : "",
	};
}

/** 管理员读取全量配置 */
export async function fetchTwikooAdminConfig(): Promise<
	Record<string, unknown>
> {
	const result = await call<{ config?: Record<string, unknown> }>(
		"GET_CONFIG_FOR_ADMIN",
	);
	return result.config ?? {};
}

/** 保存配置（只提交变更项） */
export async function saveTwikooConfig(
	config: Record<string, string>,
): Promise<void> {
	await call("SET_CONFIG", { config });
}

/** 管理端评论列表（分页 + 关键词 + VISIBLE/HIDDEN 筛选） */
export async function fetchTwikooComments(options: {
	per: number;
	page: number;
	keyword: string;
	type: string;
}): Promise<TwikooCommentPage> {
	const result = await call<{ count?: number; data?: TwikooAdminComment[] }>(
		"COMMENT_GET_FOR_ADMIN",
		options,
	);
	return {
		count: typeof result.count === "number" ? result.count : 0,
		data: Array.isArray(result.data) ? result.data : [],
	};
}

/** 更新评论字段（isSpam / top / comment+markdown 等） */
export async function setTwikooComment(
	id: string,
	set: Record<string, unknown>,
): Promise<void> {
	await call("COMMENT_SET_FOR_ADMIN", { id, set });
}

/** 删除评论 */
export async function deleteTwikooComment(id: string): Promise<void> {
	await call("COMMENT_DELETE_FOR_ADMIN", { id });
}

/** 导出集合（comment / counter） */
export async function exportTwikooCollection(
	collection: "comment" | "counter",
): Promise<unknown> {
	const result = await call<{ data?: unknown }>("COMMENT_EXPORT_FOR_ADMIN", {
		collection,
	});
	return result.data;
}

/** 导入评论（HTTP 形态直接传文件文本） */
export async function importTwikooComments(
	source: string,
	file: string,
): Promise<string> {
	const result = await call<{ log?: string }>("COMMENT_IMPORT_FOR_ADMIN", {
		source,
		file,
	});
	return typeof result.log === "string" ? result.log : "";
}

/** 邮件测试 */
export async function testTwikooEmail(mail: string): Promise<string> {
	const result = await call("EMAIL_TEST", { mail });
	return JSON.stringify(result);
}

/** 页面 / 站点访问数（只读，COUNTER_STATS 不自增） */
export interface TwikooCounterStats {
	time: number;
	site: number;
	data?: {
		url?: string;
		title?: string;
		created?: number;
		updated?: number;
	};
}

export async function fetchTwikooCounterStats(
	url: string,
): Promise<TwikooCounterStats> {
	const result = await call<{
		time?: number;
		site?: number;
		data?: Record<string, unknown>;
	}>("COUNTER_STATS", { url });
	return {
		time: Number(result.time) || 0,
		site: Number(result.site) || 0,
		data: (result.data ?? {}) as TwikooCounterStats["data"],
	};
}

/** 访问量计数器列表（管理端导出接口；需要 Twikoo 管理员 token） */
export interface TwikooCounterItem {
	url: string;
	title?: string;
	time: number;
	created?: number;
	updated?: number;
}

export async function fetchTwikooCounters(): Promise<TwikooCounterItem[]> {
	const data = await exportTwikooCollection("counter");
	if (!Array.isArray(data)) return [];
	return data
		.filter(
			(item): item is Record<string, unknown> =>
				!!item && typeof item === "object",
		)
		.map((item) => ({
			url: typeof item.url === "string" ? item.url : "",
			title: typeof item.title === "string" ? item.title : undefined,
			time: Number(item.time) || 0,
			created: typeof item.created === "number" ? item.created : undefined,
			updated: typeof item.updated === "number" ? item.updated : undefined,
		}))
		.filter((item) => item.url !== "");
}
