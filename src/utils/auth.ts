/**
 * Client-side auth state for the sign-in entry, /account and /admin panels.
 *
 * Data flow:
 *  - login/me/keys/users all come from the backend API (authConfig.apiBase).
 *  - Failures are surfaced to the caller so pages can show an error state;
 *    there is no local fake-data fallback.
 * Token is kept in localStorage so it survives swup navigation and reloads.
 */

import { get, type Writable, writable } from "svelte/store";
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
}

export interface BackendUser {
	id: string;
	username: string;
	nickname: string;
	role: "admin" | "user";
	avatar: string;
}

const TOKEN_KEY = "neon:auth_token";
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

export const token: Writable<string | null> = writable<string | null>(
	readStorage(TOKEN_KEY),
);
export const user: Writable<AuthUser | null> = writable<AuthUser | null>(
	storedUser(),
);
/** True once the initial /me restore attempt has finished. */
export const authReady: Writable<boolean> = writable<boolean>(false);

function setSession(nextToken: string | null, nextUser: AuthUser | null): void {
	token.set(nextToken);
	user.set(nextUser);
	writeStorage(TOKEN_KEY, nextToken);
	writeStorage(USER_KEY, nextUser ? JSON.stringify(nextUser) : null);
}

function apiUrl(path: string): string {
	const base = resolveBackendAddress("auth", authConfig.apiBase);
	if (!base) throw new Error("API base is not configured");
	return `${base}${path}`;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
	const current = get(token);
	const headers: Record<string, string> = {};
	if (init.body !== undefined) headers["Content-Type"] = "application/json";
	if (current) headers.Authorization = `Bearer ${current}`;
	const response = await fetch(apiUrl(path), {
		...init,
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

export async function login(
	username: string,
	password: string,
): Promise<AuthUser> {
	const data = await request<{ token: string; user: AuthUser }>(
		"/api/auth/login",
		{
			method: "POST",
			body: JSON.stringify({ username, password }),
		},
	);
	setSession(data.token, data.user);
	return data.user;
}

export function logout(): void {
	setSession(null, null);
	// No server-side session to revoke: HMAC tokens are stateless and short-lived.
}

/** Restore the session from a stored token; clears it if invalid/expired. */
export async function restoreSession(): Promise<void> {
	const current = get(token);
	if (!current) {
		authReady.set(true);
		return;
	}
	try {
		const data = await request<{ user: AuthUser }>("/api/auth/me");
		setSession(current, data.user);
	} catch (error) {
		// Only drop the cached session when the server rejects it (401);
		// transient network failures should not log the user out.
		if ((error as { status?: number })?.status === 401) {
			setSession(null, null);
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

/** Admin-only: full key table. Throws when the backend request fails. */
export async function fetchAllKeys(): Promise<ArticleKey[]> {
	const data = await request<{ keys: ArticleKey[] }>("/api/admin/keys");
	return Array.isArray(data.keys) ? data.keys.filter(isArticleKey) : [];
}

/** Admin-only: user list. Throws when the backend request fails. */
export async function fetchUsers(): Promise<BackendUser[]> {
	const data = await request<{ users: BackendUser[] }>("/api/admin/users");
	return Array.isArray(data.users) ? data.users.filter(isBackendUser) : [];
}
