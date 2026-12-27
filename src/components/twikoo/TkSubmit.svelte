<script lang="ts">
import { onMount, tick } from "svelte";
import TkAvatar from "./TkAvatar.svelte";
import TkIcon from "./TkIcon.svelte";
import TkMetaInput from "./TkMetaInput.svelte";
import { ICONS } from "./icons";
import { commentLanguage, translate } from "./i18n";
import type { MetaData, ServerConfig } from "./types";
import {
	blobToDataURL,
	getHref,
	getUrl,
	getUserAgent,
	initMarkedOwo,
	initOwoEmotions,
	logger,
	type OwoData,
	type OwoItem,
	parseMarkdown,
	renderCode,
	renderLinks,
	renderMath,
	sanitizeHtml,
	shouldRenderCode,
} from "./utils";
import {
	call,
	getAppState,
	getErrorMessage,
	TwikooError,
} from "./utils/api";
import { at } from "@/i18n/account";
import { language } from "@/i18n/client";
import { user } from "@/utils/auth";

/** 服务端配置 */
export let config: ServerConfig = {};
/** 所属根评论 ID（回复时用于 rid） */
export let replyId = "";
/** 被回复的评论 ID（直接父级） */
export let pid = "";
/** 提交成功回调（等价 1.x `load` 事件） */
export let onload: () => void = () => {};
/** 取消回复回调（等价 1.x `cancel` 事件） */
export let oncancel: () => void = () => {};
/** 提交错误上报（由评论区统一渲染错误卡片） */
export let onerror: (error: TwikooError) => void = () => {};

/** 可上传的图片扩展名 */
const IMAGE_TYPES = [
	"apng",
	"bmp",
	"gif",
	"jpeg",
	"jpg",
	"png",
	"svg",
	"tif",
	"tiff",
	"webp",
];

let isSending = false;
let isPreviewing = false;
let isMetaValid = false;
let comment = "";
let commentHtml = "";
let nick = "";
let mail = "";
let link = "";
/** 可选删除口令（仅随本次提交发送，成功后清空） */
let secret = "";
/** 高级设置面板（后续可扩展更多选项） */
let advancedOpen = false;

let submitRoot: HTMLDivElement | null = null;
let textarea: HTMLTextAreaElement | null = null;
let inputFile: HTMLInputElement | null = null;
let previewRef: HTMLDivElement | null = null;
let owoRootEl: HTMLDivElement | null = null;
let owoTriggerEl: HTMLButtonElement | null = null;
let owoPanelEl: HTMLDivElement | null = null;

/* ---------- OwO 表情面板 ---------- */
let owoLoading = false;
let owoOpen = false;
let owoPendingOpen = false;
let owoData: OwoData | null = null;
let owoPkgNames: string[] = [];
let owoActive = 0;

/* ---------- 人机验证 ---------- */
let turnstileLoad: Promise<void> | null = null;
let geetestLoad: Promise<void> | null = null;
let capLoad: Promise<void> | null = null;
let turnstileRef: HTMLDivElement | null = null;
let geetestRef: HTMLDivElement | null = null;
let capRef: HTMLDivElement | null = null;

$: captchaProvider =
	typeof config.CAPTCHA_PROVIDER !== "undefined"
		? String(config.CAPTCHA_PROVIDER ?? "")
		: config.TURNSTILE_SITE_KEY
			? "Turnstile"
			: config.GEETEST_CAPTCHA_ID
				? "Geetest"
				: config.CAP_API_ENDPOINT || config.CAP_BUILTIN
					? "Cap"
					: "";

$: showImage = !!config.IMAGE_CDN;

$: owoActiveItems = owoData?.[owoPkgNames[owoActive]]?.container ?? [];
$: owoImageMode = owoActiveItems.some((item) => /<img\b/i.test(item.icon ?? ""));

$: canSend = !isSending && isMetaValid && !!comment.trim();

$: rawPlaceholder =
	getAppState().options.placeholder ?? config.COMMENT_PLACEHOLDER;
$: commentPlaceholder = (
	typeof rawPlaceholder === "string" ? rawPlaceholder : ""
).replace(/<br>/g, "\n");

$: maxLength = computeMaxLength(config.LIMIT_LENGTH);

$: bgStyle = config.COMMENT_BG_IMG
	? `background-image: url("${config.COMMENT_BG_IMG}")`
	: "";

function computeMaxLength(value: unknown): number | undefined {
	let limitLength = Number.parseInt(String(value), 10);
	if (Number.isNaN(limitLength)) limitLength = 500;
	return limitLength > 0 ? limitLength : undefined;
}

function onMetaUpdate(meta: MetaData, valid: boolean): void {
	nick = meta.nick;
	mail = meta.mail;
	link = meta.link;
	isMetaValid = valid;
}

/* ============================ 草稿 & 输入 ============================ */

function saveDraft(): void {
	try {
		localStorage.setItem("twikoo-draft", comment);
	} catch {
		/* 隐私模式 */
	}
}

function initDraft(): void {
	try {
		const draft = localStorage.getItem("twikoo-draft");
		if (!comment && draft) comment = draft;
	} catch {
		/* 隐私模式 */
	}
}

function resizeTextarea(): void {
	const el = textarea;
	if (!el) return;
	const styles = getComputedStyle(el);
	const lineHeight = Number.parseFloat(styles.lineHeight) || 20;
	const padding =
		Number.parseFloat(styles.paddingTop) +
		Number.parseFloat(styles.paddingBottom);
	const border =
		Number.parseFloat(styles.borderTopWidth) +
		Number.parseFloat(styles.borderBottomWidth);
	const minHeight = 3 * lineHeight + padding + border;
	el.style.overflow = "hidden";
	el.style.height = "auto";
	el.style.height = `${Math.max(el.scrollHeight, minHeight)}px`;
}

function updatePreview(): void {
	if (!isPreviewing) return;
	commentHtml = sanitizeHtml(parseMarkdown(comment));
	void tick().then(() => {
		const el = previewRef;
		if (!el) return;
		renderLinks(el);
		renderMath(el, getAppState().options.katex);
		if (shouldRenderCode(config.HIGHLIGHT)) {
			renderCode(el, config.HIGHLIGHT_THEME, config.HIGHLIGHT_PLUGIN);
		}
	});
}

function onCommentInput(): void {
	saveDraft();
	updatePreview();
	resizeTextarea();
}

function onTextareaInput(event: Event): void {
	comment = (event.currentTarget as HTMLTextAreaElement).value;
	onCommentInput();
}

function onKeydown(event: KeyboardEvent): void {
	if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
		event.preventDefault();
		void send();
	}
}

function preview(): void {
	isPreviewing = !isPreviewing;
	updatePreview();
}

/** 在光标处插入文本（表情 / 图片占位符） */
function pasteText(text: string): void {
	const el = textarea;
	const start = el?.selectionStart ?? comment.length;
	const end = el?.selectionEnd ?? comment.length;
	comment = comment.slice(0, start) + text + comment.slice(end);
	saveDraft();
	updatePreview();
	resizeTextarea();
	void tick().then(() => {
		if (!el) return;
		const caret = start + text.length;
		el.selectionStart = caret;
		el.selectionEnd = caret;
		el.focus();
	});
}

/* ============================ OwO 表情 ============================ */

async function onOwoClick(): Promise<void> {
	if (config.SHOW_EMOTION !== "true") return;
	if (owoOpen) {
		owoOpen = false;
		return;
	}
	if (owoLoading) return;
	if (owoData) {
		owoOpen = true;
		return;
	}
	owoLoading = true;
	owoPendingOpen = true;
	try {
		const odata = await initOwoEmotions(
			String(config.EMOTION_CDN || "https://owo.imaegoo.com/owo.json"),
		);
		initMarkedOwo(odata);
		owoData = odata;
		owoPkgNames = Object.keys(odata);
		owoActive = 0;
	} catch (e) {
		logger.error("表情面板初始化失败", e);
	} finally {
		owoLoading = false;
		if (owoPendingOpen && owoData) {
			owoOpen = true;
		}
		owoPendingOpen = false;
	}
}

function closeOwoOnOutside(event: PointerEvent): void {
	if (!owoOpen && !owoLoading) return;
	if (event.target instanceof Node) {
		// 面板已挂到 body（逃逸卡片/主容器的 overflow: hidden），需单独判断
		if (owoRootEl?.contains(event.target)) return;
		if (owoPanelEl?.contains(event.target)) return;
	}
	owoPendingOpen = false;
	owoOpen = false;
}

/**
 * 表情面板 Portal：把面板移到 document.body 并用 position: absolute 按文档坐标定位。
 * 外层卡片与 #swup-container 都有 overflow: hidden，直接放卡片内会被裁切；
 * 挂到 body 后脱离裁切，同时使用 absolute（而非 fixed）跟随页面滚动，
 * 无需监听 scroll / resize / ResizeObserver：面板向下自然伸展，超出视口时
 * 随文档滚动查看即可（页面下方还有 footer）。
 */
function owoPanelPortal(
	node: HTMLDivElement,
	anchor: HTMLButtonElement | null,
) {
	let trigger = anchor;
	node.style.position = "absolute";
	node.style.visibility = "hidden";
	document.body.appendChild(node);

	const place = (): void => {
		if (!trigger?.isConnected) return;
		const gap = 8;
		const margin = 12;
		const rect = trigger.getBoundingClientRect();
		const scrollX = window.scrollX;
		const scrollY = window.scrollY;
		const viewWidth = document.documentElement.clientWidth;
		const width = node.offsetWidth;
		const left = Math.max(
			margin,
			Math.min(rect.left + scrollX, scrollX + viewWidth - width - margin),
		);
		node.style.left = `${Math.round(left)}px`;
		node.style.top = `${Math.round(rect.bottom + scrollY + gap)}px`;
		node.style.visibility = "visible";
	};

	place();

	return {
		update(next: HTMLButtonElement | null): void {
			trigger = next;
			place();
		},
		destroy(): void {
			node.remove();
		},
	};
}

function owoItemHtml(emotion: OwoItem): string {
	return sanitizeHtml(emotion.icon);
}

function insertOwo(emotion: OwoItem): void {
	const html = sanitizeHtml(emotion.icon ?? "");
	let text = "";
	if (/<img\b/i.test(html)) {
		// 图片表情：优先用 `:name:` 语法（与 marked owo 扩展对应），无名称时退回 Markdown 图片
		const match = /<img[^>]*\ssrc="([^"]+)"/i.exec(html);
		if (emotion.text) {
			text = `:${emotion.text}: `;
		} else if (match) {
			text = `![](<${match[1].replace(/</g, "%3C").replace(/>/g, "%3E")}>) `;
		}
	} else {
		// 纯文字表情（颜文字 / Emoji）：直接插入图标文本，与 1.x OwO 行为一致
		text = emotion.icon ?? "";
	}
	owoOpen = false;
	if (text) pasteText(text);
}

/* ============================ 图片上传 ============================ */

function openSelectImage(): void {
	inputFile?.click();
}

function onSelectImage(): void {
	const photo = inputFile?.files?.[0];
	void parseAndUploadPhoto(photo);
}

function onPaste(event: ClipboardEvent): void {
	const clipboard = event.clipboardData;
	if (!clipboard) return;
	const photo =
		clipboard.files[0] ??
		clipboard.items[0]?.getAsFile() ??
		undefined;
	if (!photo) return;
	void parseAndUploadPhoto(photo);
}

function getImagePlaceholder(fileIndex: string, fileType: string): string {
	return `![${translate("IMAGE_UPLOAD_PLACEHOLDER", $commentLanguage)} ${fileIndex}.${fileType}]()`;
}

async function parseAndUploadPhoto(photo?: File): Promise<void> {
	if (!photo || !showImage) return;
	const nameSplit = photo.name.split(".");
	const fileType = nameSplit.length > 1 ? String(nameSplit.pop()) : "";
	if (IMAGE_TYPES.indexOf(fileType.toLowerCase()) === -1) return;
	const { tcb } = getAppState();
	let token = "";
	try {
		token = localStorage.getItem("twikoo-access-token") ?? "";
	} catch {
		/* 隐私模式 */
	}
	const userId = tcb?.auth?.currentUser?.uid ?? token;
	const fileIndex = `${Date.now()}-${userId}`;
	const fileName = nameSplit.join(".");
	const isGif = photo.type === "image/gif";
	const newFileName = isGif ? fileName : `${fileName}.webp`;
	const newFileType = isGif ? fileType : "webp";
	pasteText(getImagePlaceholder(fileIndex, newFileType));
	const imageCdn = String(config.IMAGE_CDN ?? "");
	const compressedPhoto = await compressImage(photo);
	if (tcb && (!imageCdn || imageCdn === "qcloud")) {
		void uploadPhotoToQcloud(
			fileIndex,
			newFileName,
			newFileType,
			compressedPhoto,
		);
	} else if (imageCdn) {
		void uploadPhotoToThirdParty(
			fileIndex,
			newFileName,
			newFileType,
			compressedPhoto,
		);
	} else {
		uploadFailed(
			fileIndex,
			newFileType,
			translate("IMAGE_UPLOAD_FAILED_NO_CONF", $commentLanguage),
		);
	}
}

async function compressImage(photo: File): Promise<File> {
	if (photo.type === "image/gif") return photo;
	return new Promise((resolve) => {
		const reader = new FileReader();
		reader.onload = (event) => {
			const img = new Image();
			img.onload = () => {
				const canvas = document.createElement("canvas");
				let width = img.width;
				let height = img.height;
				const maxSize = 1920;
				if (width > maxSize || height > maxSize) {
					if (width > height) {
						height = (height * maxSize) / width;
						width = maxSize;
					} else {
						width = (width * maxSize) / height;
						height = maxSize;
					}
				}
				canvas.width = width;
				canvas.height = height;
				canvas.getContext("2d")?.drawImage(img, 0, 0, width, height);
				const webpType = "image/webp";
				const fileName = photo.name.replace(/\.[^.]+$/, ".webp");
				canvas.toBlob(
					(blob) =>
						resolve(
							new File([blob ?? new Blob()], fileName, { type: webpType }),
						),
					webpType,
					0.85,
				);
			};
			const loaded = event.target?.result;
			img.src = typeof loaded === "string" ? loaded : "";
		};
		reader.readAsDataURL(photo);
	});
}

async function uploadPhotoToQcloud(
	fileIndex: string,
	fileName: string,
	fileType: string,
	photo: File,
): Promise<void> {
	try {
		const app = getAppState().tcb?.app as unknown as {
			uploadFile(params: {
				cloudPath: string;
				filePath: File;
			}): Promise<{ fileID?: string }>;
			getTempFileURL(params: {
				fileList: string[];
			}): Promise<{ fileList: Array<{ tempFileURL: string }> }>;
		};
		if (!app) return;
		const uploadResult = await app.uploadFile({
			cloudPath: `tk-img/${fileIndex}.${fileType}`,
			filePath: photo,
		});
		if (!uploadResult.fileID) return;
		const tempUrlResult = await app.getTempFileURL({
			fileList: [uploadResult.fileID],
		});
		uploadCompleted(
			fileIndex,
			fileName,
			fileType,
			tempUrlResult.fileList[0].tempFileURL,
		);
	} catch (e) {
		console.error(e);
		uploadFailed(fileIndex, fileType, getErrorMessage(e));
	}
}

async function uploadPhotoToThirdParty(
	fileIndex: string,
	fileName: string,
	fileType: string,
	photo: File,
): Promise<void> {
	try {
		const res = await call(getAppState().tcb, "UPLOAD_IMAGE", {
			fileName,
			photo: await blobToDataURL(photo),
		});
		const result = (res.result ?? res) as {
			data?: { url?: string };
			code?: number;
			err?: string;
			message?: string;
		};
		if (result.data) {
			uploadCompleted(fileIndex, fileName, fileType, String(result.data.url));
		} else if (result.code === 1041) {
			uploadFailed(
				fileIndex,
				fileType,
				translate("IMAGE_UPLOAD_NSFW", $commentLanguage),
			);
		} else {
			console.error(result);
			uploadFailed(
				fileIndex,
				fileType,
				result.message ??
					result.err ??
					translate("IMAGE_UPLOAD_FAILED", $commentLanguage),
			);
		}
	} catch (e) {
		console.error(e);
		uploadFailed(fileIndex, fileType, getErrorMessage(e));
	}
}

function uploadCompleted(
	fileIndex: string,
	fileName: string,
	fileType: string,
	fileUrl: string,
): void {
	const safeName = fileName.replace(/[[\]]/g, "_");
	comment = comment.replace(
		getImagePlaceholder(fileIndex, fileType),
		`![${safeName}](${fileUrl})`,
	);
	if (inputFile) inputFile.value = "";
	saveDraft();
	updatePreview();
	resizeTextarea();
}

function uploadFailed(
	fileIndex: string,
	fileType: string,
	reason: string,
): void {
	comment = comment.replace(
		getImagePlaceholder(fileIndex, fileType),
		`_${translate("IMAGE_UPLOAD_FAILED", $commentLanguage)}: ${reason}_`,
	);
	if (inputFile) inputFile.value = "";
	saveDraft();
	updatePreview();
	resizeTextarea();
}

/* ============================ 人机验证 ============================ */

function loadScript(src: string): Promise<void> {
	return new Promise((resolve, reject) => {
		const scriptEl = document.createElement("script");
		scriptEl.src = src;
		scriptEl.onload = () => resolve();
		scriptEl.onerror = () =>
			reject(
				new Error(
					`${translate("CAPTCHA_SCRIPT_LOAD_FAILED", $commentLanguage)}：${src}`,
				),
			);
		document.head.appendChild(scriptEl);
	});
}

interface TurnstileGlobal {
	render: (el: HTMLElement, options: Record<string, unknown>) => string;
	remove: (widgetId: string) => void;
}

interface GeetestCaptchaInstance {
	onReady: (cb: () => void) => GeetestCaptchaInstance;
	onSuccess: (cb: () => void) => GeetestCaptchaInstance;
	onError: (cb: (e: unknown) => void) => GeetestCaptchaInstance;
	onClose: (cb: () => void) => void;
	showCaptcha: () => void;
	getValidate: () => {
		lot_number: string;
		captcha_output: string;
		pass_token: string;
		gen_time: string;
	};
}

type InitGeetest4 = (
	options: Record<string, unknown>,
	callback: (captcha: GeetestCaptchaInstance) => void,
) => void;

interface CapFetchResponse {
	ok: boolean;
	json: () => Promise<Record<string, unknown>>;
}

function capResponse(
	ok: boolean,
	payload: Record<string, unknown>,
): CapFetchResponse {
	const json = (): Promise<Record<string, unknown>> => Promise.resolve(payload);
	return { ok, json };
}

function initTurnstile(): void {
	if (captchaProvider !== "Turnstile" || !config.TURNSTILE_SITE_KEY) return;
	const win = window as unknown as { turnstile?: unknown };
	if (win.turnstile) {
		turnstileLoad = Promise.resolve();
		return;
	}
	if (turnstileLoad) return;
	turnstileLoad = loadScript(
		"https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit",
	);
}

function getTurnstileToken(): Promise<string> {
	return new Promise((resolve, reject) => {
		initTurnstile();
		if (!turnstileLoad) {
			reject(new Error(translate("CAPTCHA_SCRIPT_LOAD_FAILED", $commentLanguage)));
			return;
		}
		void turnstileLoad
			.then(() => {
				const turnstile = (window as unknown as { turnstile: TurnstileGlobal })
					.turnstile;
				if (!turnstileRef) {
					reject(new Error(translate("CAPTCHA_VERIFY_FAILED", $commentLanguage)));
					return;
				}
				const widgetId = turnstile.render(turnstileRef, {
					sitekey: config.TURNSTILE_SITE_KEY,
					callback: (token: string) => {
						resolve(token);
						setTimeout(() => turnstile.remove(widgetId), 1000);
					},
					"error-callback": () =>
						reject(new Error(translate("CAPTCHA_VERIFY_FAILED", $commentLanguage))),
					"expired-callback": () =>
						reject(new Error(translate("CAPTCHA_EXPIRED", $commentLanguage))),
					"timeout-callback": () =>
						reject(new Error(translate("CAPTCHA_TIMEOUT", $commentLanguage))),
				});
			})
			.catch(reject);
	});
}

function initGeeTest(): void {
	if (captchaProvider !== "Geetest" || !config.GEETEST_CAPTCHA_ID) return;
	const win = window as unknown as { initGeetest4?: unknown };
	if (win.initGeetest4) {
		geetestLoad = Promise.resolve();
		return;
	}
	if (geetestLoad) return;
	geetestLoad = loadScript("https://static.geetest.com/v4/gt4.js");
}

interface GeeTestResult {
	geeTestLotNumber: string;
	geeTestCaptchaOutput: string;
	geeTestPassToken: string;
	geeTestGenTime: string;
}

function getGeeTestToken(): Promise<GeeTestResult> {
	return new Promise((resolve, reject) => {
		initGeeTest();
		if (!geetestLoad) {
			reject(new Error(translate("CAPTCHA_SCRIPT_LOAD_FAILED", $commentLanguage)));
			return;
		}
		void geetestLoad
			.then(() => {
				const initGeetest4 = (
					window as unknown as { initGeetest4: InitGeetest4 }
				).initGeetest4;
				initGeetest4(
					{
						captchaId: config.GEETEST_CAPTCHA_ID,
						product: "bind",
						language: "zho",
					},
					(captcha) => {
						captcha
							.onReady(() => captcha.showCaptcha())
							.onSuccess(() => {
								const result = captcha.getValidate();
								resolve({
									geeTestLotNumber: result.lot_number,
									geeTestCaptchaOutput: result.captcha_output,
									geeTestPassToken: result.pass_token,
									geeTestGenTime: result.gen_time,
								});
							})
							.onError((e: unknown) =>
								reject(
									e instanceof Error
										? e
										: new Error(
												translate("CAPTCHA_GEETEST_FAILED", $commentLanguage),
											),
								),
							)
							.onClose(() =>
								reject(new Error(translate("CAPTCHA_CANCELLED", $commentLanguage))),
							);
					},
				);
			})
			.catch(reject);
	});
}

function initCap(): void {
	if (captchaProvider !== "Cap") return;
	if (!config.CAP_API_ENDPOINT && !config.CAP_BUILTIN) return;
	const win = window as unknown as {
		CAP_CUSTOM_FETCH?: (
			url: string,
			options?: { body?: string },
		) => Promise<CapFetchResponse>;
		Cap?: unknown;
	};
	if (config.CAP_BUILTIN) {
		win.CAP_CUSTOM_FETCH = async (url, options = {}) => {
			const path = String(url);
			const body = options.body
				? (JSON.parse(options.body) as Record<string, unknown>)
				: {};
			try {
				if (path.includes("challenge")) {
					const res = await call(getAppState().tcb, "CAP_CHALLENGE");
					const result = (res.result ?? res) as {
						code?: number;
						message?: string;
						challenge?: string;
						token?: string;
						expires?: number;
					};
					if (result.code && result.code !== 0) {
						return capResponse(false, {
							error: result.message ?? "challenge_failed",
						});
					}
					return capResponse(true, {
						challenge: result.challenge,
						token: result.token,
						expires: result.expires,
					});
				}
				if (path.includes("redeem")) {
					const res = await call(getAppState().tcb, "CAP_REDEEM", body);
					const result = (res.result ?? res) as {
						code?: number;
						success?: boolean;
						message?: string;
						error?: string;
						token?: string;
						expires?: number;
					};
					if (result.code && result.code !== 0 && result.success !== true) {
						return capResponse(true, {
							success: false,
							error: result.message ?? result.error ?? "redeem_failed",
						});
					}
					return capResponse(true, {
						success: result.success,
						token: result.token,
						expires: result.expires,
						message: result.message,
						error: result.error ?? result.message,
					});
				}
				return capResponse(false, { error: "unknown_cap_path" });
			} catch (e) {
				return capResponse(false, {
					error: e instanceof Error ? e.message : "cap_fetch_failed",
				});
			}
		};
	}
	if (
		win.Cap ||
		(typeof customElements !== "undefined" && customElements.get("cap-widget"))
	) {
		capLoad = Promise.resolve();
		return;
	}
	if (capLoad) return;
	capLoad = loadScript("https://cdn.jsdmirror.com/npm/@cap.js/widget");
}

function getCapToken(): Promise<string> {
	return new Promise((resolve, reject) => {
		initCap();
		if (!capLoad) {
			reject(new Error(translate("CAPTCHA_SCRIPT_LOAD_FAILED", $commentLanguage)));
			return;
		}
		void capLoad
			.then(() => {
				const capWidget = document.createElement("cap-widget") as HTMLElement & {
					solve(): Promise<{ success?: boolean; token?: string }>;
				};
				capWidget.setAttribute("id", "cap-widget");
				const endpoint = config.CAP_BUILTIN
					? "/"
					: String(config.CAP_API_ENDPOINT);
				capWidget.setAttribute("data-cap-api-endpoint", endpoint);
				capRef?.appendChild(capWidget);
				const cleanup = (): void => {
					capWidget.parentNode?.removeChild(capWidget);
				};
				capWidget
					.solve()
					.then((result) => {
						cleanup();
						if (result.success)
							resolve(typeof result.token === "string" ? result.token : "");
						else
							reject(
								new Error(translate("CAPTCHA_CAP_FAILED", $commentLanguage)),
							);
					})
					.catch((e: unknown) => {
						cleanup();
						reject(
							e instanceof Error
								? e
								: new Error(translate("CAPTCHA_CAP_FAILED", $commentLanguage)),
						);
					});
			})
			.catch(reject);
	});
}

$: captchaSyncKey = [
	captchaProvider,
	config.TURNSTILE_SITE_KEY,
	config.GEETEST_CAPTCHA_ID,
	config.CAP_API_ENDPOINT,
	config.CAP_BUILTIN,
].join("|");

$: if (typeof window !== "undefined" && captchaSyncKey) {
	initTurnstile();
	initGeeTest();
	initCap();
}

/* ============================ 发送 ============================ */

async function send(): Promise<void> {
	if (isSending) return;
	isSending = true;
	try {
		if (
			comment.match(
				new RegExp(
					`!\\[${translate("IMAGE_UPLOAD_PLACEHOLDER", $commentLanguage)}.+\\]\\(\\)`,
				),
			)
		) {
			throw new Error(
				translate("IMAGE_UPLOAD_PLEASE_WAIT", $commentLanguage),
			);
		}
		const pageTitle = getAppState().options.title;
		const payload: Record<string, unknown> = {
			nick,
			mail,
			link,
			ua: await getUserAgent(),
			url: getUrl(getAppState().options.path),
			href: getHref(getAppState().options.href),
			title: typeof pageTitle === "string" ? pageTitle : document.title,
			comment: parseMarkdown(comment),
			markdown: comment,
			pid: pid ? pid : replyId,
			rid: replyId,
		};
		if (secret) payload.secret = secret;
		if (captchaProvider === "Turnstile" && config.TURNSTILE_SITE_KEY) {
			payload.turnstileToken = await getTurnstileToken();
		}
		if (captchaProvider === "Geetest" && config.GEETEST_CAPTCHA_ID) {
			Object.assign(payload, await getGeeTestToken());
		}
		if (
			captchaProvider === "Cap" &&
			(config.CAP_API_ENDPOINT || config.CAP_BUILTIN)
		) {
			payload.capToken = await getCapToken();
		}
		const onSubmit = getAppState().options.onSubmit;
		if (typeof onSubmit === "function") await onSubmit(payload);
		const res = await call(getAppState().tcb, "COMMENT_SUBMIT", payload);
		const result = (res.result ?? res) as {
			id?: string;
			code?: number;
			message?: string;
		};
		if (result.id) {
			comment = "";
			secret = "";
			isPreviewing = false;
			commentHtml = "";
			saveDraft();
			void tick().then(resizeTextarea);
			onload();
		} else {
			throw new TwikooError(
				result.code !== undefined ? "REJECTED" : "UNKNOWN",
				result.message ?? translate("COMMENT_FAILED", $commentLanguage),
				{ rawMessage: result.message ?? "", serverReason: true },
			);
		}
	} catch (e) {
		logger.error("评论失败", e);
		onerror(
			e instanceof TwikooError
				? e
				: new TwikooError(
						"UNKNOWN",
						`${translate("COMMENT_FAILED", $commentLanguage)}: ${getErrorMessage(e)}`,
						{ rawMessage: getErrorMessage(e), serverReason: true },
					),
		);
	} finally {
		isSending = false;
	}
}

onMount(() => {
	initDraft();
	void tick().then(() => {
		resizeTextarea();
		if (pid) submitRoot?.scrollIntoView({ block: "center" });
	});
	document.addEventListener("pointerdown", closeOwoOnOutside);
	return () => {
		document.removeEventListener("pointerdown", closeOwoOnOutside);
	};
});
</script>

<div class="tk-submit tk-fade-in" bind:this={submitRoot}>
	<div class="tk-row tk-submit-main">
		<TkAvatar
			{config}
			avatar={$user ? $user.avatar || "" : ""}
			mail={$user ? $user.email || "" : mail}
			{nick}
		/>
		<div class="tk-col">
			<TkMetaInput {config} onmeta={onMetaUpdate} />
			<textarea
				bind:this={textarea}
				class="tk-textarea tk-textarea__inner"
				placeholder={commentPlaceholder}
				rows="3"
				maxlength={maxLength}
				style={bgStyle}
				value={comment}
				aria-label={commentPlaceholder}
				oninput={onTextareaInput}
				onkeydown={onKeydown}
				onpaste={onPaste}
			></textarea>
			{#if maxLength}
				<span class="tk-input__count">{comment.length}/{maxLength}</span>
			{/if}
		</div>
	</div>
	{#if advancedOpen}
		<div class="tk-advanced-panel">
			<label class="tk-advanced-field">
				<span class="tk-advanced-label">{at("twSecretLabel", $language)}</span>
				<input
					class="tk-advanced-input"
					type="password"
					autocomplete="off"
					maxlength="128"
					bind:value={secret}
					placeholder={at("twSecretPlaceholder", $language)}
				/>
			</label>
		</div>
	{/if}
	<div class="tk-row tk-submit-actions">
		<div class="tk-submit-actions-start">
			{#if config.SHOW_EMOTION === "true"}
				<div class="tk-owo-root" bind:this={owoRootEl}>
					<button
						bind:this={owoTriggerEl}
						type="button"
						class="tk-submit-action-icon tk-owo-trigger"
						aria-label={translate("SUBMIT_EMOTION_LOADING", $commentLanguage)}
						aria-expanded={owoOpen}
						onclick={onOwoClick}
					>
						{@html ICONS["laugh-regular"]}
					</button>
					{#if owoLoading}
						<div
							bind:this={owoPanelEl}
							use:owoPanelPortal={owoTriggerEl}
							class="tk-owo-panel tk-owo-panel--loading text-90"
							role="status"
						>
							<span class="tk-spinner"><TkIcon name="spinner" /></span>
							<span>{translate("SUBMIT_EMOTION_LOADING", $commentLanguage)}</span>
						</div>
					{:else if owoOpen && owoData}
						<div
							bind:this={owoPanelEl}
							use:owoPanelPortal={owoTriggerEl}
							class="tk-owo-panel text-90"
							role="dialog"
						>
							<div class="tk-owo-items" class:tk-owo-items--grid={owoImageMode}>
								{#each owoActiveItems as emotion}
									<button
										type="button"
										class="tk-owo-item"
										title={emotion.text ?? ""}
										onclick={() => insertOwo(emotion)}
									>
										{#if emotion.icon}
											{@html owoItemHtml(emotion)}
										{:else}
											{emotion.text}
										{/if}
									</button>
								{/each}
							</div>
							<div class="tk-owo-tabs">
								{#each owoPkgNames as name, index}
									<button
										type="button"
										class="tk-owo-tab"
										class:active={owoActive === index}
										onclick={() => (owoActive = index)}
									>
										{name}
									</button>
								{/each}
							</div>
						</div>
					{/if}
				</div>
			{/if}
			{#if showImage}
				<button
					type="button"
					class="tk-submit-action-icon"
					onclick={openSelectImage}
					aria-label={translate("IMAGE_UPLOAD_PLACEHOLDER", $commentLanguage)}
				>
					<TkIcon name="image-regular" />
				</button>
				<input
					bind:this={inputFile}
					class="tk-input-image"
					type="file"
					accept="image/*"
					onchange={onSelectImage}
				/>
			{/if}
		</div>
		<button
			type="button"
			class="tk-submit-action-icon tk-advanced-trigger"
			class:tk-advanced-trigger--active={advancedOpen || secret.length > 0}
			aria-label={at("twAdvancedSettings", $language)}
			aria-expanded={advancedOpen}
			title={at("twAdvancedSettings", $language)}
			onclick={() => (advancedOpen = !advancedOpen)}
		>
			<svg viewBox="0 0 24 24" aria-hidden="true">
				<path
					fill="currentColor"
					d="M4 7h9a2 2 0 1 1 0 2H4a1 1 0 1 1 0-2Zm15 0h1a1 1 0 1 1 0 2h-1a1 1 0 0 1 0-2ZM4 15h1a1 1 0 0 1 0 2H4a1 1 0 1 1 0-2Zm6 0h10a1 1 0 1 1 0 2H10a2 2 0 1 1 0-2Z"
				/>
			</svg>
		</button>
		<a
			class="tk-submit-action-icon tk-markdown-link no-styling"
			title="Markdown is supported"
			href="https://guides.github.com/features/mastering-markdown/"
			target="_blank"
			rel="noopener noreferrer"
		>
			<TkIcon name="markdown" />
		</a>
		{#if replyId}
			<button type="button" class="tk-btn tk-btn--small tk-cancel" onclick={() => oncancel()}>
				{translate("SUBMIT_CANCEL", $commentLanguage)}
			</button>
		{/if}
		<button type="button" class="tk-btn tk-btn--small tk-preview-btn" onclick={preview}>
			{translate("SUBMIT_PREVIEW", $commentLanguage)}
		</button>
		<button
			type="button"
			class="tk-btn tk-btn--small tk-btn--primary tk-send-btn"
			disabled={!canSend}
			onclick={() => void send()}
		>
			{isSending
				? translate("SUBMIT_SENDING", $commentLanguage)
				: translate("SUBMIT_SEND", $commentLanguage)}
		</button>
		<div
			class="tk-turnstile-container"
			hidden={captchaProvider !== "Turnstile"}
		>
			<div class="tk-turnstile" bind:this={turnstileRef}></div>
		</div>
		<div
			class="tk-geetest-container"
			hidden={captchaProvider !== "Geetest"}
			bind:this={geetestRef}
		></div>
		<div
			class="tk-cap-container"
			hidden={captchaProvider !== "Cap"}
			bind:this={capRef}
		></div>
	</div>
	{#if isPreviewing}
		<div class="tk-preview-container" bind:this={previewRef}>
			{@html commentHtml}
		</div>
	{/if}
</div>

<style>
	.tk-submit {
		margin-top: 0.25rem;
	}
	.tk-submit.tk-fade-in {
		animation: tk-fade-in 180ms ease-out;
	}
	@keyframes tk-fade-in {
		from {
			opacity: 0;
			transform: translateY(4px);
		}
		to {
			opacity: 1;
			transform: translateY(0);
		}
	}
	.tk-submit-main {
		align-items: flex-start;
	}
	.tk-col {
		flex: 1 1 auto;
		min-width: 0;
		display: flex;
		flex-direction: column;
	}
	.tk-textarea {
		display: block;
		width: 100%;
		min-height: 5.6rem;
		resize: none;
		border: 1px solid color-mix(in oklab, var(--line-divider) 75%, transparent);
		border-radius: 0.7rem;
		background-color: color-mix(in oklab, var(--btn-regular-bg) 62%, transparent);
		backdrop-filter: blur(10px);
		-webkit-backdrop-filter: blur(10px);
		background-position: right bottom;
		background-repeat: no-repeat;
		background-size: auto 100%;
		padding: 0.6rem 0.75rem;
		font-size: 0.85rem;
		line-height: 1.65;
		outline: none;
		transition: border-color 0.15s ease, box-shadow 0.15s ease;
	}
	.tk-textarea::placeholder {
		color: color-mix(in oklab, currentColor 45%, transparent);
	}
	.tk-textarea:focus {
		border-color: var(--primary);
		box-shadow: 0 0 0 2px color-mix(in oklab, var(--primary) 22%, transparent);
	}
	.tk-input__count {
		align-self: flex-end;
		margin-top: 0.2rem;
		font-size: 0.68rem;
		opacity: 0.45;
	}
	.tk-submit-actions {
		flex-wrap: wrap;
		align-items: center;
		gap: 0.35rem;
		margin-top: 0.55rem;
	}
	.tk-submit-actions-start {
		display: inline-flex;
		align-items: center;
		gap: 0.2rem;
		margin-right: auto;
	}
	.tk-submit-action-icon {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 1.9rem;
		height: 1.9rem;
		border: 0;
		border-radius: 0.5rem;
		background: transparent;
		color: var(--btn-content);
		font-size: 1.05rem;
		text-decoration: none;
		transition: background 0.15s ease, color 0.15s ease;
	}
	.tk-submit-action-icon:hover {
		background: var(--btn-regular-bg);
		color: var(--primary);
	}
	.tk-owo-trigger :global(svg) {
		width: 1.05rem;
		height: 1.05rem;
		fill: currentColor;
	}
	.tk-advanced-trigger svg {
		width: 1.05rem;
		height: 1.05rem;
	}
	.tk-advanced-trigger--active {
		background: var(--btn-regular-bg);
		color: var(--primary);
	}
	.tk-advanced-panel {
		margin-top: 0.45rem;
		padding: 0.55rem 0.75rem;
		border: 1px dashed color-mix(in oklab, var(--line-divider) 80%, transparent);
		border-radius: 0.7rem;
		background: color-mix(in oklab, var(--btn-regular-bg) 52%, transparent);
		backdrop-filter: blur(10px);
		-webkit-backdrop-filter: blur(10px);
	}
	.tk-advanced-field {
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
	}
	.tk-advanced-label {
		font-size: 0.72rem;
		opacity: 0.7;
	}
	.tk-advanced-input {
		width: 100%;
		border: 1px solid color-mix(in oklab, var(--line-divider) 75%, transparent);
		border-radius: 0.5rem;
		background-color: color-mix(in oklab, var(--btn-regular-bg) 62%, transparent);
		padding: 0.45rem 0.6rem;
		font-size: 0.82rem;
		line-height: 1.5;
		outline: none;
		transition: border-color 0.15s ease, box-shadow 0.15s ease;
	}
	.tk-advanced-input::placeholder {
		color: color-mix(in oklab, currentColor 45%, transparent);
	}
	.tk-advanced-input:focus {
		border-color: var(--primary);
		box-shadow: 0 0 0 2px color-mix(in oklab, var(--primary) 22%, transparent);
	}
	.tk-markdown-link {
		opacity: 0.6;
	}
	.tk-markdown-link:hover {
		opacity: 1;
	}
	.tk-input-image {
		display: none;
	}
	.tk-turnstile-container,
	.tk-geetest-container,
	.tk-cap-container {
		flex: 1 1 100%;
		margin-top: 0.2rem;
	}
	.tk-preview-container {
		margin-top: 0.55rem;
		padding: 0.65rem 0.8rem;
		border: 1px dashed color-mix(in oklab, var(--line-divider) 80%, transparent);
		border-radius: 0.7rem;
		background: color-mix(in oklab, var(--btn-regular-bg) 52%, transparent);
		backdrop-filter: blur(10px);
		-webkit-backdrop-filter: blur(10px);
		font-size: 0.85rem;
		line-height: 1.65;
		overflow-wrap: anywhere;
	}
	/* OwO 表情面板 */
	.tk-owo-root {
		position: relative;
		display: inline-flex;
		align-items: center;
	}
	.tk-owo-panel {
		position: absolute;
		top: 0;
		left: 0;
		z-index: 1000;
		width: min(21rem, calc(100vw - 3rem));
		max-width: calc(100vw - 1.5rem);
		padding: 0.45rem;
		display: flex;
		flex-direction: column;
		gap: 0.4rem;
		border-radius: 0.75rem;
		border: 1px solid var(--line-divider);
		background: var(--float-panel-bg);
		backdrop-filter: blur(18px);
		-webkit-backdrop-filter: blur(18px);
		box-shadow: var(--card-shadow);
	}
	.tk-owo-panel--loading {
		min-height: 5rem;
		flex-direction: row;
		align-items: center;
		justify-content: center;
		font-size: 0.78rem;
		gap: 0.4rem;
		opacity: 0.75;
	}
	.tk-owo-items {
		display: flex;
		flex-wrap: wrap;
		align-content: flex-start;
		gap: 0.22rem;
		min-height: 0;
		max-height: 12.5rem;
		overflow-y: auto;
		padding: 0.1rem;
	}
	.tk-owo-items--grid {
		display: grid;
		grid-template-columns: repeat(8, minmax(0, 1fr));
		grid-auto-rows: 2.55rem;
		gap: 0.15rem;
	}
	.tk-owo-item {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-width: 0;
		max-width: 100%;
		min-height: 2.1rem;
		padding: 0.2rem 0.45rem;
		border: 0;
		border-radius: 0.45rem;
		background: transparent;
		color: inherit;
		font-size: 0.95rem;
		line-height: 1.35;
		white-space: pre;
		overflow: hidden;
		text-overflow: ellipsis;
		transition: background 0.12s ease, transform 0.12s ease;
	}
	.tk-owo-items--grid .tk-owo-item {
		height: 100%;
		min-height: 0;
		padding: 0.14rem;
		font-size: 1.05rem;
		white-space: normal;
	}
	.tk-owo-item:hover {
		background: var(--btn-regular-bg);
	}
	.tk-owo-items:not(.tk-owo-items--grid) .tk-owo-item:hover {
		background: color-mix(in oklab, var(--primary) 18%, transparent);
	}
	.tk-owo-item :global(img),
	.tk-owo-item :global(svg) {
		display: block;
		width: auto;
		height: auto;
		max-width: 100%;
		max-height: 100%;
		object-fit: contain;
		pointer-events: none;
	}
	.tk-owo-items--grid .tk-owo-item :global(img),
	.tk-owo-items--grid .tk-owo-item :global(svg) {
		max-width: 100%;
		max-height: 2rem;
	}
	.tk-owo-tabs {
		display: flex;
		flex-wrap: wrap;
		gap: 0.2rem;
		padding-top: 0.35rem;
		border-top: 1px solid var(--line-divider);
		max-height: 4.5rem;
		overflow-y: auto;
	}
	.tk-owo-tab {
		padding: 0.2rem 0.5rem;
		border: 0;
		border-radius: 999px;
		background: transparent;
		color: inherit;
		opacity: 0.6;
		font-size: 0.7rem;
		white-space: nowrap;
		transition: background 0.15s ease, opacity 0.15s ease;
	}
	.tk-owo-tab:hover {
		opacity: 1;
		background: var(--btn-regular-bg);
	}
	.tk-owo-tab.active {
		opacity: 1;
		background: var(--primary);
		color: #fff;
	}
	@media (max-width: 640px) {
		.tk-owo-items--grid {
			grid-template-columns: repeat(7, minmax(0, 1fr));
		}
	}
</style>
