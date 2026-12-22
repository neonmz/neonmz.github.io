<script lang="ts">
import {
	adminLocaleVersion,
	loadAdminLanguage,
	translate,
	type TranslationKey,
} from "@/components/twikoo/i18n";
import { resolveAvatarUrl } from "@/components/twikoo/utils/avatar";
import { renderCode } from "@/components/twikoo/utils/highlight";
import { parseMarkdown } from "@/components/twikoo/utils/marked";
import { sanitizeHtml } from "@/components/twikoo/utils/sanitize";
import { at } from "@/i18n/account";
import { language } from "@/i18n/client";
import {
	checkTwikooAdmin,
	deleteTwikooComment,
	exportTwikooCollection,
	fetchTwikooAdminConfig,
	fetchTwikooComments,
	getTwikooPasswordStatus,
	importTwikooComments,
	isNeedLoginError,
	loginTwikoo,
	logoutTwikoo,
	saveTwikooConfig,
	setTwikooComment,
	setupTwikooPassword,
	testTwikooEmail,
	type TwikooAdminComment,
} from "@/utils/twikoo-admin";
import { get } from "svelte/store";
import { onMount, tick } from "svelte";
import {
	TWIKOO_CONFIG_GROUPS,
	TWIKOO_CONFIG_SETTING_MAP,
	TWIKOO_CONFIG_SETTINGS,
} from "./twikoo-config-schema";

type TwikooTab = "comments" | "config" | "import" | "export";

/** 站点语言代码 → Twikoo 语言标识 */
function twikooLang(lang: string): string {
	const map: Record<string, string> = {
		zh_CN: "zh-CN",
		zh_TW: "zh-TW",
		zh_HK: "zh-HK",
		ja: "ja-JP",
		ko: "ko-KR",
		vi: "vi-VN",
		id: "id-ID",
		en: "en",
	};
	return map[lang] ?? "en";
}

/** 取 Twikoo 自带词条（显式传 lang，保证 Svelte 模板随语言切换重渲染） */
function tk(key: string, lang?: string): string {
	return translate(
		key as TranslationKey,
		twikooLang(lang ?? get(language)),
	);
}

/** 管理后台当前已加载完成的语言（词表异步加载完成前保持旧语言，避免空白文案） */
let adminLang = "";
let adminLangSeq = 0;

/** 加载目标语言的管理后台词表；加载完成后再切换 adminLang */
async function syncAdminLanguage(lang: string): Promise<void> {
	const target = twikooLang(lang);
	const seq = ++adminLangSeq;
	if (adminLang === target) return;
	await loadAdminLanguage({ lang: target });
	if (seq !== adminLangSeq) return;
	adminLang = target;
}

/** 管理后台词表（ADMIN_*）独立于评论区词表懒加载；语言变化时加载完成后同步切换 */
$: void syncAdminLanguage($language);

let rootEl: HTMLDivElement | null = null;

function errMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

let ready = false;
let isAdmin = false;
let passwordSet = true;
let serverVersion = "";
let loginError = "";
let loginBusy = false;
let password = "";
let passwordConfirm = "";

let tab: TwikooTab = "comments";

/* ---------- 评论 ---------- */
let comments: TwikooAdminComment[] = [];
let count = 0;
let page = 1;
let per = 10;
let keyword = "";
let typeFilter = "";
let commentsLoading = false;
let commentsError = "";
let editingId = "";
let editingText = "";
let savingEdit = false;
let securityAlert: { id: string; message: string; url: string } | null = null;
let resolvedTargets: Record<string, TwikooAdminComment> = {};
let highlightId = "";
let highlightTimer: number | null = null;

/* ---------- 配置 ---------- */
let adminConfig: Record<string, string> = {};
let configDraft: Record<string, string> = {};
let listDraft: Record<string, string[]> = {};
let configLoading = false;
let configSaving = false;
let configMessage = "";
let configError = "";
let configFilter = "";
let newConfigKey = "";
let newConfigValue = "";
let emailTestAddress = "";
let emailTestResult = "";
let emailTesting = false;

/* ---------- 导入 / 导出 ---------- */
let importSource = "";
let importFileName = "";
let importFileText = "";
let importLog = "";
let importing = false;
let exportMessage = "";
let exporting = "";

let totalPages = 1;
let configKeys: string[] = [];
let configGroups: { id: string; name: string; keys: string[] }[] = [];

$: totalPages = Math.max(1, Math.ceil(count / per));
$: configKeys = buildConfigKeys(configFilter, configDraft, adminLang);
$: configGroups = buildConfigGroups(configKeys, adminLang);

function buildConfigKeys(
	filterText: string,
	draft: Record<string, string>,
	lang: string,
): string[] {
	const filter = filterText.trim().toLowerCase();
	return Object.keys(draft)
		.filter((key) => {
			if (!filter) return true;
			const desc = tk(`ADMIN_CONFIG_ITEM_${key}`, lang).toLowerCase();
			return key.toLowerCase().includes(filter) || desc.includes(filter);
		})
		.sort((a, b) => a.localeCompare(b));
}

function buildConfigGroups(
	keys: string[],
	lang: string,
): { id: string; name: string; keys: string[] }[] {
	const groups: { id: string; name: string; keys: string[] }[] = [
		...TWIKOO_CONFIG_GROUPS.map((group) => ({
			id: group.id,
			name: tk(group.labelKey, lang),
			keys: [],
		})),
		{ id: "other", name: at("twGroupOther", lang), keys: [] },
	];
	for (const key of keys) {
		const groupId = TWIKOO_CONFIG_SETTING_MAP.get(key)?.group ?? "other";
		groups.find((group) => group.id === groupId)?.keys.push(key);
	}
	return groups.filter((group) => group.keys.length > 0);
}

/**
 * 以 schema 全量键为底，叠加服务端已保存的配置。
 * 未配置项保持空串，避免把默认值伪装成“已手动填写”。
 */
function buildConfigDraft(server: Record<string, string>): Record<string, string> {
	const draft: Record<string, string> = {};
	for (const setting of TWIKOO_CONFIG_SETTINGS) draft[setting.key] = "";
	return { ...draft, ...server };
}

/** 由服务端配置生成配置页签草稿 */
function buildConfigListDraft(
	draft: Record<string, string>,
): Record<string, string[]> {
	const lists: Record<string, string[]> = {};
	for (const [key, value] of Object.entries(draft)) {
		if (isListKey(key)) lists[key] = splitList(value);
	}
	return lists;
}

/** 配置项当前是否已在服务端配置中存在 */
function isConfigSet(key: string, server: Record<string, string>): boolean {
	return  Object.hasOwn(server, key);
}

/** 取配置项展示用的 placeholder（仅示例，不写入值） */
function configPlaceholder(key: string, lang: string): string {
	const example = TWIKOO_CONFIG_SETTING_MAP.get(key)?.example;
	if (!example) return "";
	return `${tk("ADMIN_CONFIG_EXAMPLE", lang)}${example}`;
}

/** 配置项联动显示判断（读取草稿中的当前值） */
function isConfigVisible(key: string, draft: Record<string, string>): boolean {
	const showIf = TWIKOO_CONFIG_SETTING_MAP.get(key)?.showIf;
	if (!showIf) return true;
	return showIf((other) => draft[other] ?? "");
}

function isSecretKey(key: string): boolean {
	return /PASS|SECRET|PRIVATE|CREDENTIAL/i.test(key);
}

function isLongKey(key: string, value: string): boolean {
	return (
		value.length > 72 ||
		value.includes("\n") ||
		/TEMPLATE|PLACEHOLDER|FORBIDDEN|BLOCKED|EMOTION_CDN/.test(key)
	);
}

/** 逗号分隔的配置项：拆成多行输入，保存时再拼接 */
const LIST_KEYS = new Set([
	"EMOTION_CDN",
	"FORBIDDEN_WORDS",
	"BLOCKED_WORDS",
	"CORS_ALLOW_ORIGIN",
	"DISPLAYED_FIELDS",
	"REQUIRED_FIELDS",
	"HIGHLIGHT_PLUGIN",
]);

function isListKey(key: string): boolean {
	return LIST_KEYS.has(key);
}

function splitList(value: string): string[] {
	const items = value
		.split(",")
		.map((item) => item.trim())
		.filter(Boolean);
	return items.length > 0 ? items : [""];
}

function syncList(key: string): void {
	const joined = (listDraft[key] ?? [])
		.map((item) => item.trim())
		.filter(Boolean)
		.join(",");
	configDraft = { ...configDraft, [key]: joined };
}

function updateListItem(key: string, index: number, value: string): void {
	const items = [...(listDraft[key] ?? [""])];
	items[index] = value;
	listDraft = { ...listDraft, [key]: items };
	syncList(key);
}

function addListItem(key: string): void {
	listDraft = { ...listDraft, [key]: [...(listDraft[key] ?? [""]), ""] };
}

function removeListItem(key: string, index: number): void {
	const items = [...(listDraft[key] ?? [""])];
	items.splice(index, 1);
	listDraft = {
		...listDraft,
		[key]: items.length > 0 ? items : [""],
	};
	syncList(key);
}

function authLost(error: unknown): boolean {
	if (!isNeedLoginError(error)) return false;
	logoutTwikoo();
	isAdmin = false;
	loginError = errMessage(error);
	void init();
	return true;
}

async function init(): Promise<void> {
	try {
		await syncAdminLanguage(get(language));
		const auth = await checkTwikooAdmin();
		serverVersion = auth.version;
		if (auth.isAdmin) {
			isAdmin = true;
			loginError = "";
			await loadComments();
		} else {
			isAdmin = false;
			const status = await getTwikooPasswordStatus();
			passwordSet = status.status;
			if (!serverVersion && status.version) serverVersion = status.version;
		}
	} catch (error) {
		loginError = errMessage(error);
	} finally {
		ready = true;
	}
}

async function submitLogin(): Promise<void> {
	if (loginBusy || !password) {
		loginError = tk("ADMIN_PASSWORD_REQUIRED", $language);
		return;
	}
	loginBusy = true;
	loginError = "";
	try {
		await loginTwikoo(password);
		const auth = await checkTwikooAdmin();
		if (!auth.isAdmin) {
			loginError = tk("ADMIN_LOGIN_FAILED", $language);
			return;
		}
		password = "";
		serverVersion = auth.version || serverVersion;
		isAdmin = true;
		tab = "comments";
		await loadComments();
	} catch (error) {
		loginError = errMessage(error);
	} finally {
		loginBusy = false;
	}
}

async function submitSetup(): Promise<void> {
	if (loginBusy) return;
	if (!password) {
		loginError = tk("ADMIN_PASSWORD_REQUIRED", $language);
		return;
	}
	if (password !== passwordConfirm) {
		loginError = at("twPasswordMismatch", $language);
		return;
	}
	loginBusy = true;
	loginError = "";
	try {
		await setupTwikooPassword(password);
		passwordSet = true;
		loginBusy = false;
		await submitLogin();
	} catch (error) {
		loginError = errMessage(error);
	} finally {
		loginBusy = false;
	}
}

function logout(): void {
	logoutTwikoo();
	isAdmin = false;
	password = "";
	passwordConfirm = "";
	loginError = "";
	comments = [];
	adminConfig = {};
	configDraft = {};
	importLog = "";
	editingId = "";
}

function selectTab(next: TwikooTab): void {
	tab = next;
	if (next === "comments" && comments.length === 0 && !commentsLoading) {
		void loadComments();
	} else if (next === "config" && Object.keys(configDraft).length === 0) {
		void loadConfig();
	}
}

/* ============================ 评论 ============================ */

/** 评论列表渲染后用站点代码渲染器（Expressive Code）增强代码块 */
async function applyRendering(): Promise<void> {
	await tick();
	if (!rootEl) return;
	for (const body of rootEl.querySelectorAll<HTMLElement>(
		".tw-comment-body",
	)) {
		renderCode(body, undefined, undefined);
	}
}

/** 评论正文节点挂载时立即走站点代码渲染器（切页/取消编辑重建节点后也能恢复） */
function enhanceCode(node: HTMLElement): void {
	renderCode(node, undefined, undefined);
}

/** Expressive Code 复制按钮点击（/admin 页面没有 MarkdownEnhancements 的全局委托） */
function onCopyClick(event: MouseEvent): void {
	const target = event.target as Element | null;
	const button = target?.closest?.(".copy-btn") as HTMLElement | null;
	if (!button || !rootEl?.contains(button)) return;
	const pre = button.closest("pre");
	const codeEl = pre?.querySelector("code");
	const code = Array.from(codeEl?.querySelectorAll(".code:not(summary *)") ?? [])
		.map((el) => el.textContent)
		.map((text) => (text === "\n" ? "" : text))
		.join("\n");
	void navigator.clipboard
		.writeText(code)
		.then(() => {
			button.classList.add("success");
			const previous = button.getAttribute("data-timeout-id");
			if (previous) clearTimeout(Number(previous));
			const timeoutId = window.setTimeout(
				() => button.classList.remove("success"),
				1000,
			);
			button.setAttribute("data-timeout-id", String(timeoutId));
		})
		.catch(() => {
			/* clipboard unavailable */
		});
}

async function loadComments(): Promise<void> {
	commentsLoading = true;
	commentsError = "";
	try {
		const result = await fetchTwikooComments({
			per,
			page,
			keyword: keyword.trim(),
			type: typeFilter,
		});
		count = result.count;
		comments = result.data.map((comment) => ({
			...comment,
			comment: sanitizeHtml(comment.comment),
		}));
		void resolveReplyTargets();
	} catch (error) {
		if (!authLost(error)) commentsError = errMessage(error);
	} finally {
		commentsLoading = false;
	}
	void applyRendering();
}

function searchComments(): void {
	page = 1;
	void loadComments();
}

function goPage(next: number): void {
	if (next < 1 || next > totalPages) return;
	page = next;
	void loadComments();
}

async function runCommentAction(
	action: () => Promise<void>,
): Promise<void> {
	commentsError = "";
	try {
		await action();
		await loadComments();
	} catch (error) {
		if (!authLost(error)) commentsError = errMessage(error);
	}
}

function toggleSpam(comment: TwikooAdminComment): void {
	void runCommentAction(() =>
		setTwikooComment(comment._id, { isSpam: !comment.isSpam }),
	);
}

function toggleTop(comment: TwikooAdminComment): void {
	void runCommentAction(() =>
		setTwikooComment(comment._id, { top: !comment.top }),
	);
}

function removeComment(comment: TwikooAdminComment): void {
	if (!confirm(tk("ADMIN_COMMENT_DELETE_CONFIRM", $language))) return;
	void runCommentAction(async () => {
		await deleteTwikooComment(comment._id);
		if (comments.length === 1 && page > 1) page -= 1;
	});
}

function startEdit(comment: TwikooAdminComment): void {
	editingId = comment._id;
	editingText = comment.markdown ?? comment.comment ?? "";
}

function cancelEdit(comment: TwikooAdminComment): void {
	const original = comment.markdown ?? comment.comment ?? "";
	if (editingText !== original && !confirm(tk("ADMIN_COMMENT_EDIT_DISCARD_CONFIRM", $language))) {
		return;
	}
	editingId = "";
	editingText = "";
}

async function saveEdit(comment: TwikooAdminComment): Promise<void> {
	if (savingEdit) return;
	savingEdit = true;
	commentsError = "";
	try {
		const markdown = editingText;
		const html = sanitizeHtml(parseMarkdown(markdown));
		await setTwikooComment(comment._id, { comment: html, markdown });
		editingId = "";
		editingText = "";
		await loadComments();
	} catch (error) {
		if (!authLost(error)) commentsError = errMessage(error);
	} finally {
		savingEdit = false;
	}
}

function viewComment(comment: TwikooAdminComment): void {
	const target = `${comment.url ?? ""}#${comment._id}`;
	try {
		const url = new URL(target, window.location.origin);
		if (url.hostname !== window.location.hostname) {
			securityAlert = {
				id: comment._id,
				message: tk("ADMIN_COMMENT_SECURITY_ALERT", $language),
				url: target,
			};
			return;
		}
		window.open(target, "_blank", "noopener");
	} catch {
		securityAlert = {
			id: comment._id,
			message: tk("ADMIN_COMMENT_PARSE_ERROR", $language),
			url: comment.url ?? "",
		};
	}
}

async function copyText(text: string): Promise<void> {
	try {
		await navigator.clipboard.writeText(text);
	} catch {
		/* ignore */
	}
}

function formatTime(value?: number): string {
	if (!value) return "";
	try {
		return new Date(value).toLocaleString();
	} catch {
		return "";
	}
}

function initials(name?: string): string {
	return (name ?? "?").trim().slice(0, 1).toUpperCase() || "?";
}

function avatarUrl(comment: TwikooAdminComment): string {
	return resolveAvatarUrl(
		{
			avatar: comment.avatar,
			mailMd5: comment.mailMd5,
			mail: comment.mail,
			nick: comment.nick,
		},
		{},
	);
}

function targetIdOf(comment: TwikooAdminComment): string {
	return comment.pid || comment.rid || "";
}

/** 被回复评论的展示昵称：ruser 优先，其次从当前列表/已解析缓存中取目标 nick */
function targetNick(comment: TwikooAdminComment): string {
	if (comment.ruser) return comment.ruser;
	const id = targetIdOf(comment);
	if (!id) return "";
	const local =
		comments.find((item) => item._id === id) || resolvedTargets[id];
	return local?.nick || id.slice(0, 8);
}

/** 拉取全部评论（用于查找不在当前页的目标评论） */
async function fetchAllComments(): Promise<TwikooAdminComment[]> {
	const all: TwikooAdminComment[] = [];
	let current = 1;
	for (;;) {
		const result = await fetchTwikooComments({
			per: 100,
			page: current,
			keyword: "",
			type: "",
		});
		all.push(...result.data);
		if (
			result.data.length === 0 ||
			all.length >= result.count ||
			current >= 20
		) {
			break;
		}
		current += 1;
	}
	return all;
}

/** 为当前页回复评论补齐目标评论信息（目标不在当前页时异步拉取） */
async function resolveReplyTargets(): Promise<void> {
	const missing = [
		...new Set(
			comments
				.filter((comment) => targetIdOf(comment) && !comment.ruser)
				.map((comment) => targetIdOf(comment))
				.filter(
					(id) =>
						id &&
						!comments.some((item) => item._id === id) &&
						!resolvedTargets[id],
				),
		),
	];
	if (missing.length === 0) return;
	try {
		const all = await fetchAllComments();
		const next = { ...resolvedTargets };
		for (const id of missing) {
			const found = all.find((item) => item._id === id);
			if (found) next[id] = found;
		}
		resolvedTargets = next;
	} catch {
		/* 目标解析失败时保留短 id 兜底 */
	}
}

function scrollToComment(id: string): void {
	const el = rootEl?.querySelector(
		`[data-comment-id="${CSS.escape(id)}"]`,
	) as HTMLElement | null;
	if (!el) return;
	el.scrollIntoView({ behavior: "smooth", block: "center" });
	highlightId = id;
	if (highlightTimer !== null) clearTimeout(highlightTimer);
	highlightTimer = window.setTimeout(() => {
		highlightId = "";
		highlightTimer = null;
	}, 1800);
}

/** 点击「回复 xxx」定位到被回复的评论（不在当前页时自动翻页） */
async function locateComment(comment: TwikooAdminComment): Promise<void> {
	const id = targetIdOf(comment);
	if (!id) return;
	if (comments.some((item) => item._id === id)) {
		scrollToComment(id);
		return;
	}
	try {
		const all = await fetchAllComments();
		const index = all.findIndex((item) => item._id === id);
		if (index < 0) {
			commentsError = at("twReplyTargetMissing", $language);
			return;
		}
		keyword = "";
		typeFilter = "";
		per = 10;
		page = Math.floor(index / per) + 1;
		await loadComments();
		await tick();
		scrollToComment(id);
	} catch (error) {
		if (!authLost(error)) commentsError = errMessage(error);
	}
}

/* ============================ 配置 ============================ */

async function loadConfig(): Promise<void> {
	configLoading = true;
	configError = "";
	configMessage = "";
	try {
		const raw = await fetchTwikooAdminConfig();
		const next: Record<string, string> = {};
		for (const [key, value] of Object.entries(raw)) {
			if (["VERSION", "IS_ADMIN", "ADMIN_PASS", "CREDENTIALS"].includes(key)) {
				continue;
			}
			next[key] = value === undefined || value === null ? "" : String(value);
		}
		adminConfig = next;
		configDraft = buildConfigDraft(next);
		listDraft = buildConfigListDraft(configDraft);
		if (typeof raw.VERSION === "string" && raw.VERSION) {
			serverVersion = raw.VERSION;
		}
	} catch (error) {
		if (!authLost(error)) configError = errMessage(error);
	} finally {
		configLoading = false;
	}
}

async function saveConfig(): Promise<void> {
	if (configSaving) return;
	configError = "";
	configMessage = "";
	const changed: Record<string, string> = {};
	for (const [key, value] of Object.entries(configDraft)) {
		const configured = Object.hasOwn(adminConfig, key);
		// 未配置项保持空串时不算变更，避免把整个 schema 空值写进数据库
		if (!configured && value === "") continue;
		if ((adminConfig[key] ?? "") !== value) changed[key] = value;
	}
	if (Object.keys(changed).length === 0) {
		configMessage = at("twNoChanges", $language);
		return;
	}
	configSaving = true;
	try {
		await saveTwikooConfig(changed);
		await loadConfig();
		configMessage = tk("ADMIN_CONFIG_SAVED", $language);
	} catch (error) {
		if (!authLost(error)) configError = errMessage(error);
	} finally {
		configSaving = false;
	}
}

function resetConfig(): void {
	configDraft = buildConfigDraft(adminConfig);
	listDraft = buildConfigListDraft(configDraft);
	configMessage = "";
	configError = "";
}

function addConfigKey(): void {
	const key = newConfigKey.trim().toUpperCase();
	if (!key) return;
	if (!/^[A-Z0-9_]+$/.test(key)) {
		configError = at("twConfigKeyInvalid", $language);
		return;
	}
	configDraft = { ...configDraft, [key]: newConfigValue };
	if (isListKey(key)) {
		listDraft = { ...listDraft, [key]: splitList(newConfigValue) };
	}
	newConfigKey = "";
	newConfigValue = "";
	configError = "";
	configMessage = at("twConfigAdded", $language).replace("{key}", key);
}

async function sendTestEmail(): Promise<void> {
	if (emailTesting || !emailTestAddress.trim()) return;
	emailTesting = true;
	emailTestResult = "";
	try {
		emailTestResult = await testTwikooEmail(emailTestAddress.trim());
	} catch (error) {
		if (!authLost(error)) emailTestResult = errMessage(error);
	} finally {
		emailTesting = false;
	}
}

/* ============================ 导入 / 导出 ============================ */

function downloadJson(name: string, data: unknown): void {
	const blob = new Blob([JSON.stringify(data, null, 2)], {
		type: "application/json",
	});
	const url = URL.createObjectURL(blob);
	const anchor = document.createElement("a");
	anchor.href = url;
	anchor.download = name;
	anchor.click();
	setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function doExport(kind: "comment" | "counter" | "config"): Promise<void> {
	if (exporting) return;
	exporting = kind;
	exportMessage = "";
	try {
		if (kind === "config") {
			const raw = await fetchTwikooAdminConfig();
			const config: Record<string, unknown> = { ...raw };
			delete config.VERSION;
			delete config.ADMIN_PASS;
			delete config.CREDENTIALS;
			downloadJson("twikoo-config.json", config);
		} else {
			const data = await exportTwikooCollection(kind);
			downloadJson(`twikoo-${kind}.json`, data ?? []);
		}
		exportMessage = at("twExportDone", $language);
	} catch (error) {
		if (!authLost(error)) exportMessage = errMessage(error);
	} finally {
		exporting = "";
	}
}

async function onImportFile(event: Event): Promise<void> {
	const input = event.currentTarget as HTMLInputElement;
	const file = input.files?.[0];
	if (!file) return;
	importFileName = file.name;
	importFileText = await file.text();
}

async function runImport(): Promise<void> {
	if (importing) return;
	if (!importSource) {
		importLog = tk("ADMIN_IMPORT_SOURCE_REQUIRED", $language);
		return;
	}
	if (!importFileText) {
		importLog = tk("ADMIN_IMPORT_FILE_REQUIRED", $language);
		return;
	}
	importing = true;
	importLog = "";
	try {
		importLog = await importTwikooComments(importSource, importFileText);
	} catch (error) {
		if (!authLost(error)) importLog = errMessage(error);
	} finally {
		importing = false;
	}
}

onMount(() => {
	void init();
	rootEl?.addEventListener("click", onCopyClick);
	return () => {
		rootEl?.removeEventListener("click", onCopyClick);
	};
});
</script>

<div
	class="tw-admin"
	bind:this={rootEl}
	data-admin-locale={$adminLocaleVersion}
>
	{#if !ready || adminLang !== twikooLang($language)}
		<p class="text-50 tw-loading">{at("loading", $language)}</p>
	{:else if !isAdmin}
		<div class="tw-login">
			<h2 class="tw-title text-90">{tk("ADMIN_LOGIN_TITLE", $language)}</h2>
			{#if !passwordSet}
				<p class="tw-desc text-50">
					{at("twSetupDesc", $language)}
				</p>
				<form
					class="tw-form"
					onsubmit={(event) => {
						event.preventDefault();
						void submitSetup();
					}}
				>
					<label class="tw-field">
						<span class="text-50">{tk("ADMIN_SET_PASSWORD", $language)}</span>
						<input
							class="btn-regular tw-input"
							type="password"
							autocomplete="new-password"
							bind:value={password}
							placeholder={tk("ADMIN_SET_PASSWORD_PLACEHOLDER", $language)}
						/>
					</label>
					<label class="tw-field">
						<span class="text-50">{tk("ADMIN_SET_PASSWORD_CONFIRM", $language)}</span>
						<input
							class="btn-regular tw-input"
							type="password"
							autocomplete="new-password"
							bind:value={passwordConfirm}
							placeholder={tk("ADMIN_SET_PASSWORD_CONFIRM_PLACEHOLDER", $language)}
						/>
					</label>
					<button
						class="btn-regular tw-primary tw-submit"
						type="submit"
						disabled={loginBusy}
					>
						{loginBusy ? "…" : tk("ADMIN_REGIST", $language)}
					</button>
				</form>
			{:else}
				<p class="tw-desc text-50">
					{at("twLoginDesc", $language)}
				</p>
				<form
					class="tw-form"
					onsubmit={(event) => {
						event.preventDefault();
						void submitLogin();
					}}
				>
					<label class="tw-field">
						<span class="text-50">{tk("ADMIN_PASSWORD", $language)}</span>
						<input
							class="btn-regular tw-input"
							type="password"
							autocomplete="current-password"
							bind:value={password}
							placeholder={tk("ADMIN_PASSWORD_PLACEHOLDER", $language)}
						/>
					</label>
					<button
						class="btn-regular tw-primary tw-submit"
						type="submit"
						disabled={loginBusy}
					>
						{loginBusy ? "…" : tk("ADMIN_LOGIN", $language)}
					</button>
				</form>
			{/if}
			{#if loginError}
				<p class="tw-error" role="alert">{loginError}</p>
			{/if}
			{#if passwordSet}
				<a
					class="tw-link text-50"
					href="https://twikoo.js.org/faq.html"
					target="_blank"
					rel="noopener noreferrer"
				>
					{tk("ADMIN_FORGOT", $language)}
				</a>
			{/if}
		</div>
	{:else}
		<div class="tw-head">
			<div class="tw-head-text">
				<h2 class="tw-title text-90">{tk("ADMIN_TITLE", $language)}</h2>
				{#if serverVersion}
					<p class="tw-version text-50">Twikoo v{serverVersion}</p>
				{/if}
			</div>
			<button class="btn-regular tw-btn" type="button" onclick={logout}>
				{tk("ADMIN_LOGOUT", $language)}
			</button>
		</div>

		<nav class="tw-tabs" role="tablist">
			<button
				type="button"
				role="tab"
				aria-selected={tab === "comments"}
				class="tw-tab"
				class:active={tab === "comments"}
				onclick={() => selectTab("comments")}
			>
				{tk("ADMIN_COMMENT", $language)}
			</button>
			<button
				type="button"
				role="tab"
				aria-selected={tab === "config"}
				class="tw-tab"
				class:active={tab === "config"}
				onclick={() => selectTab("config")}
			>
				{tk("ADMIN_CONFIG", $language)}
			</button>
			<button
				type="button"
				role="tab"
				aria-selected={tab === "import"}
				class="tw-tab"
				class:active={tab === "import"}
				onclick={() => selectTab("import")}
			>
				{tk("ADMIN_IMPORT", $language)}
			</button>
			<button
				type="button"
				role="tab"
				aria-selected={tab === "export"}
				class="tw-tab"
				class:active={tab === "export"}
				onclick={() => selectTab("export")}
			>
				{tk("ADMIN_EXPORT", $language)}
			</button>
		</nav>

		{#if tab === "comments"}
			<div class="tw-panel">
				<div class="tw-filter">
					<input
						class="btn-regular tw-input tw-filter-input"
						type="text"
						bind:value={keyword}
						placeholder={tk("ADMIN_COMMENT_SEARCH_PLACEHOLDER", $language)}
						onkeydown={(event) => {
							if (event.key === "Enter") searchComments();
						}}
					/>
					<select class="btn-regular tw-select" bind:value={typeFilter}>
						<option value="">{tk("ADMIN_COMMENT_FILTER_ALL", $language)}</option>
						<option value="VISIBLE">{tk("ADMIN_COMMENT_FILTER_VISIBLE", $language)}</option>
						<option value="HIDDEN">{tk("ADMIN_COMMENT_FILTER_HIDDEN", $language)}</option>
					</select>
					<button
						class="btn-regular tw-btn tw-primary"
						type="button"
						onclick={searchComments}
					>
						{tk("ADMIN_COMMENT_SEARCH", $language)}
					</button>
					<button
						class="btn-regular tw-btn"
						type="button"
						disabled={commentsLoading}
						onclick={() => void loadComments()}
					>
						{at("twRefresh", $language)}
					</button>
				</div>

				{#if commentsError}
					<p class="tw-error" role="alert">{commentsError}</p>
				{/if}

				{#if commentsLoading}
					<p class="text-50 tw-loading">{at("loading", $language)}</p>
				{:else if comments.length === 0}
					<p class="text-50 tw-loading">{at("twNoComments", $language)}</p>
				{:else}
					<div class="tw-comment-list">
						{#each comments as comment (comment._id)}
							<article
								class="tw-comment"
								class:tw-comment-highlight={highlightId === comment._id}
								data-comment-id={comment._id}
							>
								<div class="tw-comment-head">
									<span class="tw-avatar-wrap">
										<span class="tw-avatar tw-avatar-fallback">{initials(comment.nick)}</span>
										{#if avatarUrl(comment)}
											<img
												class="tw-avatar tw-avatar-img"
												src={avatarUrl(comment)}
												alt=""
												loading="lazy"
												referrerpolicy="no-referrer"
												onerror={(event) => event.currentTarget.remove()}
											/>
										{/if}
									</span>
									<div class="tw-comment-meta">
										<div class="tw-comment-author">
											{#if comment.link}
												<a
													class="tw-author-link"
													href={comment.link}
													target="_blank"
													rel="noopener noreferrer nofollow"
												>
													{comment.nick || at("twAnonymous", $language)}
												</a>
											{:else}
												<span>{comment.nick || at("twAnonymous", $language)}</span>
											{/if}
											{#if comment.isSpam}
												<span class="tw-badge tw-badge-warn">
													{tk("ADMIN_COMMENT_IS_SPAM_SUFFIX", $language)}
												</span>
											{/if}
											{#if comment.top}
												<span class="tw-badge tw-badge-primary">
													{tk("ADMIN_COMMENT_TOP", $language)}
												</span>
											{/if}
											{#if targetIdOf(comment)}
												<button
													type="button"
													class="tw-badge tw-badge-reply"
													title={at("twReplyTo", $language).replace(
														"{name}",
														targetNick(comment),
													)}
													onclick={() => void locateComment(comment)}
												>
													{at("twReplyTo", $language).replace(
														"{name}",
														targetNick(comment),
													)}
												</button>
											{/if}
										</div>
										<div class="tw-comment-sub text-50">
											{#if comment.mail}
												<a href={`mailto:${comment.mail}`}>{comment.mail}</a>
											{/if}
											<span>{formatTime(comment.created)}</span>
											{#if comment.ipRegion}
												<span>{comment.ipRegion}</span>
											{/if}
											{#if comment.url}
												<span class="tw-comment-url">{comment.url}</span>
											{/if}
										</div>
									</div>
								</div>

								{#if editingId === comment._id}
									<textarea
										class="btn-regular tw-textarea"
										rows="5"
										bind:value={editingText}
									></textarea>
									<div class="tw-comment-actions">
										<button
											class="btn-regular tw-btn tw-btn-sm tw-primary"
											type="button"
											disabled={savingEdit}
											onclick={() => void saveEdit(comment)}
										>
											{tk("ADMIN_COMMENT_EDIT_SAVE", $language)}
										</button>
										<button
											class="btn-regular tw-btn tw-btn-sm"
											type="button"
											disabled={savingEdit}
											onclick={() => cancelEdit(comment)}
										>
											{tk("ADMIN_COMMENT_EDIT_CANCEL", $language)}
										</button>
									</div>
								{:else}
									<div
										class="tw-comment-body prose dark:prose-invert prose-base !max-w-none custom-md"
										use:enhanceCode
									>
										{@html comment.comment ?? ""}
									</div>
									<div class="tw-comment-actions">
										<button
											class="btn-regular tw-btn tw-btn-sm"
											type="button"
											onclick={() => viewComment(comment)}
										>
											{tk("ADMIN_COMMENT_VIEW", $language)}
										</button>
										{#if comment.isSpam}
											<button
												class="btn-regular tw-btn tw-btn-sm"
												type="button"
												onclick={() => toggleSpam(comment)}
											>
												{tk("ADMIN_COMMENT_SHOW", $language)}
											</button>
										{:else}
											<button
												class="btn-regular tw-btn tw-btn-sm"
												type="button"
												onclick={() => toggleSpam(comment)}
											>
												{tk("ADMIN_COMMENT_HIDE", $language)}
											</button>
										{/if}
										{#if !comment.rid}
											<button
												class="btn-regular tw-btn tw-btn-sm"
												type="button"
												onclick={() => toggleTop(comment)}
											>
												{comment.top
													? tk("ADMIN_COMMENT_UNTOP", $language)
													: tk("ADMIN_COMMENT_TOP", $language)}
											</button>
										{/if}
										<button
											class="btn-regular tw-btn tw-btn-sm"
											type="button"
											onclick={() => startEdit(comment)}
										>
											{tk("ADMIN_COMMENT_EDIT", $language)}
										</button>
										<button
											class="btn-regular tw-btn tw-btn-sm tw-danger"
											type="button"
											onclick={() => removeComment(comment)}
										>
											{tk("ADMIN_COMMENT_DELETE", $language)}
										</button>
									</div>
								{/if}

								{#if securityAlert && securityAlert.id === comment._id}
									<div class="tw-alert">
										<p>{securityAlert.message}</p>
										<div class="tw-alert-url">
											<code>{securityAlert.url}</code>
											<button
												class="btn-regular tw-btn tw-btn-sm"
												type="button"
												onclick={() =>
													securityAlert && void copyText(securityAlert.url)}
											>
												{at("twCopy", $language)}
											</button>
										</div>
									</div>
								{/if}
							</article>
						{/each}
					</div>

					<div class="tw-pagination">
						<span class="text-50">{at("twTotal", $language).replace("{n}", String(count))}</span>
						<button
							class="btn-regular tw-btn tw-btn-sm"
							type="button"
							disabled={page <= 1 || commentsLoading}
							onclick={() => goPage(page - 1)}
						>
							{at("twPrevPage", $language)}
						</button>
						<span class="text-50">{page} / {totalPages}</span>
						<button
							class="btn-regular tw-btn tw-btn-sm"
							type="button"
							disabled={page >= totalPages || commentsLoading}
							onclick={() => goPage(page + 1)}
						>
							{at("twNextPage", $language)}
						</button>
						<select
							class="btn-regular tw-select tw-select-sm"
							bind:value={per}
							onchange={() => {
								page = 1;
								void loadComments();
							}}
						>
							<option value={5}>{at("twPerPage", $language).replace("{n}", "5")}</option>
							<option value={10}>{at("twPerPage", $language).replace("{n}", "10")}</option>
							<option value={20}>{at("twPerPage", $language).replace("{n}", "20")}</option>
						</select>
					</div>
				{/if}
			</div>
		{:else if tab === "config"}
			<div class="tw-panel">
				{#if configLoading && Object.keys(configDraft).length === 0}
					<p class="text-50 tw-loading">{at("loading", $language)}</p>
				{:else}
					<div class="tw-filter">
						<input
							class="btn-regular tw-input tw-filter-input"
							type="text"
							bind:value={configFilter}
							placeholder={at("twConfigFilter", $language)}
						/>
						<button
							class="btn-regular tw-btn tw-primary"
							type="button"
							disabled={configSaving}
							onclick={() => void saveConfig()}
						>
							{configSaving ? tk("ADMIN_CONFIG_SAVING", $language) : tk("ADMIN_CONFIG_SAVE", $language)}
						</button>
						<button
							class="btn-regular tw-btn"
							type="button"
							disabled={configSaving}
							onclick={resetConfig}
						>
							{tk("ADMIN_CONFIG_RESET", $language)}
						</button>
					</div>
					{#if configError}
						<p class="tw-error" role="alert">{configError}</p>
					{/if}
					{#if configMessage}
						<p class="tw-success">{configMessage}</p>
					{/if}

					<div class="tw-config-groups">
						{#each configGroups as group (group.id)}
							<details class="tw-config-group" open>
								<summary class="tw-config-group-title text-90">
									{group.name}（{group.keys.length}）
								</summary>
								<div class="tw-config-items">
									{#each group.keys as key (key)}
										{@const setting = TWIKOO_CONFIG_SETTING_MAP.get(key)}
										{@const configured = isConfigSet(key, adminConfig)}
										{#if isConfigVisible(key, configDraft)}
											{@const desc = tk(`ADMIN_CONFIG_ITEM_${key}`, $language)}
											{@const placeholder = configPlaceholder(key, $language)}
											<div class="tw-config-item" class:tw-unset={!configured}>
												<label
													class="tw-config-label"
													for={isListKey(key) ? `tw-config-${key}-0` : `tw-config-${key}`}
												>
													<span class="tw-config-key text-90">{key}</span>
													{#if desc}
														<span class="tw-config-desc text-50">{desc}</span>
													{/if}
												</label>
												{#if setting?.options}
													<select
														id={`tw-config-${key}`}
														class="btn-regular tw-select tw-config-select"
														bind:value={configDraft[key]}
													>
														{#each setting.options as option (option.value)}
															<option value={option.value}>
																{option.labelKey
																	? tk(option.labelKey, $language)
																	: option.label}
															</option>
														{/each}
													</select>
												{:else if isListKey(key)}
													<div class="tw-list-editor">
														{#each listDraft[key] ?? [""] as item, index (index)}
															<div class="tw-list-row">
																<input
																	id={`tw-config-${key}-${index}`}
																	class="btn-regular tw-input"
																	type="text"
																	autocomplete="off"
																	value={item}
																	placeholder={placeholder
																		? `${placeholder} #${index + 1}`
																		: `${key} #${index + 1}`}
																	oninput={(event) =>
																		updateListItem(
																			key,
																			index,
																			event.currentTarget.value,
																		)}
																/>
																<button
																	class="btn-regular tw-btn tw-btn-sm tw-list-remove"
																	type="button"
																	aria-label="remove"
																	onclick={() => removeListItem(key, index)}
																>
																	×
																</button>
															</div>
														{/each}
														<button
															class="btn-regular tw-btn tw-btn-sm tw-list-add"
															type="button"
															onclick={() => addListItem(key)}
														>
															+ {at("twAdd", $language)}
														</button>
													</div>
												{:else if setting?.type === "textarea" || isLongKey(key, configDraft[key] ?? "")}
													<textarea
														id={`tw-config-${key}`}
														class="btn-regular tw-textarea"
														rows="3"
														class:tw-secret={setting?.secret || isSecretKey(key)}
														placeholder={placeholder}
														bind:value={configDraft[key]}
													></textarea>
												{:else}
													<input
														id={`tw-config-${key}`}
														class="btn-regular tw-input"
														type={setting?.secret || isSecretKey(key) ? "password" : "text"}
														autocomplete="off"
														placeholder={placeholder}
														bind:value={configDraft[key]}
													/>
												{/if}
											</div>
										{/if}
									{/each}
								</div>
							</details>
						{/each}
					</div>

					<div class="tw-config-group">
						<h3 class="tw-config-group-title text-90">{at("twConfigAddTitle", $language)}</h3>
						<div class="tw-filter">
							<input
								class="btn-regular tw-input tw-filter-input"
								type="text"
								bind:value={newConfigKey}
								placeholder={at("twConfigKeyPlaceholder", $language)}
							/>
							<input
								class="btn-regular tw-input tw-filter-input"
								type="text"
								bind:value={newConfigValue}
								placeholder={at("twConfigValuePlaceholder", $language)}
							/>
							<button
								class="btn-regular tw-btn"
								type="button"
								onclick={addConfigKey}
							>
								{at("twAdd", $language)}
							</button>
						</div>
					</div>

					<div class="tw-config-group">
						<h3 class="tw-config-group-title text-90">
							{tk("ADMIN_CONFIG_EMAIL_TEST", $language)}
						</h3>
						<p class="tw-desc text-50">{tk("ADMIN_CONFIG_EMAIL_TEST_HELP", $language)}</p>
						<div class="tw-filter">
							<input
								class="btn-regular tw-input tw-filter-input"
								type="email"
								bind:value={emailTestAddress}
								placeholder="name@example.com"
							/>
							<button
								class="btn-regular tw-btn"
								type="button"
								disabled={emailTesting}
								onclick={() => void sendTestEmail()}
							>
								{tk("ADMIN_CONFIG_EMAIL_TEST_BTN", $language)}
							</button>
						</div>
						{#if emailTestResult}
							<pre class="tw-pre text-50">{tk("ADMIN_CONFIG_EMAIL_TEST_RESULT", $language)}{emailTestResult}</pre>
						{/if}
					</div>
				{/if}
			</div>
		{:else if tab === "import"}
			<div class="tw-panel">
				<p class="tw-desc text-50">{tk("ADMIN_IMPORT_WARN", $language)}</p>
				<div class="tw-form">
					<label class="tw-field">
						<span class="text-50">{tk("ADMIN_IMPORT_SELECT_SOURCE", $language)}</span>
						<select class="btn-regular tw-select" bind:value={importSource}>
							<option value="">{tk("ADMIN_IMPORT_SELECT", $language)}</option>
							<option value="valine">Valine (JSON)</option>
							<option value="disqus">Disqus (XML)</option>
							<option value="artalk">Artalk v1 (JSON)</option>
							<option value="artalk2">Artalk v2 (Artrans)</option>
							<option value="twikoo">Twikoo (JSON)</option>
						</select>
					</label>
					<label class="tw-field">
						<span class="text-50">{tk("ADMIN_IMPORT_SELECT_FILE", $language)}</span>
						<input
							class="tw-file"
							type="file"
							accept=".json,.xml,application/json,text/xml"
							onchange={onImportFile}
						/>
						{#if importFileName}
							<span class="text-50 tw-file-name">{importFileName}</span>
						{/if}
					</label>
					<button
						class="btn-regular tw-btn tw-primary"
						type="button"
						disabled={importing}
						onclick={() => void runImport()}
					>
						{importing ? tk("ADMIN_IMPORT_IMPORTING", $language) : tk("ADMIN_IMPORT_COMMENT", $language)}
					</button>
				</div>
				{#if importLog}
					<pre class="tw-pre tw-log text-75">{importLog}</pre>
				{/if}
			</div>
		{:else}
			<div class="tw-panel">
				<p class="tw-desc text-50">{tk("ADMIN_EXPORT_WARN", $language)}</p>
				<div class="tw-export-actions">
					<button
						class="btn-regular tw-btn"
						type="button"
						disabled={!!exporting}
						onclick={() => void doExport("comment")}
					>
						{tk("ADMIN_EXPORT_COMMENT", $language)}
					</button>
					<button
						class="btn-regular tw-btn"
						type="button"
						disabled={!!exporting}
						onclick={() => void doExport("counter")}
					>
						{tk("ADMIN_EXPORT_COUNTER", $language)}
					</button>
					<button
						class="btn-regular tw-btn"
						type="button"
						disabled={!!exporting}
						onclick={() => void doExport("config")}
					>
						{tk("ADMIN_CONFIG_EXPORT", $language)}
					</button>
				</div>
				{#if exportMessage}
					<p class="tw-success">{exportMessage}</p>
				{/if}
			</div>
		{/if}
	{/if}
</div>

<style>
	.tw-admin {
		display: flex;
		flex-direction: column;
		gap: 1rem;
	}
	.tw-loading {
		margin: 0.5rem 0;
		font-size: 0.85rem;
	}
	.tw-title {
		margin: 0;
		font-size: 1.15rem;
		font-weight: 700;
		line-height: 1.3;
	}
	.tw-desc {
		margin: 0;
		font-size: 0.83rem;
		line-height: 1.55;
		white-space: pre-line;
	}
	.tw-login {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
		max-width: 24rem;
		margin: 1rem auto;
		padding: 0.5rem 0;
	}
	.tw-form {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
	}
	.tw-field {
		display: flex;
		flex-direction: column;
		gap: 0.35rem;
		font-size: 0.8rem;
	}
	.tw-input {
		width: 100%;
		padding: 0.5rem 0.7rem;
		border-radius: 0.5rem;
		font-size: 0.85rem;
		text-align: left;
		outline: none;
	}
	.tw-input:focus {
		box-shadow: 0 0 0 2px var(--primary);
	}
	.tw-select {
		padding: 0.45rem 0.6rem;
		border-radius: 0.5rem;
		font-size: 0.82rem;
		outline: none;
	}
	.tw-select-sm {
		padding: 0.3rem 0.5rem;
		font-size: 0.75rem;
	}
	.tw-textarea {
		width: 100%;
		padding: 0.6rem 0.7rem;
		border-radius: 0.5rem;
		font-size: 0.82rem;
		line-height: 1.55;
		resize: vertical;
		outline: none;
		font-family: inherit;
	}
	.tw-btn {
		padding: 0.45rem 0.85rem;
		border-radius: 0.5rem;
		font-size: 0.82rem;
		font-weight: 600;
		white-space: nowrap;
	}
	.tw-btn:disabled {
		opacity: 0.55;
		cursor: not-allowed;
	}
	.tw-btn-sm {
		padding: 0.3rem 0.55rem;
		font-size: 0.75rem;
	}
	.tw-primary {
		background: var(--primary);
		color: #fff;
	}
	.tw-primary:hover {
		background: var(--primary);
		filter: brightness(1.06);
	}
	.tw-danger {
		color: #e5484d;
	}
	.tw-submit {
		justify-content: center;
	}
	.tw-error {
		margin: 0;
		font-size: 0.8rem;
		color: #e5484d;
		word-break: break-word;
	}
	.tw-success {
		margin: 0;
		font-size: 0.8rem;
		color: var(--primary);
	}
	.tw-link {
		font-size: 0.78rem;
		text-decoration: underline;
		align-self: flex-start;
	}
	.tw-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
	}
	.tw-version {
		margin: 0.25rem 0 0;
		font-size: 0.75rem;
	}
	.tw-tabs {
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem;
		padding-bottom: 0.5rem;
		border-bottom: 1px solid var(--line-divider);
	}
	.tw-tab {
		padding: 0.45rem 0.75rem;
		border-radius: 0.5rem;
		font-size: 0.82rem;
		font-weight: 600;
		color: var(--btn-content);
		transition: background 0.2s ease, color 0.2s ease;
	}
	.tw-tab:hover {
		background: var(--btn-plain-bg-hover);
	}
	.tw-tab.active {
		background: var(--primary);
		color: #fff;
	}
	.tw-panel {
		display: flex;
		flex-direction: column;
		gap: 0.85rem;
	}
	.tw-filter {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		align-items: center;
	}
	.tw-filter-input {
		flex: 1 1 14rem;
		min-width: 10rem;
	}
	.tw-comment-list {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
	}
	.tw-comment {
		display: flex;
		flex-direction: column;
		gap: 0.6rem;
		padding: 0.9rem 1rem;
		border: 1px solid var(--line-divider);
		border-radius: 0.75rem;
		transition: border-color 0.25s ease, box-shadow 0.25s ease;
	}
	.tw-comment-highlight {
		border-color: var(--primary);
		box-shadow: 0 0 0 2px color-mix(in srgb, var(--primary) 35%, transparent);
	}
	.tw-comment-head {
		display: flex;
		align-items: flex-start;
		gap: 0.65rem;
	}
	.tw-avatar-wrap {
		position: relative;
		width: 2.2rem;
		height: 2.2rem;
		flex: 0 0 auto;
	}
	.tw-avatar {
		width: 2.2rem;
		height: 2.2rem;
		border-radius: 9999px;
		object-fit: cover;
		flex: 0 0 auto;
	}
	.tw-avatar-img {
		position: absolute;
		inset: 0;
		background: var(--btn-regular-bg);
	}
	.tw-avatar-fallback {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		background: var(--primary);
		color: #fff;
		font-size: 0.85rem;
		font-weight: 700;
	}
	.tw-comment-meta {
		min-width: 0;
		flex: 1;
	}
	.tw-comment-author {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.4rem;
		font-size: 0.88rem;
		font-weight: 600;
	}
	.tw-author-link {
		color: var(--primary);
	}
	.tw-badge {
		padding: 0.05rem 0.4rem;
		border-radius: 0.35rem;
		background: var(--btn-regular-bg-hover);
		font-size: 0.68rem;
		font-weight: 600;
	}
	.tw-badge-primary {
		background: var(--primary);
		color: #fff;
	}
	.tw-badge-warn {
		background: #e7c000;
		color: #4a3c00;
	}
	.tw-badge-reply {
		cursor: pointer;
		transition: background 0.2s ease;
	}
	.tw-badge-reply:hover {
		background: var(--primary);
		color: #fff;
	}
	.tw-comment-sub {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		margin-top: 0.2rem;
		font-size: 0.74rem;
		word-break: break-all;
	}
	.tw-comment-sub a {
		text-decoration: underline;
	}
	.tw-comment-url {
		max-width: 100%;
	}
	.tw-comment-body :global(img) {
		max-width: min(100%, 300px);
		max-height: 300px;
		border-radius: 0.4rem;
	}
	.tw-comment-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem;
	}
	.tw-alert {
		padding: 0.6rem 0.75rem;
		border-radius: 0.5rem;
		background: var(--card-bg);
		font-size: 0.78rem;
		line-height: 1.5;
	}
	.tw-alert p {
		margin: 0 0 0.4rem;
	}
	.tw-alert-url {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		flex-wrap: wrap;
	}
	.tw-alert-url code {
		word-break: break-all;
		font-size: 0.75rem;
	}
	.tw-pagination {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem;
		font-size: 0.78rem;
	}
	.tw-config-groups {
		display: flex;
		flex-direction: column;
		gap: 0.6rem;
	}
	.tw-config-group {
		padding: 0 0 0.75rem;
		border-bottom: 1px dashed var(--line-divider);
	}
	.tw-config-group:last-child {
		padding-bottom: 0;
		border-bottom: none;
	}
	.tw-config-group-title {
		cursor: pointer;
		font-size: 0.85rem;
		font-weight: 700;
		margin: 0;
	}
	.tw-config-items {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
		margin-top: 0.65rem;
	}
	.tw-config-item {
		display: flex;
		flex-direction: column;
		gap: 0.35rem;
	}
	.tw-config-label {
		display: flex;
		flex-direction: column;
		gap: 0.15rem;
	}
	.tw-config-key {
		font-size: 0.78rem;
		font-weight: 700;
		font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
	}
	.tw-config-desc {
		font-size: 0.74rem;
		line-height: 1.5;
	}
	.tw-config-select {
		width: 100%;
	}
	.tw-config-item.tw-unset .tw-config-key {
		opacity: 0.65;
	}
	.tw-list-editor {
		display: flex;
		flex-direction: column;
		gap: 0.45rem;
	}
	.tw-list-row {
		display: flex;
		align-items: center;
		gap: 0.45rem;
	}
	.tw-list-remove {
		flex: 0 0 auto;
		min-width: 2rem;
		padding: 0.3rem 0.5rem;
	}
	.tw-list-add {
		align-self: flex-start;
	}
	.tw-pre {
		margin: 0;
		padding: 0.7rem 0.8rem;
		border-radius: 0.5rem;
		background: var(--btn-regular-bg);
		font-size: 0.75rem;
		line-height: 1.5;
		white-space: pre-wrap;
		word-break: break-word;
		max-height: 18rem;
		overflow: auto;
	}
	.tw-log {
		min-height: 6rem;
	}
	.tw-file {
		font-size: 0.8rem;
	}
	.tw-file-name {
		font-size: 0.75rem;
	}
	.tw-export-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}
	@media (max-width: 640px) {
		.tw-head {
			flex-direction: column;
			align-items: flex-start;
		}
	}
</style>
