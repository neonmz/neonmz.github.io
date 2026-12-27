/**
 * Client-side auth state for the sign-in entry, /account and /admin panels.
 *
 * Authentication is delegated to the SSO OIDC provider via the account backend:
 *  - `startSSOLogin()` navigates the browser to `${apiBase}/api/auth/login`,
 *    which performs the PKCE flow with SSO. The callback redirects back with a
 *    one-time `#acct_code=...` fragment which `authHandoffReady` exchanges via
 *    `POST /api/auth/exchange` for a session token.
 *  - The token is kept in localStorage and sent as `Authorization: Bearer` on
 *    account API calls. This is required because third-party cookies are
 *    blocked in private browsing / Safari ITP on cross-site deployments (the
 *    HttpOnly session cookie remains as a same-site fallback).
 *  - `restoreSession()` calls `/api/auth/me` (Bearer + credentials include), but
 *    only when a local session hint exists (cached user, token or in-flight
 *    login); anonymous page views skip the request entirely.
 *  - `logout()` clears local state (user, token, pending marker, unlock cache)
 *    and ends the account session via a POST to `/api/auth/logout` (no
 *    redirect). The SSO session is left untouched on purpose: SSO is an
 *    independent account service shared with other clients.
 *  - login/me/keys/users all come from the backend API (authConfig.apiBase).
 *    Failures are surfaced to the caller so pages can show an error state;
 *    there is no local fake-data fallback.
 */

import { type Writable, writable } from "svelte/store";
import { authConfig } from "@/config";
import { resolveBackendAddress } from "@/utils/backend-override";

export interface AuthUser {
	id: string;
	nickname: string;
	role: "admin" | "user";
	avatar: string;
	/** Own email (from /api/auth/me or exchange), used for avatar fallback. */
	email?: string | null;
}

export interface ArticleKey {
	id: string;
	rawKey: string;
	algorithm?: string;
	payload?: string;
	owners?: string[];
	/** `post` for article keys; `resource` for independent `::resource` keys. */
	kind?: "post" | "resource";
	/** Stable article hash used for admin assignments (key id for posts). */
	postHash?: string;
	title?: string;
	url?: string;
	name?: string;
}

export interface BackendUser {
	id: string;
	nickname: string;
	role: "admin" | "user";
	avatar: string;
}

/** One build-scoped key table cached by the backend (superseded builds expire after 600s). */
export interface ArticleKeyBuild {
	build: string;
	current: boolean;
	createdAt: number;
	expiresAt: number | null;
	keys: ArticleKey[];
}

export interface AdminKeyBuilds {
	currentBuild: string;
	keys: ArticleKey[];
	builds: ArticleKeyBuild[];
}

const USER_KEY = "neon:auth_user";
/** Bearer session token issued by the login handoff exchange. */
const TOKEN_KEY = "neon:auth_token";
/** Set right before the OIDC redirect so the return page still calls /me once. */
const AUTH_PENDING_KEY = "neon:auth_pending";

function readStorage(key: string): string | null {
	if (typeof localStorage === "undefined") return null;
	try {
		return localStorage.getItem(key);
	} catch {
		return null;
	}
}

function writeStorage(key: string, value: string | null): void {
	if (typeof localStorage === "undefined") return;
	try {
		if (value === null) localStorage.removeItem(key);
		else localStorage.setItem(key, value);
	} catch {
		/* private mode / quota */
	}
}

function storedUser(): AuthUser | null {
	const raw = readStorage(USER_KEY);
	if (!raw) return null;
	try {
		return JSON.parse(raw) as AuthUser;
	} catch {
		return null;
	}
}

function readToken(): string | null {
	return readStorage(TOKEN_KEY);
}

function writeToken(token: string | null): void {
	writeStorage(TOKEN_KEY, token);
}

/** Current Bearer session token (null when signed out). */
export function getAuthToken(): string | null {
	return readToken();
}

function readSessionStorage(key: string): string | null {
	if (typeof sessionStorage === "undefined") return null;
	try {
		return sessionStorage.getItem(key);
	} catch {
		return null;
	}
}

function writeSessionStorage(key: string, value: string | null): void {
	if (typeof sessionStorage === "undefined") return;
	try {
		if (value === null) sessionStorage.removeItem(key);
		else sessionStorage.setItem(key, value);
	} catch {
		/* private mode / quota */
	}
}

/**
 * Whether this browser may hold a backend session worth asking about: either
 * a previously restored user is cached locally, or an OIDC login redirect is
 * currently in flight (same-tab sessionStorage survives the SSO round trip).
 */
function hasSessionHint(): boolean {
	return (
		storedUser() !== null ||
		readToken() !== null ||
		readSessionStorage(AUTH_PENDING_KEY) !== null
	);
}

export const user: Writable<AuthUser | null> = writable<AuthUser | null>(
	storedUser(),
);
/** True once the initial /me restore attempt has finished. */
export const authReady: Writable<boolean> = writable<boolean>(false);

function setUser(nextUser: AuthUser | null): void {
	user.set(nextUser);
	writeStorage(USER_KEY, nextUser ? JSON.stringify(nextUser) : null);
}

function apiUrl(path: string): string {
	const base = resolveBackendAddress("auth", authConfig.apiBase);
	if (!base) throw new Error("API base is not configured");
	return `${base}${path}`;
}

/** Whether a backend URL is configured (build env or Debug override). */
export function hasBackend(): boolean {
	return Boolean(resolveBackendAddress("auth", authConfig.apiBase));
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
	const headers: Record<string, string> = {};
	if (init.body !== undefined) headers["Content-Type"] = "application/json";
	const token = readToken();
	if (token) headers.Authorization = `Bearer ${token}`;
	const response = await fetch(apiUrl(path), {
		...init,
		credentials: "include",
		headers: {
			...headers,
			...(init.headers as Record<string, string> | undefined),
		},
	});
	if (!response.ok) {
		let message = `HTTP ${response.status}`;
		try {
			const body = (await response.json()) as { error?: string };
			if (body?.error) message = body.error;
		} catch {
			/* keep status text */
		}
		const error = new Error(message) as Error & { status?: number };
		error.status = response.status;
		throw error;
	}
	return (await response.json()) as T;
}

function isAuthUser(value: unknown): value is AuthUser {
	if (!value || typeof value !== "object") return false;
	const item = value as Record<string, unknown>;
	return (
		typeof item.id === "string" &&
		typeof item.nickname === "string" &&
		(item.role === "admin" || item.role === "user") &&
		typeof item.avatar === "string" &&
		(item.email === undefined ||
			item.email === null ||
			typeof item.email === "string")
	);
}

/** Remove and return the one-time login handoff code from the URL fragment. */
function readHandoffCode(): string | null {
	if (typeof window === "undefined") return null;
	const params = new URLSearchParams(window.location.hash.replace(/^#/, ""));
	const code = params.get("acct_code");
	if (!code) return null;
	params.delete("acct_code");
	const rest = params.toString();
	try {
		window.history.replaceState(
			window.history.state,
			"",
			`${window.location.pathname}${window.location.search}${rest ? `#${rest}` : ""}`,
		);
	} catch {
		/* history unavailable: the code is still single-use */
	}
	return code;
}

async function exchangeHandoffCode(code: string): Promise<boolean> {
	try {
		const data = await request<{ token?: unknown; user?: unknown }>(
			"/api/auth/exchange",
			{
				method: "POST",
				body: JSON.stringify({ code }),
			},
		);
		if (typeof data.token !== "string" || !isAuthUser(data.user)) return false;
		writeToken(data.token);
		setUser(data.user);
		return true;
	} catch {
		return false;
	}
}

/**
 * Started as soon as this module is evaluated: consume a login handoff code
 * (`#acct_code=...`) from the callback fragment and exchange it for a Bearer
 * session token. Pages with locked content await this before requesting keys
 * so auto-unlock works right after the login redirect.
 */
export const authHandoffReady: Promise<void> =
	typeof window === "undefined"
		? Promise.resolve()
		: (async () => {
				const code = readHandoffCode();
				if (!code) return;
				const ok = await exchangeHandoffCode(code);
				if (ok) {
					writeSessionStorage(AUTH_PENDING_KEY, null);
					authReady.set(true);
				}
			})();

/** Navigate to the account backend, which starts the OIDC flow with SSO. */
export function startSSOLogin(returnTo?: string): void {
	const target =
		typeof window === "undefined"
			? returnTo
			: (returnTo ??
				`${window.location.origin}${window.location.pathname}${window.location.search}`);
	const url = new URL(apiUrl("/api/auth/login"));
	if (target) url.searchParams.set("return_to", target);
	// Remember in this tab that a login redirect is in flight so the page we
	// come back to still calls /api/auth/me once, even with no stored user yet.
	writeSessionStorage(AUTH_PENDING_KEY, "1");
	window.location.assign(url.toString());
}

/**
 * Clear local state and end the account session without leaving the page.
 *
 * Uses `POST /api/auth/logout`, whose JSON branch clears the HttpOnly session
 * cookie and returns `{ ok: true }` instead of redirecting. The SSO session is
 * deliberately NOT ended: SSO is an independent account service that may serve
 * other clients too, so signing out of this site must not sign out of SSO.
 * (The backend still supports the RP-initiated `GET /api/auth/logout` redirect
 * to SSO's end_session_endpoint for callers that explicitly want that.)
 */
export async function logout(): Promise<void> {
	const token = readToken();
	setUser(null);
	writeToken(null);
	writeSessionStorage(AUTH_PENDING_KEY, null);
	// Dynamic import avoids a static auth <-> locked-key-provider cycle (the key
	// provider imports authHandoffReady/getAuthToken from this module).
	void import("@/utils/locked-key-provider")
		.then(({ clearUnlockKeys }) => clearUnlockKeys())
		.catch(() => {});
	void import("@/utils/twikoo-identity")
		.then(({ clearTwikooIdentity }) => clearTwikooIdentity())
		.catch(() => {});
	if (!hasBackend()) return;
	try {
		const headers: Record<string, string> = {};
		if (token) headers.Authorization = `Bearer ${token}`;
		await request<{ ok: boolean }>("/api/auth/logout", {
			method: "POST",
			headers,
		});
	} catch {
		// Local state is already cleared; ignore network failures so the UI
		// still shows signed-out (the session expires on its own).
	}
}

/**
 * Restore the session from the Bearer token or HttpOnly backend cookie; clears
 * it if invalid/expired.
 *
 * Anonymous visitors have neither a cached user, a token, nor an in-flight
 * login marker, so skip the /api/auth/me round trip entirely: no serverless
 * invocation, no MongoDB read and no 401 in the console for every anonymous
 * page view. A cookie-only session whose localStorage was wiped is recovered
 * the next time the user clicks sign in (SSO re-authenticates silently).
 */
export async function restoreSession(): Promise<void> {
	await authHandoffReady;
	if (!hasBackend() || !hasSessionHint()) {
		authReady.set(true);
		return;
	}
	try {
		const data = await request<{ user: AuthUser }>("/api/auth/me");
		if (!isAuthUser(data.user)) throw new Error("invalid_user");
		setUser(data.user);
	} catch (error) {
		// Only drop the cached session when the server rejects it (401);
		// transient network failures should not log the user out.
		if ((error as { status?: number })?.status === 401) {
			setUser(null);
			writeToken(null);
		}
	} finally {
		writeSessionStorage(AUTH_PENDING_KEY, null);
		authReady.set(true);
	}
}

function isArticleKey(value: unknown): value is ArticleKey {
	if (!value || typeof value !== "object") return false;
	const item = value as Record<string, unknown>;
	return typeof item.id === "string" && typeof item.rawKey === "string";
}

/** Keys visible to the signed-in user. Throws when the backend request fails. */
export async function fetchMyKeys(): Promise<ArticleKey[]> {
	const data = await request<{ keys: ArticleKey[] }>("/api/keys");
	return Array.isArray(data.keys) ? data.keys.filter(isArticleKey) : [];
}

function isBackendUser(value: unknown): value is BackendUser {
	if (!value || typeof value !== "object") return false;
	const item = value as Record<string, unknown>;
	return (
		typeof item.id === "string" &&
		typeof item.nickname === "string" &&
		(item.role === "admin" || item.role === "user")
	);
}

/** Admin-only: key tables grouped by build id. Throws when the backend request fails. */
export async function fetchAdminKeyBuilds(): Promise<AdminKeyBuilds> {
	const data = await request<{
		currentBuild?: unknown;
		keys?: unknown;
		builds?: unknown;
	}>("/api/admin/keys");
	const builds: ArticleKeyBuild[] = Array.isArray(data.builds)
		? data.builds.flatMap((entry) => {
				if (!entry || typeof entry !== "object") return [];
				const item = entry as Record<string, unknown>;
				if (typeof item.build !== "string") return [];
				return [
					{
						build: item.build,
						current: item.current === true,
						createdAt: typeof item.createdAt === "number" ? item.createdAt : 0,
						expiresAt:
							typeof item.expiresAt === "number" ? item.expiresAt : null,
						keys: Array.isArray(item.keys)
							? item.keys.filter(isArticleKey)
							: [],
					},
				];
			})
		: [];
	const keys = Array.isArray(data.keys) ? data.keys.filter(isArticleKey) : [];
	return {
		currentBuild:
			typeof data.currentBuild === "string" ? data.currentBuild : "",
		keys,
		builds: builds.length
			? builds
			: keys.length
				? [{ build: "", current: true, createdAt: 0, expiresAt: null, keys }]
				: [],
	};
}

/** Admin-only: current build's key table. Throws when the backend request fails. */
export async function fetchAllKeys(): Promise<ArticleKey[]> {
	return (await fetchAdminKeyBuilds()).keys;
}

/** Admin-only: user list. Throws when the backend request fails. */
export async function fetchUsers(): Promise<BackendUser[]> {
	const data = await request<{ users: BackendUser[] }>("/api/admin/users");
	return Array.isArray(data.users) ? data.users.filter(isBackendUser) : [];
}

/**
 * Admin-only: replace the allowlist of one article (keyed by post hash).
 * Assignments live in the backend separately from the build-published key
 * table, so they survive rebuilds even though raw keys change every build.
 */
export async function setPostAssignment(
	postHash: string,
	owners: string[],
): Promise<string[]> {
	const data = await request<{ owners?: string[] }>("/api/admin/assignments", {
		method: "POST",
		body: JSON.stringify({ postHash, owners }),
	});
	return Array.isArray(data.owners) ? data.owners : [];
}
