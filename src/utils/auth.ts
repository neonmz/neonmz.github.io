/**
 * Client-side auth state for the sign-in entry, /account and /admin panels.
 *
 * Authentication is delegated to the SSO OIDC provider via the account backend:
 *  - `startSSOLogin()` navigates the browser to `${apiBase}/api/auth/login`,
 *    which performs the PKCE flow with SSO and sets an HttpOnly session cookie.
 *  - `restoreSession()` calls `/api/auth/me` with `credentials: "include"`.
 *  - `logout()` clears local state and navigates to `/api/auth/logout`, ending
 *    both the account session and the SSO session.
 *  - login/me/keys/users all come from the backend API (authConfig.apiBase).
 *    Failures are surfaced to the caller so pages can show an error state;
 *    there is no local fake-data fallback.
 */

import { type Writable, writable } from "svelte/store";
import { authConfig } from "@/config";
import { resolveBackendAddress } from "@/utils/backend-override";

export interface AuthUser {
	id: string;
	username: string;
	nickname: string;
	role: "admin" | "user";
	avatar: string;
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
	username: string;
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

/** Navigate to the account backend, which starts the OIDC flow with SSO. */
export function startSSOLogin(returnTo?: string): void {
	const target =
		typeof window === "undefined"
			? returnTo
			: (returnTo ??
				`${window.location.origin}${window.location.pathname}${window.location.search}`);
	const url = new URL(apiUrl("/api/auth/login"));
	if (target) url.searchParams.set("return_to", target);
	window.location.assign(url.toString());
}

/** Clear local state and end both the account session and the SSO session. */
export function logout(): void {
	setUser(null);
	// SSO matches post_logout_redirect_uri exactly against SSO_CLIENTS, so use
	// the bare frontend origin (not the current page path).
	const returnTo =
		typeof window === "undefined" ? undefined : window.location.origin;
	const url = new URL(apiUrl("/api/auth/logout"));
	if (returnTo) url.searchParams.set("return_to", returnTo);
	window.location.assign(url.toString());
}

/** Restore the session from the HttpOnly backend cookie; clears it if invalid/expired. */
export async function restoreSession(): Promise<void> {
	try {
		const data = await request<{ user: AuthUser }>("/api/auth/me");
		setUser(data.user);
	} catch (error) {
		// Only drop the cached user when the server rejects the session (401);
		// transient network failures should not log the user out.
		if ((error as { status?: number })?.status === 401) {
			setUser(null);
		}
	} finally {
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
		typeof item.username === "string" &&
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
