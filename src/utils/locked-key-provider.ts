/**
 * Backend key provider for automatic unlocking of encrypted posts/resources.
 *
 * Signed-in users receive article keys (and independent resource keys) from
 * `${apiBase}/api/keys?build=<payload.build>`. Every build writes a random id
 * into its locked payload JSON and publishes a matching key table, so asking
 * for the build recorded in the payload guarantees the raw key matches that
 * payload even while the backend keeps the previous build for a 600s grace
 * window.
 *
 * The request is cached per build id for the page lifetime; a different build
 * id invalidates the cache automatically. Login/logout perform full-page
 * navigations so the cache never outlives the session.
 */
import { authConfig } from "@/config";
import { authHandoffReady, getAuthToken } from "@/utils/auth";
import { resolveBackendAddress } from "@/utils/backend-override";

export interface UnlockKey {
	id: string;
	rawKey: string;
	algorithm?: string;
	payload?: string;
	kind?: "post" | "resource";
	postHash?: string;
	title?: string;
	url?: string;
	name?: string;
}

interface KeyCacheEntry {
	build: string;
	keys: Promise<UnlockKey[]>;
}

let cached: KeyCacheEntry | null = null;

function apiBase(): string {
	return resolveBackendAddress("auth", authConfig.apiBase).replace(/\/+$/, "");
}

async function loadKeys(build: string): Promise<UnlockKey[]> {
	const base = apiBase();
	if (!base || typeof fetch === "undefined") return [];
	try {
		// Wait for the login handoff exchange (if this page load is a login
		// return) so the Bearer token is available before requesting keys.
		await authHandoffReady;
		const token = getAuthToken();
		const headers: Record<string, string> = { Accept: "application/json" };
		if (token) headers.Authorization = `Bearer ${token}`;
		const query = build ? `?build=${encodeURIComponent(build)}` : "";
		const response = await fetch(`${base}/api/keys${query}`, {
			credentials: "include",
			cache: "no-store",
			headers,
		});
		if (!response.ok) return [];
		const data = (await response.json()) as { keys?: unknown };
		if (!Array.isArray(data.keys)) return [];
		return data.keys.filter(
			(item): item is UnlockKey =>
				Boolean(item) &&
				typeof item === "object" &&
				typeof (item as UnlockKey).id === "string" &&
				typeof (item as UnlockKey).rawKey === "string",
		);
	} catch {
		return [];
	}
}

/** Keys visible to the signed-in user for `build`; empty when signed out or backend is down. */
export function fetchUnlockKeys(build?: string): Promise<UnlockKey[]> {
	const id = build || "";
	if (cached && cached.build === id) return cached.keys;
	const entry: KeyCacheEntry = { build: id, keys: loadKeys(id) };
	cached = entry;
	return entry.keys;
}

/** Drop the cached keys (e.g. after an in-page login/logout transition). */
export function clearUnlockKeys(): void {
	cached = null;
}

/** Exact key match by key id (post hash for posts, resource id for resources). */
export function keyById(keys: UnlockKey[], id: string): UnlockKey | undefined {
	if (!id) return undefined;
	return keys.find((key) => key.id === id);
}

/**
 * Key that unlocks a payload identified by `id`: exact key id first, then a
 * key whose owning article hash matches (locked post pages know the post hash).
 */
export function keyForPayload(
	keys: UnlockKey[],
	id: string,
): UnlockKey | undefined {
	return (
		keyById(keys, id) ??
		(id ? keys.find((key) => key.postHash === id) : undefined)
	);
}
