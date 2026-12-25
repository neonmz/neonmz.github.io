import { getCurrentLanguage, translate } from "@i18n/client";
import I18nKey from "@i18n/i18nKey";
import type { LockedAsset } from "./locked-asset-format";
import {
	createLockedSession,
	fetchLockedAssetBlob,
	type LockedSession,
} from "./locked-assets";
import {
	decryptText,
	decryptTextWithRawKey,
	LOCKED_DECRYPT_ERROR,
	type LockedPayload,
	parseRawKey,
} from "./locked-crypto";
import { fetchUnlockKeys, type UnlockKey } from "./locked-key-provider";
import { lockedPayloadUrl } from "./locked-urls";

type ResourceMode = "download" | "open";

/** Decrypted asset descriptor, including display fields hidden before unlock. */
interface ResourceDescriptor extends LockedAsset {
	displayName?: string;
	description?: string;
	sizeLabel?: string;
	badge?: string;
	mode?: ResourceMode;
}

interface CardState {
	busy: boolean;
	downloading: boolean;
	errorKey: I18nKey | null;
	unlocked: { asset: ResourceDescriptor; session: LockedSession } | null;
	/** Backend-key auto-unlock already attempted (prevents retry loops). */
	autoTried: boolean;
}

const states: WeakMap<HTMLElement, CardState> = new WeakMap();

const ICONS: Record<ResourceMode, string> = {
	download:
		"M480-320 280-520l56-58 104 104v-326h80v326l104-104 56 58-200 200ZM240-160q-33 0-56.5-23.5T160-240v-120h80v120h480v-120h80v120q0 33-23.5 56.5T720-160H240Z",
	open: "M200-120q-33 0-56.5-23.5T120-200v-560q0-33 23.5-56.5T200-840h280v80H200v560h560v-280h80v280q0 33-23.5 56.5T760-120H200Zm188-212-56-56 372-372H560v-80h280v280h-80v-144L388-332Z",
};

const ACTION_CLASS =
	"no-styling flex shrink-0 items-center gap-1.5 text-xs font-medium text-[var(--primary)]";

function stateOf(card: HTMLElement): CardState {
	let state = states.get(card);
	if (!state) {
		state = {
			busy: false,
			downloading: false,
			errorKey: null,
			unlocked: null,
			autoTried: false,
		};
		states.set(card, state);
	}
	return state;
}

function t(key: I18nKey): string {
	return translate(key, getCurrentLanguage());
}

function showError(card: HTMLElement, key: I18nKey): void {
	const state = stateOf(card);
	state.errorKey = key;
	const errorEl = card.querySelector<HTMLElement>(
		"[data-locked-resource-error]",
	);
	if (!errorEl) return;
	errorEl.textContent = t(key);
	errorEl.classList.remove("hidden");
}

function clearError(card: HTMLElement): void {
	const state = stateOf(card);
	state.errorKey = null;
	const errorEl = card.querySelector<HTMLElement>(
		"[data-locked-resource-error]",
	);
	if (errorEl) errorEl.classList.add("hidden");
}

function actionAnchor(
	mode: ResourceMode,
	href: string,
	fileName: string,
): HTMLAnchorElement {
	const anchor = document.createElement("a");
	anchor.className = ACTION_CLASS;
	anchor.href = href;
	anchor.dataset.lockedResourceAction = mode;
	anchor.setAttribute("data-no-swup", "");
	if (mode === "download") anchor.download = fileName;
	else {
		anchor.target = "_blank";
		anchor.rel = "noopener noreferrer";
	}

	const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
	svg.setAttribute("class", "h-4 w-4 shrink-0 fill-current");
	svg.setAttribute("viewBox", "0 -960 960 960");
	svg.setAttribute("aria-hidden", "true");
	const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
	path.setAttribute("d", ICONS[mode]);
	svg.append(path);

	const key =
		mode === "download" ? I18nKey.resourceDownload : I18nKey.resourceOpen;
	const label = document.createElement("span");
	label.dataset.i18nKey = key;
	label.textContent = t(key);

	anchor.append(svg, label);
	return anchor;
}

async function downloadUnlocked(card: HTMLElement): Promise<void> {
	const state = stateOf(card);
	if (!state.unlocked || state.downloading) return;
	state.downloading = true;
	clearError(card);
	try {
		const { asset, session } = state.unlocked;
		const blob = await fetchLockedAssetBlob(session.prefix, asset);
		const fileName = card.dataset.fileName || asset.name;
		const url = URL.createObjectURL(blob);
		const save = document.createElement("a");
		save.href = url;
		save.download = fileName;
		save.click();
		setTimeout(() => URL.revokeObjectURL(url), 1000);
	} catch {
		showError(card, I18nKey.lockedLoadFailed);
	} finally {
		state.downloading = false;
	}
}

/** Reveal an unlocked resource card (metadata, download/open action, preview). */
function revealUnlocked(
	card: HTMLElement,
	form: HTMLFormElement | null,
	input: HTMLInputElement | null,
	asset: ResourceDescriptor,
	session: LockedSession,
): void {
	if (input) input.value = "";
	form?.classList.add("hidden");
	form?.classList.remove("flex");

	if (card.dataset.metaHidden === "true") {
		const nameEl = card.querySelector<HTMLElement>(
			"[data-locked-resource-name]",
		);
		if (nameEl) {
			nameEl.removeAttribute("data-i18n-key");
			nameEl.textContent = asset.displayName || asset.name;
		}
		const metaEl = card.querySelector<HTMLElement>(
			"[data-locked-resource-meta]",
		);
		if (metaEl) {
			const meta = [asset.description, asset.sizeLabel]
				.filter(Boolean)
				.join(" · ");
			metaEl.textContent = meta;
			metaEl.classList.toggle("hidden", meta.length === 0);
		}
		const badgeEl = card.querySelector<HTMLElement>(
			"[data-locked-resource-badge]",
		);
		if (badgeEl && asset.badge) {
			badgeEl.removeAttribute("data-i18n-key");
			badgeEl.textContent = asset.badge;
		}
	}

	const mode: ResourceMode =
		asset.mode ?? (card.dataset.mode === "open" ? "open" : "download");
	const fileName = card.dataset.fileName || asset.name;
	const anchor = actionAnchor(mode, session.prefix + asset.id, fileName);
	const trigger = card.querySelector<HTMLElement>(
		"[data-locked-resource-trigger]",
	);
	if (trigger) trigger.replaceWith(anchor);
	else
		card
			.querySelector<HTMLElement>("[data-locked-resource-row]")
			?.append(anchor);

	// 解锁后开放内联预览：把会话地址填到预览按钮上并显示按钮行
	//（构建期按钮行整体隐藏，href 也不存在——会话地址只有解锁后才有）。
	const previewButton = card.querySelector<HTMLButtonElement>(
		"[data-resource-preview-locked]",
	);
	if (previewButton) {
		previewButton.dataset.resourcePreview = session.prefix + asset.id;
		delete previewButton.dataset.resourcePreviewLocked;
		card
			.querySelector<HTMLElement>("[data-resource-preview-row]")
			?.classList.remove("hidden");
	}
}

function parseDescriptor(text: string, id: string): ResourceDescriptor {
	let asset: ResourceDescriptor;
	try {
		asset = JSON.parse(text) as ResourceDescriptor;
	} catch {
		throw new Error(LOCKED_DECRYPT_ERROR);
	}
	if (
		!asset ||
		asset.id !== id ||
		typeof asset.key !== "string" ||
		typeof asset.size !== "number" ||
		typeof asset.type !== "string" ||
		typeof asset.name !== "string"
	) {
		throw new Error(LOCKED_DECRYPT_ERROR);
	}
	return asset;
}

interface DescriptorPayload {
	metaUrl: string;
	payload: LockedPayload;
}

async function fetchDescriptorPayload(id: string): Promise<DescriptorPayload> {
	const metaUrl = lockedPayloadUrl(id);
	const response = await fetch(metaUrl);
	if (!response.ok) throw new Error(`metadata ${response.status}`);
	return {
		metaUrl,
		payload: (await response.json()) as LockedPayload,
	};
}

async function unlockCard(
	card: HTMLElement,
	form: HTMLFormElement,
): Promise<void> {
	const state = stateOf(card);
	if (state.busy || state.unlocked) return;
	const input = form.querySelector<HTMLInputElement>("input");
	const submit = form.querySelector<HTMLButtonElement>('button[type="submit"]');
	const password = input?.value ?? "";
	if (!password) {
		input?.focus();
		return;
	}

	state.busy = true;
	clearError(card);
	if (input) input.disabled = true;
	if (submit) {
		submit.disabled = true;
		submit.textContent = t(I18nKey.lockedUnlocking);
	}

	try {
		const id = card.dataset.resourceId;
		if (!id) throw new Error("Missing resource id");
		const { metaUrl, payload } = await fetchDescriptorPayload(id);
		const text = await decryptText(payload, password, metaUrl);
		const asset = parseDescriptor(text, id);
		const session = await createLockedSession([asset]);
		state.unlocked = { asset, session };
		state.errorKey = null;
		revealUnlocked(card, form, input, asset, session);

		// Unlock only reveals the download/open action; the user triggers the
		// actual download or inline open separately by clicking the anchor.
	} catch (error) {
		const wrongPassword =
			error instanceof Error && error.message === LOCKED_DECRYPT_ERROR;
		showError(
			card,
			wrongPassword ? I18nKey.lockedWrongPassword : I18nKey.lockedLoadFailed,
		);
	} finally {
		state.busy = false;
		if (input) input.disabled = false;
		if (submit) {
			submit.disabled = false;
			submit.textContent = t(I18nKey.lockedUnlock);
		}
	}
}

/**
 * Auto-unlock a resource card with the signed-in user's backend key (exact
 * resource-id match; the server only delivers keys for articles assigned to
 * the user). Silent on failure so the password form remains usable.
 */
async function autoUnlockCard(
	card: HTMLElement,
	keys: UnlockKey[],
	preloaded?: DescriptorPayload,
): Promise<void> {
	const state = stateOf(card);
	if (state.busy || state.unlocked || state.autoTried) return;
	const id = card.dataset.resourceId;
	if (!id) return;
	const key = keys.find((item) => item.id === id);
	if (!key) return;
	state.autoTried = true;
	state.busy = true;
	try {
		const rawKey = parseRawKey(key.rawKey);
		if (!rawKey) throw new Error(LOCKED_DECRYPT_ERROR);
		const { metaUrl, payload } =
			preloaded ?? (await fetchDescriptorPayload(id));
		const text = await decryptTextWithRawKey(payload, rawKey, metaUrl);
		const asset = parseDescriptor(text, id);
		const session = await createLockedSession([asset]);
		state.unlocked = { asset, session };
		state.errorKey = null;
		const form = card.querySelector<HTMLFormElement>(
			"[data-locked-resource-form]",
		);
		const input = form?.querySelector<HTMLInputElement>("input") ?? null;
		revealUnlocked(card, form, input, asset, session);
	} catch {
		// Stale/revoked key or unavailable worker: keep manual password unlock.
	} finally {
		state.busy = false;
	}
}

async function doAutoUnlockAll(): Promise<void> {
	const cards = Array.from(
		document.querySelectorAll<HTMLElement>("[data-locked-resource]"),
	).filter((card) => {
		const state = stateOf(card);
		return !state.unlocked && !state.busy && !state.autoTried;
	});
	if (!cards.length) return;

	// Read each descriptor once to learn its build id, then fetch keys per
	// distinct build (normally one request per page). Descriptors sit under a
	// build-scoped path so normal browser HTTP caching is safe.
	const descriptors = new Map<HTMLElement, DescriptorPayload>();
	await Promise.all(
		cards.map(async (card) => {
			const id = card.dataset.resourceId;
			if (!id) return;
			try {
				descriptors.set(card, await fetchDescriptorPayload(id));
			} catch {
				// Leave this card for manual password unlock.
			}
		}),
	);
	if (!descriptors.size) return;

	const builds = new Set<string>();
	for (const descriptor of descriptors.values()) {
		builds.add(descriptor.payload.build || "");
	}
	const keysByBuild = new Map<string, UnlockKey[]>();
	await Promise.all(
		[...builds].map(async (build) => {
			keysByBuild.set(build, await fetchUnlockKeys(build));
		}),
	);

	await Promise.all(
		cards.map((card) => {
			const descriptor = descriptors.get(card);
			if (!descriptor) return Promise.resolve();
			const keys = keysByBuild.get(descriptor.payload.build || "") ?? [];
			// No matching backend key: mark done so repeated astro:page-load /
			// locked:content events do not re-fetch descriptors for this card.
			if (!keys.some((item) => item.id === card.dataset.resourceId)) {
				stateOf(card).autoTried = true;
				return Promise.resolve();
			}
			return autoUnlockCard(card, keys, descriptor);
		}),
	);
}

function onClick(event: MouseEvent): void {
	const target = event.target;
	if (!(target instanceof Element)) return;

	const trigger = target.closest<HTMLElement>("[data-locked-resource-trigger]");
	if (trigger) {
		const card = trigger.closest<HTMLElement>("[data-locked-resource]");
		const form = card?.querySelector<HTMLFormElement>(
			"[data-locked-resource-form]",
		);
		if (!card || !form) return;
		form.classList.remove("hidden");
		form.classList.add("flex");
		form.querySelector<HTMLInputElement>("input")?.focus();
		return;
	}

	const action = target.closest<HTMLAnchorElement>(
		"[data-locked-resource-action]",
	);
	if (!action) return;
	const card = action.closest<HTMLElement>("[data-locked-resource]");
	if (!card) return;
	if (action.dataset.lockedResourceAction === "download") {
		event.preventDefault();
		void downloadUnlocked(card);
	}
	// Open mode lets the browser navigate to the SW route inline.
}

function onSubmit(event: Event): void {
	const form =
		event.target instanceof Element
			? event.target.closest<HTMLFormElement>("[data-locked-resource-form]")
			: null;
	if (!form) return;
	event.preventDefault();
	const card = form.closest<HTMLElement>("[data-locked-resource]");
	if (!card) return;
	void unlockCard(card, form);
}

function syncCards(): void {
	for (const card of document.querySelectorAll<HTMLElement>(
		"[data-locked-resource]",
	)) {
		const state = states.get(card);
		const input = card.querySelector<HTMLInputElement>(
			"[data-locked-resource-form] input",
		);
		if (input) {
			input.placeholder = t(I18nKey.lockedPassword);
			input.setAttribute("aria-label", t(I18nKey.lockedPassword));
		}
		const submit = card.querySelector<HTMLButtonElement>(
			'[data-locked-resource-form] button[type="submit"]',
		);
		if (submit) {
			submit.textContent = t(
				state?.busy ? I18nKey.lockedUnlocking : I18nKey.lockedUnlock,
			);
		}
		const triggerLabel = card.querySelector<HTMLElement>(
			"[data-locked-resource-trigger] [data-i18n-key]",
		);
		if (triggerLabel) triggerLabel.textContent = t(I18nKey.lockedUnlock);
		const actionLabel = card.querySelector<HTMLElement>(
			"[data-locked-resource-action] [data-i18n-key]",
		);
		if (actionLabel) {
			actionLabel.textContent = t(
				card.querySelector<HTMLElement>("[data-locked-resource-action]")
					?.dataset.lockedResourceAction === "open"
					? I18nKey.resourceOpen
					: I18nKey.resourceDownload,
			);
		}
		const errorEl = card.querySelector<HTMLElement>(
			"[data-locked-resource-error]",
		);
		if (errorEl && state?.errorKey) {
			errorEl.textContent = t(state.errorKey);
		}
	}
}

let autoUnlockPending: Promise<void> | null = null;

function autoUnlockAll(): Promise<void> {
	if (autoUnlockPending) return autoUnlockPending;
	autoUnlockPending = doAutoUnlockAll().finally(() => {
		autoUnlockPending = null;
	});
	return autoUnlockPending;
}

/** Bind delegated handlers once; works for static pages and injected HTML. */
export function initEncryptedResources(): void {
	const flag = document as Document & { __encryptedResourcesBound?: boolean };
	if (flag.__encryptedResourcesBound) return;
	flag.__encryptedResourcesBound = true;
	document.addEventListener("click", onClick);
	document.addEventListener("submit", onSubmit);
	document.addEventListener("i18n:change", syncCards);
	document.addEventListener("astro:page-load", () => void autoUnlockAll());
	document.addEventListener("locked:content", () => void autoUnlockAll());
	syncCards();
	void autoUnlockAll();
}
