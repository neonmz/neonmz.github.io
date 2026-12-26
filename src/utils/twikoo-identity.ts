/**
 * account 签发的 Twikoo 身份令牌（ES256 JWT）客户端缓存。
 *
 * - user scope：日常评论/删除/合并使用；管理员默认也拿 user 令牌（带 blogger 标记）。
 * - admin scope：仅管理面板打开时按需获取，短 TTL；是 Twikoo 管理事件的唯一依据。
 * - 令牌只存在内存（不落 localStorage），临近过期自动续签；登出时清空。
 * - 管理令牌存在时普通请求也优先使用它（admin 是 user 的超集），避免同页混用两个令牌。
 */
import { authConfig } from "@/config";
import { getAuthToken } from "@/utils/auth";
import { resolveBackendAddress } from "@/utils/backend-override";

export type TwikooIdentityScope = "user" | "admin";

interface TokenEntry {
	token: string;
	expiresAt: number;
}

const REFRESH_SKEW_MS = 30_000;

const cache: Record<TwikooIdentityScope, TokenEntry | null> = {
	user: null,
	admin: null,
};
const inflight: Partial<Record<TwikooIdentityScope, Promise<string | null>>> =
	{};

function identityUrl(): string | null {
	const base = resolveBackendAddress("auth", authConfig.apiBase);
	return base ? `${base}/api/twikoo/identity` : null;
}

function validEntry(scope: TwikooIdentityScope): TokenEntry | null {
	const entry = cache[scope];
	if (!entry) return null;
	return entry.expiresAt - REFRESH_SKEW_MS > Date.now() ? entry : null;
}

async function fetchToken(scope: TwikooIdentityScope): Promise<string | null> {
	const authToken = getAuthToken();
	if (!authToken) {
		cache[scope] = null;
		return null;
	}
	const url = identityUrl();
	if (!url) return null;
	try {
		const response = await fetch(url, {
			method: "POST",
			credentials: "include",
			headers: {
				"Content-Type": "application/json",
				Authorization: `Bearer ${authToken}`,
			},
			body: JSON.stringify({ scope }),
		});
		if (!response.ok) {
			if (response.status === 401 || response.status === 403) {
				cache[scope] = null;
			}
			return null;
		}
		const data = (await response.json()) as {
			token?: unknown;
			expiresAt?: unknown;
		};
		if (typeof data.token !== "string" || !data.token) return null;
		const expiresAt =
			typeof data.expiresAt === "number" ? data.expiresAt : Date.now() + 60_000;
		cache[scope] = { token: data.token, expiresAt };
		return data.token;
	} catch {
		return null;
	}
}

/** Get a cached (or freshly fetched) identity token for Twikoo. */
export async function getTwikooIdentityToken(
	scope: TwikooIdentityScope = "user",
	options: { force?: boolean } = {},
): Promise<string | null> {
	// 管理面板打开期间 admin 令牌是 user 的超集，普通请求也复用它，避免批处理混用令牌。
	if (scope === "user" && !options.force) {
		const admin = validEntry("admin");
		if (admin) return admin.token;
	}
	if (!options.force) {
		const cached = validEntry(scope);
		if (cached) return cached.token;
		const pending = inflight[scope];
		if (pending) return pending;
	}
	const promise = fetchToken(scope).finally(() => {
		if (inflight[scope] === promise) delete inflight[scope];
	});
	inflight[scope] = promise;
	return promise;
}

/** Drop cached identity tokens (all scopes, or one) on logout / 1025 retry. */
export function clearTwikooIdentity(scope?: TwikooIdentityScope): void {
	if (scope) {
		cache[scope] = null;
		delete inflight[scope];
		return;
	}
	cache.user = null;
	cache.admin = null;
	delete inflight.user;
	delete inflight.admin;
}
