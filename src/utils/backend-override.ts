/**
 * Debug 页的后端地址覆盖（运行时）。
 *
 * 构建时注入的 PUBLIC_* 后端地址会被烘焙进前端产物，调试时无法直接修改。
 * 这里把三处后端 API 地址的覆盖值存进 localStorage，发起请求时优先读取覆盖值，
 * 留空或非法时回落到构建配置：
 *  - auth：登录 / 账户 / 文章密钥后端基址（请求时拼接 /api/...）
 *  - twikoo：Twikoo 评论区 / 管理端后端地址
 *  - counter：MoeCounter 站点计数接口地址
 */

export type BackendEndpoint = "auth" | "twikoo" | "counter";

export type BackendOverrides = Record<BackendEndpoint, string>;

const STORAGE_KEY = "neon:backend_override";

const ENDPOINTS: readonly BackendEndpoint[] = ["auth", "twikoo", "counter"];

const EMPTY_OVERRIDES: BackendOverrides = { auth: "", twikoo: "", counter: "" };

/** 是否为可用的 http(s) 后端地址 */
export function isValidBackendUrl(value: string): boolean {
	try {
		const url = new URL(value);
		return url.protocol === "http:" || url.protocol === "https:";
	} catch {
		return false;
	}
}

function readRaw(): Record<string, unknown> {
	if (typeof localStorage === "undefined") return {};
	try {
		const raw = localStorage.getItem(STORAGE_KEY);
		if (!raw) return {};
		const parsed: unknown = JSON.parse(raw);
		return parsed && typeof parsed === "object"
			? (parsed as Record<string, unknown>)
			: {};
	} catch {
		return {};
	}
}

/** 读取全部覆盖值（仅保留合法的 http(s) 地址） */
export function getBackendOverrides(): BackendOverrides {
	const raw = readRaw();
	const out: BackendOverrides = { ...EMPTY_OVERRIDES };
	for (const kind of ENDPOINTS) {
		const value = raw[kind];
		if (typeof value === "string" && isValidBackendUrl(value.trim())) {
			out[kind] = value.trim();
		}
	}
	return out;
}

/** 读取单个覆盖值；未覆盖时返回空串 */
export function getBackendOverride(kind: BackendEndpoint): string {
	return getBackendOverrides()[kind];
}

function write(overrides: BackendOverrides): void {
	if (typeof localStorage === "undefined") return;
	try {
		localStorage.setItem(STORAGE_KEY, JSON.stringify(overrides));
	} catch {
		/* private mode / quota */
	}
}

/** 写入单个覆盖值；空串或非法地址等同于清除该覆盖 */
export function setBackendOverride(
	kind: BackendEndpoint,
	value: string,
): BackendOverrides {
	const next = getBackendOverrides();
	const trimmed = value.trim();
	next[kind] = isValidBackendUrl(trimmed) ? trimmed : "";
	write(next);
	return next;
}

/** 清除单个覆盖值 */
export function clearBackendOverride(kind: BackendEndpoint): BackendOverrides {
	const next = getBackendOverrides();
	next[kind] = "";
	write(next);
	return next;
}

/** 清除全部覆盖值 */
export function clearBackendOverrides(): void {
	if (typeof localStorage === "undefined") return;
	try {
		localStorage.removeItem(STORAGE_KEY);
	} catch {
		/* private mode */
	}
}

/** 解析最终使用的后端地址：覆盖值优先，其次构建时默认值（原样返回，不做路径改写）。 */
export function resolveBackendAddress(
	kind: BackendEndpoint,
	fallback: string,
): string {
	return getBackendOverride(kind) || fallback;
}
