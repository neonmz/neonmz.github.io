<script lang="ts">
import { onMount, tick } from "svelte";
import TkAction from "./TkAction.svelte";
import TkAvatar from "./TkAvatar.svelte";
import TkComment from "./TkComment.svelte";
import TkIcon from "./TkIcon.svelte";
import TkSubmit from "./TkSubmit.svelte";
import { commentLanguage, translate, type TranslationKey } from "./i18n";
import { at } from "@/i18n/account";
import { language } from "@/i18n/client";
import type { CommentDto, ServerConfig } from "./types";
import {
	convertLink,
	popupLightbox,
	renderCode,
	renderLinks,
	renderMath,
	sanitizeHtml,
	shouldRenderCode,
	timeago,
} from "./utils";
import {
	call,
	getAppState,
	getErrorMessage,
	getResponse,
	TwikooError,
	TwikooResponseError,
} from "./utils/api";

/** 评论 DTO */
export let comment: CommentDto;
/** 所属根评论 ID（回复时传递） */
export let replyId = "";
/** 是否处于「回复本楼」状态 */
export let replying = false;
/** 服务端配置 */
export let config: ServerConfig = {};
/** 向上冒泡回复目标变化（等价 1.x `reply` 事件） */
export let onReplyEvent: (id: string) => void = () => {};
/** 向上冒泡需要重新加载列表（等价 1.x `load` 事件） */
export let onLoadEvent: () => void = () => {};
/** 向上冒泡错误（由评论区统一渲染错误卡片） */
export let onErrorEvent: (error: TwikooError) => void = () => {};

const OS_LIST: Record<string, string> = {
	win: "windows",
	mac: "apple",
	ipad: "apple",
	iphone: "apple",
	ios: "apple",
	android: "android",
	ubuntu: "ubuntu",
	linux: "linux",
};

const BROWSER_LIST: Record<string, string> = {
	edge: "edge",
	chrome: "chrome",
	firefox: "firefox-browser",
	safari: "safari",
	explorer: "internet-explorer",
	ie: "internet-explorer",
};

let pid = "";
let ups = comment.ups ?? 0;
let downs = comment.downs ?? 0;
let liked = comment.liked === true;
let disliked = comment.disliked === true;
let likeLoading = false;
let adminLoading = false;
let localSpam = comment.isSpam === true;
let localTop = comment.top === true;

let isExpanded = false;
let hasExpand = false;
let isContentExpanded = false;
let hasContentExpand = false;

let mounted = false;
let renderedContentKey = "";
let commentRoot: HTMLDivElement | null = null;
let contentWrap: HTMLDivElement | null = null;
let contentRef: HTMLSpanElement | null = null;
let repliesRef: HTMLDivElement | null = null;

$: ups = comment.ups ?? 0;
$: downs = comment.downs ?? 0;
$: liked = comment.liked === true;
$: disliked = comment.disliked === true;
$: localSpam = comment.isSpam === true;
$: localTop = comment.top === true;

$: isAdmin = config.IS_ADMIN === true;
$: isPreset = comment.preset === true;
$: displayNick =
	comment.nick ||
	(isPreset ? translate("COMMENT_PRESET_SYSTEM", $commentLanguage) : "");
$: convertedLink = convertLink(comment.link);
$: sanitizedComment = isPreset
	? (comment.comment ?? "")
	: sanitizeHtml(comment.comment);
$: showExpand = hasExpand && !isExpanded;
$: showCollapse = hasExpand && isExpanded;
$: showContentExpand = hasContentExpand && !isContentExpanded;
$: showContentCollapse = hasContentExpand && isContentExpanded;
$: iconOs = getIconBy(comment.os ?? "", OS_LIST);
$: iconBrowser = getIconBy(comment.browser ?? "", BROWSER_LIST);

$: contentKey = [
	comment.id,
	comment.comment ?? "",
	config.HIGHLIGHT ?? "",
	config.HIGHLIGHT_THEME ?? "",
	config.HIGHLIGHT_PLUGIN ?? "",
].join("\u0000");

$: if (mounted && contentKey !== renderedContentKey) {
	renderedContentKey = contentKey;
	void tick().then(() => {
		if (!mounted) return;
		renderContentNow();
	});
}

$: if (mounted) {
	comment;
	replying;
	void tick().then(() => {
		if (mounted) measureReplies();
	});
}

function getIconBy(name: string, list: Record<string, string>): string {
	const lowerCaseName = name.toLowerCase();
	for (const key of Object.keys(list)) {
		if (lowerCaseName.indexOf(key) !== -1) return list[key];
	}
	return "window-maximize-regular";
}

function isoTime(ts?: number): string {
	try {
		return new Date(ts ?? 0).toJSON();
	} catch {
		return "";
	}
}

/** 预定义评论的稳定日期文本（SSR 与客户端一致，避免水合差异） */
function isoDate(ts?: number): string {
	const date = new Date(ts ?? 0);
	if (Number.isNaN(date.getTime())) return "";
	return date.toISOString().slice(0, 10);
}

/** 徽标文案：优先按 Twikoo 词表键翻译，否则原样显示 */
function badgeLabel(badge: string): string {
	return translate(badge as TranslationKey, $commentLanguage) || badge;
}

function localeTime(ts?: number, lang?: string): string {
	const locale = String(lang || "en").replace(/_/g, "-");
	try {
		return new Date(ts ?? 0).toLocaleString(locale);
	} catch {
		return new Date(ts ?? 0).toLocaleString();
	}
}

function measureReplies(): void {
	const el = repliesRef;
	if (comment.replies.length > 0 && el) {
		hasExpand = el.scrollHeight > 200 + 36;
	} else {
		hasExpand = false;
	}
}

function measureContentExpand(): void {
	const el = contentWrap;
	if (!el) return;
	hasContentExpand = hasContentExpand || el.scrollHeight > 500;
}

function attachImageLoadHooks(): void {
	contentRef?.querySelectorAll("img").forEach((imgEl) => {
		imgEl.onload = measureContentExpand;
	});
}

function applyContentRendering(): void {
	const el = contentRef;
	if (!el) return;
	// 预定义评论声明绕过渲染/消毒时，正文 HTML 已是最终形态，不再做任何后处理
	if (isPreset && comment.rawHtml) return;
	renderLinks(el);
	renderMath(el, getAppState().options.katex);
	if (shouldRenderCode(config.HIGHLIGHT)) {
		renderCode(el, config.HIGHLIGHT_THEME, config.HIGHLIGHT_PLUGIN);
	}
}

function renderContentNow(): void {
	measureContentExpand();
	attachImageLoadHooks();
	applyContentRendering();
}

function scrollToComment(): void {
	if (window.location.hash.indexOf(comment.id) === -1) return;
	commentRoot?.scrollIntoView({ behavior: "smooth" });
	isExpanded = true;
}

function scrollToPid(targetPid: string): void {
	document
		.getElementById(targetPid)
		?.scrollIntoView({ behavior: "smooth", block: "center" });
}

function onContentClick(event: MouseEvent): void {
	if (config.LIGHTBOX === "true") popupLightbox(event);
}

async function onLike(): Promise<void> {
	if (likeLoading) return;
	likeLoading = true;
	try {
		getResponse(
			await call(getAppState().tcb, "COMMENT_LIKE", {
				id: comment.id,
				type: "up",
			}),
		);
		if (liked) {
			ups--;
		} else {
			ups++;
			if (disliked) downs--;
		}
		liked = !liked;
		disliked = false;
	} catch (e) {
		alert(getErrorMessage(e));
		if (!(e instanceof TwikooResponseError)) onLoadEvent();
	} finally {
		likeLoading = false;
	}
}

async function onDislike(): Promise<void> {
	if (likeLoading) return;
	likeLoading = true;
	try {
		getResponse(
			await call(getAppState().tcb, "COMMENT_LIKE", {
				id: comment.id,
				type: "down",
			}),
		);
		if (disliked) {
			downs--;
		} else {
			downs++;
			if (liked) ups--;
		}
		disliked = !disliked;
		liked = false;
	} catch (e) {
		alert(getErrorMessage(e));
		if (!(e instanceof TwikooResponseError)) onLoadEvent();
	} finally {
		likeLoading = false;
	}
}

/** 点击本评论的回复按钮 */
function handleOwnReplyClick(): void {
	pid = "";
	onReplyEvent(comment.id);
}

/** 子评论请求回复某条评论（或取消） */
function handleChildReply(targetId: string): void {
	pid = targetId;
	onReplyEvent(targetId ? comment.id : "");
}

/** 本评论/子评论提交成功后：清空回复态、展开并从下往上通知刷新 */
function handleSelfLoad(): void {
	pid = "";
	onReplyEvent("");
	isExpanded = true;
	onLoadEvent();
	void tick().then(() => {
		if (!mounted) return;
		const last = repliesRef?.lastElementChild;
		if (comment.replies.length > 0 && last) {
			last.scrollIntoView({ behavior: "smooth", block: "center" });
		}
	});
}

function handleCancel(): void {
	pid = "";
	onReplyEvent("");
}

async function deleteOwn(
	secret?: string,
	confirmAnonymous = false,
): Promise<{ done: boolean; hint?: string }> {
	const data: Record<string, unknown> = { id: comment.id };
	if (secret) data.secret = secret;
	if (confirmAnonymous) data.confirmAnonymous = true;
	const result = getResponse(
		await call(getAppState().tcb, "COMMENT_DELETE_FOR_USER", data),
	) as { hint?: string; deleted?: number };
	if (result.hint) return { done: false, hint: result.hint };
	return { done: result.deleted === 1 || result.deleted === undefined };
}

async function onDelete(admin: boolean): Promise<void> {
	if (adminLoading) return;
	if (
		!confirm(
			translate(
				admin ? "ADMIN_COMMENT_DELETE_CONFIRM" : "COMMENT_DELETE_CONFIRM",
				$commentLanguage,
			),
		)
	)
		return;
	adminLoading = true;
	try {
		if (admin) {
			getResponse(
				await call(getAppState().tcb, "COMMENT_DELETE_FOR_ADMIN", {
					id: comment.id,
				}),
			);
			onLoadEvent();
			return;
		}
		let outcome = await deleteOwn();
		if (outcome.hint === "anonymous_owned") {
			if (!confirm(at("twDeleteAnonymousConfirm", $language))) return;
			outcome = await deleteOwn(undefined, true);
		}
		if (outcome.hint === "need_secret") {
			const secret = prompt(at("twDeleteSecretPrompt", $language));
			if (!secret) return;
			outcome = await deleteOwn(secret);
			if (outcome.hint === "need_secret") {
				alert(at("twDeleteFailed", $language));
				return;
			}
		}
		if (outcome.hint === "not_owner") {
			alert(at("twDeleteNotOwner", $language));
			return;
		}
		if (outcome.done) onLoadEvent();
	} catch (e) {
		alert(getErrorMessage(e));
		if (!(e instanceof TwikooResponseError)) onLoadEvent();
	} finally {
		adminLoading = false;
	}
}

/** 非本人评论右键：尝试用删除口令删除（文档中的「小门」路径） */
function onCommentContextMenu(event: MouseEvent): void {
	if (isPreset || isAdmin || comment.isOwner) return;
	event.preventDefault();
	if (!confirm(at("twDeleteSecretHint", $language))) return;
	const secret = prompt(at("twDeleteSecretPrompt", $language));
	if (!secret) return;
	void (async () => {
		adminLoading = true;
		try {
			const outcome = await deleteOwn(secret);
			if (outcome.done) {
				onLoadEvent();
			} else if (outcome.hint === "not_owner") {
				alert(at("twDeleteNotOwner", $language));
			} else {
				alert(at("twDeleteFailed", $language));
			}
		} catch (e) {
			alert(getErrorMessage(e));
		} finally {
			adminLoading = false;
		}
	})();
}

async function setComment(set: {
	isSpam?: boolean;
	top?: boolean;
}): Promise<void> {
	if (adminLoading) return;
	adminLoading = true;
	try {
		const res = await call(getAppState().tcb, "COMMENT_SET_FOR_ADMIN", {
			id: comment.id,
			set,
		});
		getResponse(res);
		if (set.isSpam !== undefined) localSpam = set.isSpam;
		if (set.top !== undefined) localTop = set.top;
	} catch (e) {
		alert(getErrorMessage(e));
		if (!(e instanceof TwikooResponseError)) onLoadEvent();
	} finally {
		adminLoading = false;
	}
}

onMount(() => {
	mounted = true;
	void tick().then(() => {
		if (!mounted) return;
		measureReplies();
		renderContentNow();
		renderedContentKey = contentKey;
		scrollToComment();
	});
});
</script>

<div
	bind:this={commentRoot}
	id={comment.id}
	class="tk-comment"
	class:tk-master={comment.master === true}
	oncontextmenu={onCommentContextMenu}
>
	<TkAvatar
		{config}
		nick={displayNick}
		avatar={comment.avatar ?? ""}
		mailMd5={comment.mailMd5 ?? ""}
		link={convertedLink}
	/>
	<div class="tk-main">
		<div class="tk-row tk-comment-head">
			<div class="tk-meta">
				{#if convertedLink}
					<a
						class="tk-nick tk-nick-link no-styling"
						href={convertedLink}
						target="_blank"
						rel="noopener noreferrer nofollow ugc"
					>
						<strong>{displayNick}</strong>
					</a>
				{:else}
					<strong class="tk-nick">{displayNick}</strong>
				{/if}
				{#if comment.verified === true}
					<span class="tk-tag tk-tag--verified" title={at("twVerified", $language)}>
						{at("twVerified", $language)}
					</span>
				{/if}
				{#if comment.master === true}
					<span class="tk-tag tk-tag--master">
						{config.MASTER_TAG ||
							translate("COMMENT_MASTER_TAG", $commentLanguage)}
					</span>
				{/if}
				{#if localTop}
					<span class="tk-tag tk-tag--top">
						{translate("COMMENT_TOP_TAG", $commentLanguage)}
					</span>
				{/if}
				{#each comment.badges ?? [] as badge}
					<span class="tk-tag tk-tag--preset">{badgeLabel(badge)}</span>
				{/each}
				{#if localSpam}
					<span class="tk-tag tk-tag--spam">
						{translate("COMMENT_REVIEWING_TAG", $commentLanguage)}
					</span>
				{/if}
				<small class="tk-time">
					<time
						datetime={isoTime(comment.created)}
						title={isPreset
							? isoTime(comment.created)
							: localeTime(comment.created, $commentLanguage)}
					>
						{isPreset
							? (comment.dateText ?? isoDate(comment.created))
							: timeago(comment.created, $commentLanguage)}
					</time>
				</small>
				{#if isAdmin && !isPreset}
					<small class="tk-admin-actions">
						{#if localSpam}
							<button type="button" onclick={() => void setComment({ isSpam: false })}>
								{translate("ADMIN_COMMENT_SHOW", $commentLanguage)}
							</button>
						{:else}
							<button type="button" onclick={() => void setComment({ isSpam: true })}>
								{translate("ADMIN_COMMENT_HIDE", $commentLanguage)}
							</button>
						{/if}
						{#if !comment.rid}
							{#if localTop}
								<button type="button" onclick={() => void setComment({ top: false })}>
									{translate("ADMIN_COMMENT_UNTOP", $commentLanguage)}
								</button>
							{:else}
								<button type="button" onclick={() => void setComment({ top: true })}>
									{translate("ADMIN_COMMENT_TOP", $commentLanguage)}
								</button>
							{/if}
						{/if}
						<button type="button" onclick={() => void onDelete(true)}>
							{translate("ADMIN_COMMENT_DELETE", $commentLanguage)}
						</button>
					</small>
				{/if}
			</div>
			{#if !isPreset}
				<TkAction
					{liked}
					{disliked}
					likeCount={ups}
					dislikeCount={downs}
					repliesCount={comment.replies.length}
					showDislike={config.SHOW_DISLIKE !== "false"}
					showDelete={comment.isOwner === true}
					onlike={() => void onLike()}
					ondislike={() => void onDislike()}
					onreply={handleOwnReplyClick}
					ondelete={() => void onDelete(false)}
				/>
			{/if}
		</div>
		<div
			bind:this={contentWrap}
			class="tk-content"
			class:tk-content-expand={isContentExpanded}
		>
			{#if comment.pid}
				<span class="tk-reply-to">
					{translate("COMMENT_REPLIED", $commentLanguage)}
					<a
						class="tk-ruser no-styling"
						href={`#${comment.pid}`}
						data-no-swup="true"
						onclick={(event) => {
							event.preventDefault();
							scrollToPid(comment.pid ?? "");
						}}>{`@${comment.ruser ?? ""}`}</a
					>:
				</span>
			{/if}
			<span
				bind:this={contentRef}
				class="tk-content-inner"
				role="presentation"
				onclick={onContentClick}
			>
				{@html sanitizedComment}
			</span>
		</div>
		{#if showContentExpand}
			<div class="tk-expand-wrap">
				<button
					type="button"
					class="tk-expand"
					onclick={() => (isContentExpanded = true)}
				>
					{translate("COMMENT_EXPAND", $commentLanguage)}
				</button>
			</div>
		{/if}
		{#if showContentCollapse}
			<div class="tk-collapse-wrap">
				<button
					type="button"
					class="tk-expand tk-expand--collapse"
					onclick={() => (isContentExpanded = false)}
				>
					{translate("COMMENT_COLLAPSE", $commentLanguage)}
				</button>
			</div>
		{/if}
		{#if comment.ipRegion || comment.os || comment.browser}
			<div class="tk-extras">
				{#if comment.ipRegion}
					<span class="tk-extra">
						<span class="tk-extra-icon"><TkIcon name="location-arrow" /></span>
						{comment.ipRegion}
					</span>
				{/if}
				{#if comment.os}
					<span class="tk-extra">
						<span class="tk-extra-icon"><TkIcon name={iconOs} /></span>
						{comment.os}
					</span>
				{/if}
				{#if comment.browser}
					<span class="tk-extra">
						<span class="tk-extra-icon"><TkIcon name={iconBrowser} /></span>
						{comment.browser}
					</span>
				{/if}
			</div>
		{/if}
		{#if replying && !pid && !isPreset}
			<TkSubmit
				replyId={replyId ? replyId : comment.id}
				pid={comment.id}
				{config}
				onload={handleSelfLoad}
				oncancel={handleCancel}
				onerror={(error) => onErrorEvent(error)}
			/>
		{/if}
		<div
			bind:this={repliesRef}
			class="tk-replies"
			class:tk-replies-expand={isExpanded || !hasExpand || replying}
		>
			{#each comment.replies as reply (reply.id)}
				<TkComment
					comment={reply}
					{config}
					replyId={comment.id}
					replying={replying && pid === reply.id}
					onReplyEvent={handleChildReply}
					onLoadEvent={handleSelfLoad}
					onErrorEvent={(error) => onErrorEvent(error)}
				/>
			{/each}
		</div>
		{#if showExpand && !replying}
			<div class="tk-expand-wrap">
				<button
					type="button"
					class="tk-expand"
					onclick={() => (isExpanded = true)}
				>
					{translate("COMMENT_EXPAND", $commentLanguage)}
				</button>
			</div>
		{/if}
		{#if showCollapse && !replying}
			<div class="tk-collapse-wrap">
				<button
					type="button"
					class="tk-expand tk-expand--collapse"
					onclick={() => (isExpanded = false)}
				>
					{translate("COMMENT_COLLAPSE", $commentLanguage)}
				</button>
			</div>
		{/if}
	</div>
</div>

<style>
	.tk-comment {
		display: flex;
		align-items: flex-start;
		gap: 0.7rem;
		min-width: 0;
	}
	.tk-main {
		flex: 1 1 auto;
		min-width: 0;
	}
	.tk-comment-head {
		align-items: center;
		flex-wrap: wrap;
		gap: 0.35rem 0.5rem;
	}
	.tk-meta {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 0.3rem 0.4rem;
		min-width: 0;
		font-size: 0.8rem;
	}
	.tk-nick {
		font-weight: 700;
		font-size: 0.84rem;
		color: inherit;
	}
	.tk-nick-link {
		text-decoration: none;
		transition: color 0.15s ease;
	}
	.tk-nick-link:hover {
		color: var(--primary);
	}
	.tk-tag {
		display: inline-flex;
		align-items: center;
		padding: 0.05rem 0.4rem;
		border-radius: 999px;
		font-size: 0.64rem;
		font-weight: 600;
		line-height: 1.4;
		white-space: nowrap;
	}
	.tk-tag--master {
		color: var(--primary);
		background: color-mix(in oklab, var(--primary) 14%, transparent);
		border: 1px solid color-mix(in oklab, var(--primary) 35%, transparent);
	}
	.tk-tag--top {
		color: #e5484d;
		background: color-mix(in oklab, #e5484d 12%, transparent);
		border: 1px solid color-mix(in oklab, #e5484d 32%, transparent);
	}
	.tk-tag--preset {
		color: var(--primary);
		background: color-mix(in oklab, var(--primary) 10%, transparent);
		border: 1px solid color-mix(in oklab, var(--primary) 28%, transparent);
	}
	.tk-tag--spam {
		color: #b7791f;
		background: color-mix(in oklab, #d69e2e 16%, transparent);
		border: 1px solid color-mix(in oklab, #d69e2e 38%, transparent);
	}
	.tk-time {
		font-size: 0.68rem;
		opacity: 0.5;
		white-space: nowrap;
	}
	.tk-admin-actions {
		display: inline-flex;
		flex-wrap: wrap;
		gap: 0.25rem;
		font-size: 0.66rem;
	}
	.tk-admin-actions button {
		padding: 0.08rem 0.35rem;
		border: 0;
		border-radius: 0.35rem;
		background: transparent;
		color: var(--btn-content);
		opacity: 0.8;
		transition: background 0.15s ease, opacity 0.15s ease;
	}
	.tk-admin-actions button:hover {
		opacity: 1;
		background: var(--btn-regular-bg);
	}
	.tk-content {
		position: relative;
		margin-top: 0.35rem;
		max-height: 500px;
		overflow: hidden;
		font-size: 0.88rem;
		line-height: 1.68;
		overflow-wrap: anywhere;
	}
	.tk-content.tk-content-expand {
		max-height: none;
		overflow: visible;
	}
	.tk-content-inner {
		display: inline;
	}
	.tk-replies .tk-content {
		font-size: 0.84rem;
	}
	.tk-reply-to {
		font-size: 0.78rem;
		opacity: 0.65;
		margin-right: 0.2rem;
	}
	.tk-ruser {
		color: var(--primary);
		text-decoration: none;
		font-weight: 500;
	}
	.tk-ruser:hover {
		text-decoration: underline;
	}
	.tk-extras {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.3rem 0.75rem;
		margin-top: 0.35rem;
		font-size: 0.68rem;
		opacity: 0.5;
	}
	.tk-extra {
		display: inline-flex;
		align-items: center;
		gap: 0.22rem;
	}
	.tk-extra-icon {
		display: inline-flex;
		align-items: center;
		font-size: 0.72rem;
	}
	.tk-replies {
		position: relative;
		margin-top: 0.45rem;
		padding-left: 0.85rem;
		border-left: 2px solid var(--line-divider);
		max-height: 200px;
		overflow: hidden;
	}
	.tk-replies.tk-replies-expand {
		max-height: none;
		overflow: visible;
	}
	.tk-replies > .tk-comment {
		padding: 0.55rem 0;
	}
	.tk-replies > .tk-comment + .tk-comment {
		border-top: 1px dashed var(--line-divider);
	}
	.tk-replies .tk-replies {
		margin-top: 0.35rem;
		padding-left: 0.65rem;
	}
	/* 回复框与嵌套楼层里的头像缩小（TkSubmit / TkAvatar 为子组件） */
	.tk-main > :global(.tk-submit) {
		margin-top: 0.65rem;
		padding: 0.65rem;
		border-radius: 0.75rem;
		background: color-mix(in oklab, var(--btn-regular-bg) 55%, transparent);
	}
	.tk-replies :global(.tk-avatar),
	.tk-main > :global(.tk-submit) :global(.tk-avatar) {
		width: 1.85rem;
		height: 1.85rem;
	}
	.tk-replies :global(.tk-avatar-fallback),
	.tk-main > :global(.tk-submit) :global(.tk-avatar-fallback) {
		font-size: 1.4rem;
	}
	@media (max-width: 640px) {
		.tk-comment-head {
			align-items: flex-start;
		}
	}
</style>
