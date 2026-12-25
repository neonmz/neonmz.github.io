/**
 * Client-side controller for locked-post pages (`#locked-root`).
 *
 * Loaded globally (via EncryptedResource.astro in MainGridLayout) so it also
 * runs after swup soft navigations: Astro page scripts are cached ES modules
 * and swup does not re-execute them, and swup v4 emits no `swup:*` DOM events
 * (`@swup/astro` dispatches `astro:page-load` on `page:view` instead).
 *
 * Backend-key auto-unlock only runs when a locked root is actually present on
 * the current page, so pages without encrypted content never call `/api/keys`.
 */

import { getCurrentLanguage, translate } from "@i18n/client";
import I18nKey from "@i18n/i18nKey";
import {
	decryptText,
	decryptTextWithRawKey,
	LOCKED_DECRYPT_ERROR,
	type LockedPayload,
	parseRawKey,
} from "@utils/locked-crypto";
import { fetchUnlockKeys, keyForPayload } from "@utils/locked-key-provider";

interface SwupLike {
	navigate?: (url: string, options?: Record<string, unknown>) => void;
	hooks?: {
		on: (name: string, handler: () => void) => void;
	};
}

interface SwupReady extends SwupLike {
	navigate: NonNullable<SwupLike["navigate"]>;
}

/**
 * 轮询等待 swup 就绪（@swup/astro 默认 loadOnIdle=true，首屏时
 * window.swup 尚未挂载）。
 * 超时返回 null，调用方据此报错而不是退回 document.write。
 * 注意：返回的是 window.swup 原对象（不能直接解构方法），否则
 * navigate() 调用时 this 丢失，swup 内部访问 this.options 会抛错。
 */
function waitForSwup(timeoutMs = 8000): Promise<SwupReady | null> {
	return new Promise((resolve) => {
		const check = () => {
			const swup = (window as unknown as { swup?: SwupReady }).swup;
			if (swup?.navigate) return resolve(swup);
			if (Date.now() - start >= timeoutMs) return resolve(null);
			setTimeout(check, 50);
		};
		const start = Date.now();
		check();
	});
}

/** URL 凭据参数，按优先级排列；_key 按「算法原始 key」优先尝试 */
const SECRET_PARAMS = ["_key", "pwd", "password"] as const;
const UNLOCK_MARKERS = ["unlock", "_unlock"] as const;

let boundRoot: HTMLElement | null = null;
let submitting = false;
let activeErrorKey: I18nKey | null = null;
let pendingHtml = "";
let swupHookAttached = false;

/** 解锁成功后暂存 HTML，等 swup 替换内容时注入；未解锁时为空直接跳过 */
function injectPending(): void {
	if (!pendingHtml) return;
	const doc = new DOMParser().parseFromString(pendingHtml, "text/html");
	const main = document.querySelector("main");
	const nextMain = doc.querySelector("main");
	if (main && nextMain) main.innerHTML = nextMain.innerHTML;
	const toc = document.getElementById("TOC-sidebar-wrapper");
	const nextToc = doc.getElementById("TOC-sidebar-wrapper");
	if (toc && nextToc) toc.innerHTML = nextToc.innerHTML;
	if (doc.title) document.title = doc.title;
	pendingHtml = "";
	// Decrypted article HTML may contain independent `::resource` cards;
	// notify resource-unlock.ts so they can auto-unlock with backend keys.
	document.dispatchEvent(new CustomEvent("locked:content"));
}

/** swup hook 只注册一次：反复进出解锁页时 root 是新元素，不能跟着重复注册 */
function attachSwupHook(swup?: SwupLike): void {
	if (swupHookAttached) return;
	const instance = swup ?? (window as unknown as { swup?: SwupLike }).swup;
	if (!instance?.hooks) return;
	swupHookAttached = true;
	instance.hooks.on("content:replace", injectPending);
}

/**
 * 从 URL 读取直接解锁凭据：_key / pwd / password（按此优先级）。
 * _key 按原始 AES key 尝试，其余按密码处理。
 */
function readUrlSecret(): { secret: string; raw: boolean } | null {
	const params = new URLSearchParams(window.location.search);
	for (const name of SECRET_PARAMS) {
		const value = params.get(name);
		if (value) return { secret: value, raw: name === "_key" };
	}
	return null;
}

/**
 * 构造解锁后导航的目标 URL：unlock / _unlock 交替，保证与当前 URL 不同，
 * 否则 swup 会把它当作同一页跳过，content:replace 不触发、注入失败。
 * 设置其中一个时清除另一个，并移除 URL 里的明文凭据。
 */
function nextUnlockUrl(): string {
	const url = new URL(window.location.href);
	for (const name of SECRET_PARAMS) url.searchParams.delete(name);
	const current = UNLOCK_MARKERS.find((name) => url.searchParams.has(name));
	const next = current === "unlock" ? "_unlock" : "unlock";
	for (const name of UNLOCK_MARKERS) url.searchParams.delete(name);
	url.searchParams.set(next, "1");
	return `${url.pathname}${url.search}${url.hash}`;
}

/**
 * Fetch the locked payload descriptor. payloadUrl lives under the per-build
 * `/locked/<buildId>/` directory (see locked-urls.ts) so its URL changes on
 * every deploy; browser HTTP caching is safe and needs no special handling.
 */
async function loadLockedPayload(payloadUrl: string): Promise<LockedPayload> {
	const res = await fetch(payloadUrl);
	if (!res.ok) throw new Error(`payload ${res.status}`);
	return (await res.json()) as LockedPayload;
}

/** 用凭据解密：raw key 解码失败时回退为按密码派生 */
async function decryptWithSecret(
	payload: Parameters<typeof decryptText>[0],
	secret: string,
	raw: boolean,
	payloadUrl: string,
): Promise<string> {
	if (raw) {
		const rawKey = parseRawKey(secret);
		if (rawKey) {
			try {
				return await decryptTextWithRawKey(payload, rawKey, payloadUrl);
			} catch (error) {
				if (
					!(error instanceof Error) ||
					error.message !== LOCKED_DECRYPT_ERROR
				) {
					throw error;
				}
				// raw key 解不开时回退为普通密码，兼容 _key 传密码的用法
			}
		}
	}
	return decryptText(payload, secret, payloadUrl);
}

/** placeholder / data-msg-* / 按钮态不属于 data-i18n-key 文本，切语言时手动同步 */
function syncRuntimeText(): void {
	const root = boundRoot;
	if (!root || !document.contains(root)) return;
	const lang = getCurrentLanguage();
	const input = document.getElementById(
		"locked-password",
	) as HTMLInputElement | null;
	const button = root.querySelector<HTMLButtonElement>("#locked-form button");
	const errorEl = document.getElementById("locked-error");
	if (input) input.placeholder = translate(I18nKey.lockedPassword, lang);
	if (button) {
		button.textContent = translate(
			submitting ? I18nKey.lockedUnlocking : I18nKey.lockedUnlock,
			lang,
		);
	}
	root.dataset.msgWrong = translate(I18nKey.lockedWrongPassword, lang);
	root.dataset.msgLoad = translate(I18nKey.lockedLoadFailed, lang);
	root.dataset.msgUnsupported = translate(I18nKey.lockedUnsupported, lang);
	if (errorEl && activeErrorKey) {
		errorEl.textContent = translate(activeErrorKey, lang);
	}
}

function initLockedPage(): void {
	const root = document.getElementById("locked-root");
	const form = document.getElementById("locked-form");
	const input = document.getElementById(
		"locked-password",
	) as HTMLInputElement | null;
	const button = form?.querySelector("button") as HTMLButtonElement | null;
	const errorEl = document.getElementById("locked-error");
	if (!root || !form || !input || !button || !errorEl) return;
	if (boundRoot === root) return;
	boundRoot = root;
	submitting = false;
	activeErrorKey = null;

	const payloadUrl = root.dataset.payloadUrl || "";

	syncRuntimeText();

	const showError = (key: I18nKey): void => {
		activeErrorKey = key;
		errorEl.textContent = translate(key);
		errorEl.classList.remove("hidden");
	};

	const tryUnlock = (
		secret: string,
		raw: boolean,
		silent = false,
		preloaded?: LockedPayload,
	): void => {
		if (!secret || !payloadUrl || submitting) return;
		if (!silent) {
			errorEl.classList.add("hidden");
			activeErrorKey = null;
			button.disabled = true;
			syncRuntimeText();
		}
		submitting = true;

		(async () => {
			const payload = preloaded ?? (await loadLockedPayload(payloadUrl));
			const html = await decryptWithSecret(payload, secret, raw, payloadUrl);
			if (!/<html/i.test(html)) throw new Error(LOCKED_DECRYPT_ERROR);
			pendingHtml = html;

			// URL 凭据 (?pwd/_key) 首屏自动解锁时，@swup/astro 默认
			// loadOnIdle=true，swup 要等浏览器 idle 才初始化并挂到 window。
			// 此时必须等 swup 就绪后走 swup 导航（与手动输入密码完全一致），
			// 不能用 document.open/write/close：整篇替换文档会摧毁其他
			// 模块挂在 document 上的事件委托，且 module 因缓存不再重跑，
			// 表现为解锁后「查看内容」等按钮点击无响应。
			const swup = await waitForSwup();
			if (!swup) throw new Error("swup not ready");
			attachSwupHook(swup);
			swup.navigate(nextUnlockUrl(), {
				history: "replace",
				cache: { read: false, write: false },
			});
		})()
			.catch((error: unknown) => {
				// Silent auto-unlock (backend key stale/revoked) leaves the
				// password form untouched for manual unlocking.
				if (silent) return;
				if (error instanceof Error && error.message === LOCKED_DECRYPT_ERROR) {
					showError(I18nKey.lockedWrongPassword);
				} else if (
					error instanceof Error &&
					/algorithm|unsupported/i.test(error.message)
				) {
					showError(I18nKey.lockedUnsupported);
				} else {
					showError(I18nKey.lockedLoadFailed);
				}
			})
			.finally(() => {
				button.disabled = false;
				submitting = false;
				syncRuntimeText();
			});
	};

	form.addEventListener("submit", (event) => {
		event.preventDefault();
		tryUnlock(input.value, false);
	});

	// URL 带凭据时直接解锁。boundRoot 守卫保证同一 root 只初始化一次，
	// 软导航到另一篇加密文章（新 root）时仍会按新 URL 的凭据重试。
	const urlSecret = readUrlSecret();
	if (urlSecret) {
		tryUnlock(urlSecret.secret, urlSecret.raw);
	} else {
		// 登录用户从后端取回文章密钥后自动解锁（key 每次构建都会轮换，
		// 匹配用的是稳定的 post hash；未分配 / 未登录则保持密码表单）。
		// 先读 payload.build 再按 build 请求 keys，避免拿到旧构建的 key；
		// 仅当本页确实存在 locked-root 时才请求 keys，避免无加密内容的页面产生请求。
		const hash =
			root.dataset.hash ||
			/\/locked\/(?:[^/?#]+\/)?([^/?#]+)\.json/.exec(payloadUrl)?.[1] ||
			"";
		void (async () => {
			const payload = await loadLockedPayload(payloadUrl);
			const keys = await fetchUnlockKeys(payload.build);
			if (boundRoot !== root) return;
			const key = keyForPayload(keys, hash);
			if (key) tryUnlock(key.rawKey, true, true, payload);
		})().catch(() => {
			// Silent auto-unlock failure leaves the password form usable.
		});
	}
}

/**
 * Bind the locked-post controller once per document and run it on initial load
 * and after every swup soft navigation (`astro:page-load`).
 */
export function initLockedPostPages(): void {
	const flag = document as Document & { __lockedPostPagesBound?: boolean };
	if (flag.__lockedPostPagesBound) return;
	flag.__lockedPostPagesBound = true;

	initLockedPage();
	document.addEventListener("i18n:change", syncRuntimeText);
	document.addEventListener("astro:page-load", initLockedPage);
	// swup hook may become available slightly later on first load.
	attachSwupHook();
}
