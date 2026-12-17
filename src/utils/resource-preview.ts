/**
 * `::resource` 内联预览（浏览器端）。
 *
 * 构建期 remark-resource.mjs 只输出「展开按钮 + 空面板」；点击展开后这里
 * 按类型渲染：
 * - text：拉取文件文本，用主站 Expressive Code 渲染（代码文件带语法高亮，
 *   纯文本用 plaintext，见 src/utils/ec-render.ts）；
 * - image / video / audio：直接插入对应媒体元素（浏览器原生解码）。
 *
 * 拉取/加载期间显示加载动画。加密资源在解锁后由 resource-unlock.ts 填入
 * 会话地址，同样走这条链路；加密整篇文章的卡片 href 从卡片主 <a> 读取
 * （sealer 只重写 a[href]，不重写 data-* 属性）。
 *
 * 挂载：ResourcePreview.astro（MainGridLayout 引入，与 EncryptedResource 同位）。
 */
import { getCurrentLanguage, translate } from "@i18n/client";
import I18nKey from "@i18n/i18nKey";
import { renderEcCodeHtml } from "@utils/ec-render";
import { RESOURCE_PREVIEW_MAX_CHARS } from "@utils/resource-text";

type PreviewKind = "text" | "image" | "video" | "audio";

/** HTML 转义（EC 不可用时的纯文本兜底） */
function escapeHtml(text: string): string {
	return text
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;");
}

/** 按当前语言取展示文案（与 data-i18n-key 机制同源） */
function label(key: I18nKey): string {
	return translate(key, getCurrentLanguage());
}

/** 切换展开/收起文案（同步 data-i18n-key，保证语言切换后仍正确）。 */
function setPreviewLabel(button: HTMLButtonElement, expanded: boolean): void {
	const span = button.querySelector<HTMLElement>(
		"[data-resource-preview-label]",
	);
	const key = expanded ? I18nKey.resourceCollapse : I18nKey.resourcePreview;
	span?.setAttribute("data-i18n-key", key);
	if (span) span.textContent = label(key);
}

/** 显隐 loading 行（hidden ↔ flex）。 */
function setLoading(panel: Element, loading: boolean): void {
	const el = panel.querySelector<HTMLElement>("[data-resource-loading]");
	if (!el) return;
	el.classList.toggle("hidden", !loading);
	el.classList.toggle("flex", loading);
}

/** 显隐错误提示（hidden ↔ block）。 */
function showError(panel: Element, message: string): void {
	const el = panel.querySelector<HTMLElement>("[data-resource-error]");
	if (!el) return;
	el.textContent = message;
	el.classList.toggle("hidden", message.length === 0);
	el.classList.toggle("block", message.length > 0);
}

/**
 * 解析预览地址：优先按钮上的 data-resource-preview；独立加密卡片由
 * resource-unlock.ts 解锁后填入；加密整篇文章的卡片回退读卡片主 <a>
 * （sealer 只重写 a[href]，不重写 data-* 属性）。
 */
function previewHrefOf(button: HTMLButtonElement): string | null {
	const own = button.dataset.resourcePreview;
	if (own) return own;
	const card = button.closest("[data-resource-card]");
	const anchor = card?.querySelector("a");
	return anchor?.getAttribute("href") ?? null;
}

/** 等媒体元素加载到可展示（load/loadedmetadata/canplay），出错则 reject；超时兜底放行。 */
function waitForMedia(
	el: HTMLImageElement | HTMLVideoElement | HTMLAudioElement,
): Promise<void> {
	return new Promise((resolve, reject) => {
		const cleanup = () => {
			el.removeEventListener("load", done);
			el.removeEventListener("loadedmetadata", done);
			el.removeEventListener("canplay", done);
			el.removeEventListener("error", fail);
			window.clearTimeout(timer);
		};
		const done = () => {
			cleanup();
			resolve();
		};
		const fail = () => {
			cleanup();
			reject(new Error("media load failed"));
		};
		const timer = window.setTimeout(() => {
			// 超时不判失败：元素继续自行加载，只是不再等它
			cleanup();
			resolve();
		}, 20_000);
		el.addEventListener("load", done);
		el.addEventListener("loadedmetadata", done);
		el.addEventListener("canplay", done);
		el.addEventListener("error", fail);
	});
}

/** 媒体预览元素（尺寸约束与面板内边距匹配）。 */
function createMediaElement(kind: "image" | "video" | "audio", href: string) {
	if (kind === "image") {
		const img = document.createElement("img");
		img.src = href;
		img.alt = "";
		img.decoding = "async";
		img.className = "mx-auto max-h-[36rem] w-auto max-w-full rounded-lg";
		return img;
	}
	if (kind === "video") {
		const video = document.createElement("video");
		video.src = href;
		video.controls = true;
		video.preload = "metadata";
		video.playsInline = true;
		video.className = "w-full rounded-lg";
		return video;
	}
	const audio = document.createElement("audio");
	audio.src = href;
	audio.controls = true;
	audio.preload = "metadata";
	audio.className = "w-full";
	return audio;
}

/**
 * 按类型渲染预览内容。文本走 EC，EC 不可用时退化为纯文本 pre；
 * 媒体插入对应元素并等待加载完成（期间 spinner 保持显示）。
 */
async function loadPreview(
	panel: Element,
	href: string,
	kind: PreviewKind,
	language: string,
): Promise<void> {
	setLoading(panel, true);
	showError(panel, "");
	const content = panel.querySelector<HTMLElement>("[data-resource-content]");
	try {
		if (kind === "image" || kind === "video" || kind === "audio") {
			if (!content) return;
			const media = createMediaElement(kind, href);
			content.replaceChildren(media);
			await waitForMedia(media);
			return;
		}
		const response = await fetch(href, { credentials: "same-origin" });
		if (!response.ok) {
			throw new Error(`HTTP ${response.status}`);
		}
		let text = await response.text();
		if (text.length > RESOURCE_PREVIEW_MAX_CHARS) {
			text = `${text.slice(0, RESOURCE_PREVIEW_MAX_CHARS)}\n\n…`;
		}
		const html = await renderEcCodeHtml({ code: text, language });
		if (content) {
			if (html) {
				content.innerHTML = html;
			} else {
				// EC 渲染器不可用（脚本加载失败等）：退化为普通 pre 展示
				content.innerHTML = `<pre class="overflow-x-auto rounded-xl bg-[var(--codeblock-bg)] p-4 text-sm">${escapeHtml(text)}</pre>`;
			}
		}
	} catch (e) {
		if (content && content.childElementCount > 0) {
			// 媒体元素已插入但加载失败：清掉再显示错误
			content.replaceChildren();
		}
		const reason = e instanceof Error ? e.message : String(e);
		showError(panel, `${label(I18nKey.resourcePreviewFailed)} (${reason})`);
	} finally {
		setLoading(panel, false);
	}
}

/** 展开按钮点击（事件委托：挂在 window 上，swup 换页/解锁 document.open 后仍有效）。 */
async function onPreviewToggle(e: Event): Promise<void> {
	const target = e.target as Element | null;
	const button = target?.closest<HTMLButtonElement>(
		"[data-resource-preview-button]",
	);
	if (!button) return;
	const card = button.closest("[data-resource-card]");
	const panel = card?.querySelector("[data-resource-panel]");
	if (!card || !panel) return;
	e.preventDefault();

	const expanded = button.getAttribute("aria-expanded") === "true";
	const chevron = button.querySelector(".resource-preview-chevron");
	if (expanded) {
		button.setAttribute("aria-expanded", "false");
		setPreviewLabel(button, false);
		panel.classList.add("hidden");
		chevron?.classList.remove("rotate-180");
		return;
	}
	button.setAttribute("aria-expanded", "true");
	setPreviewLabel(button, true);
	panel.classList.remove("hidden");
	chevron?.classList.add("rotate-180");
	if (button.dataset.resourceLoaded !== "true") {
		button.dataset.resourceLoaded = "true";
		const href = previewHrefOf(button);
		if (!href) {
			// 独立加密卡片未解锁等场景：没有可预览的地址
			showError(panel, label(I18nKey.resourcePreviewFailed));
			return;
		}
		await loadPreview(
			panel,
			href,
			(button.dataset.resourceKind ?? "text") as PreviewKind,
			button.dataset.resourceLanguage || "plaintext",
		);
	}
}

/** 初始化（幂等）。
 *
 * 监听挂在 window 而非 document：整篇文章解锁会走 `document.open/write/close`
 * （LockedPost.astro 的无 swup 分支），document 上的所有监听都会随之失效，
 * 而 window 是同一个对象；swup 换页同样不会重建 window。
 */
let initialized = false;

export function initResourcePreviews(): void {
	// document.write 解锁后新文档里的脚本会再次执行本模块——用 window 上的
	// 标记防止对同一个 window 重复挂监听（否则一次点击会 toggle 两次）
	const bound = window as Window & { __resourcePreviewBound?: boolean };
	if (initialized || bound.__resourcePreviewBound) return;
	initialized = true;
	bound.__resourcePreviewBound = true;
	window.addEventListener("click", (e: MouseEvent) => {
		const button = (e.target as Element | null)?.closest<HTMLButtonElement>(
			"[data-resource-preview-button]",
		);
		if (!button) return;
		void onPreviewToggle(e);
	});
}
