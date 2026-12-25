import {
	LOCKED_RESOURCE_MARKER,
	LOCKED_RESOURCE_ROUTE,
	type LockedAsset,
	type LockedDocument,
} from "./locked-asset-format";

interface LockedSessionEntry {
	path: string;
	resources: Map<string, LockedAsset>;
}

export interface LockedSession {
	session: string;
	prefix: string;
	clear: () => void;
}

const sessions: Map<string, LockedSessionEntry> = new Map();
let listeningContainer: ServiceWorkerContainer | undefined;
let windowListenersInstalled = false;
let clearPrevious: (() => void) | undefined;

function pagePath(): string {
	return location.pathname.replace(/\/(?:index\.html)?$/, "");
}

async function waitForController(
	container: ServiceWorkerContainer,
): Promise<ServiceWorker> {
	const current = container.controller;
	if (current) return current;
	return new Promise((resolve, reject) => {
		const timeout = window.setTimeout(() => {
			container.removeEventListener("controllerchange", onChange);
			reject(new Error("Resource worker is not controlling the page"));
		}, 8000);
		function onChange(): void {
			const controller = container.controller;
			if (!controller) return;
			container.removeEventListener("controllerchange", onChange);
			clearTimeout(timeout);
			resolve(controller);
		}
		container.addEventListener("controllerchange", onChange);
		onChange();
	});
}

async function checkWorker(worker: ServiceWorker): Promise<void> {
	const channel = new MessageChannel();
	try {
		await new Promise<void>((resolve, reject) => {
			const timeout = window.setTimeout(
				() => reject(new Error("Resource worker is unavailable")),
				2500,
			);
			channel.port1.onmessage = () => {
				clearTimeout(timeout);
				resolve();
			};
			worker.postMessage({ type: "locked-resource-ping" }, [channel.port2]);
		});
	} finally {
		channel.port1.close();
	}
}

function pruneSessions(): void {
	const current = pagePath();
	for (const [session, entry] of sessions) {
		if (entry.path !== current) sessions.delete(session);
	}
}

function onSessionLookup(event: MessageEvent): void {
	const data = event.data;
	if (
		event.source !== listeningContainer?.controller ||
		data?.type !== "locked-resource-lookup"
	)
		return;
	const entry = sessions.get(data.session);
	if (!entry || entry.path !== pagePath()) return;
	event.ports[0]?.postMessage(entry.resources.get(data.id) ?? null);
}

function ensureSessionListener(container: ServiceWorkerContainer): void {
	if (listeningContainer === container) return;
	if (listeningContainer) {
		listeningContainer.removeEventListener("message", onSessionLookup);
	}
	listeningContainer = container;
	container.addEventListener("message", onSessionLookup);
	if (windowListenersInstalled) return;
	windowListenersInstalled = true;
	window.addEventListener("pagehide", () => sessions.clear());
	document.addEventListener("astro:page-load", pruneSessions);
}

/**
 * Register one or more sealed assets for the current page and return the URL
 * prefix the Service Worker serves them under. The page answers the SW's
 * `locked-resource-lookup` with the key material, so a session is only usable
 * while this page stays alive on the same path.
 */
export async function createLockedSession(
	assets: LockedAsset[],
): Promise<LockedSession> {
	const container = navigator.serviceWorker;
	if (!container) throw new Error("Resource worker is unavailable");
	await checkWorker(await waitForController(container));
	ensureSessionListener(container);
	const session = crypto.randomUUID();
	const path = pagePath();
	const resources = new Map(assets.map((asset) => [asset.id, asset]));
	sessions.set(session, { path, resources });
	let cleared = false;
	return {
		session,
		prefix: `${LOCKED_RESOURCE_ROUTE + session}/`,
		clear: () => {
			if (cleared) return;
			cleared = true;
			sessions.delete(session);
		},
	};
}

export async function fetchLockedAssetBlob(
	prefix: string,
	asset: LockedAsset,
): Promise<Blob> {
	const response = await fetch(`${prefix}${asset.id}`, { cache: "no-store" });
	if (!response.ok) throw new Error("Locked attachment unavailable");
	return response.blob();
}

export async function openLockedDocument({
	html,
	assets,
}: LockedDocument): Promise<string> {
	if (!assets.length || !html.includes(LOCKED_RESOURCE_MARKER))
		throw new Error("Invalid locked document");
	const lockedSession = await createLockedSession(assets);
	const prefix = lockedSession.prefix;
	clearPrevious?.();
	const path = pagePath();
	const resources = new Map(assets.map((asset) => [asset.id, asset]));
	const loadError = document.getElementById("locked-root")?.dataset.msgLoad;
	const downloads = new WeakSet<HTMLAnchorElement>();
	const observer = new MutationObserver(() => {
		if (pagePath() !== path) clear();
		else document.addEventListener("click", onDownload, true);
	});

	function clear(): void {
		window.removeEventListener("pagehide", clear);
		document.removeEventListener("click", onDownload, true);
		observer.disconnect();
		resources.clear();
		lockedSession.clear();
	}

	function onDownload(event: MouseEvent): void {
		const link =
			event.target instanceof Element
				? event.target.closest<HTMLAnchorElement>("a[download]")
				: null;
		if (
			!link ||
			link.origin !== location.origin ||
			!link.pathname.startsWith(prefix)
		)
			return;
		const asset = resources.get(link.pathname.slice(prefix.length));
		if (!asset) return;
		event.preventDefault();
		if (downloads.has(link)) return;
		downloads.add(link);
		// Browser download navigations may bypass a page's service worker.
		void (async () => {
			try {
				const blob = await fetchLockedAssetBlob(prefix, asset);
				if (pagePath() !== path || !resources.has(asset.id)) return;
				const url = URL.createObjectURL(blob);
				const save = document.createElement("a");
				save.href = url;
				save.download = link.download || asset.name;
				save.click();
				setTimeout(() => URL.revokeObjectURL(url), 1000);
			} catch {
				if (loadError) {
					const status = document.createElement("span");
					status.setAttribute("role", "alert");
					status.textContent = loadError;
					link.after(status);
				}
			} finally {
				downloads.delete(link);
			}
		})();
	}

	clearPrevious = clear;
	window.addEventListener("pagehide", clear, { once: true });
	document.addEventListener("click", onDownload, true);
	observer.observe(document, { childList: true, subtree: true });
	return html.replaceAll(LOCKED_RESOURCE_MARKER, prefix);
}
