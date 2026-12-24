<script lang="ts">
import { onDestroy, onMount, tick } from "svelte";
import TkComment from "./TkComment.svelte";
import TkError from "./TkError.svelte";
import TkIcon from "./TkIcon.svelte";
import TkSubmit from "./TkSubmit.svelte";
import { commentLanguage, loadLanguage, translate } from "./i18n";
import type { CommentDto, ServerConfig } from "./types";
import { getUrl, logger } from "./utils";
import {
	call,
	getAppState,
	getErrorMessage,
	getResponse,
	TwikooError,
} from "./utils/api";
import { waitForVisible, type VisibleWait } from "./utils/wait";
import { resolveCommentLanguage } from "@/i18n/client";
import { canonicalLang } from "@/i18n/lang-core";
import { twikooConfig } from "@/config";

/** 构建期预定义评论（SSR 首屏即可见） */
export let presetComments: CommentDto[] = [];
/** 首屏评论区语言（SSR 与早期水合使用，避免语言过滤闪烁） */
export let initialLang = "";

let commentsRootEl: HTMLDivElement | null = null;
let searchInputEl: HTMLInputElement | null = null;

let loading = true;
let loadingMore = false;
let error: TwikooError | null = null;
let config: ServerConfig = {};
let comments: CommentDto[] = [];
let showExpand = true;
let count = 0;
let replyId = "";
let loadedPages = 1;
let currentSort = "newest";
let searchInput = "";
let searchKeyword = "";
let showSearch = false;
let requestVersion = 0;
let mounted = false;
let languageLive = false;
let visibleWait: VisibleWait | null = null;

/** 预定义评论是否适用于当前评论区语言（Twikoo 语言码精确匹配） */
function matchesPresetLanguage(comment: CommentDto, lang: string): boolean {
	if (!comment.lang) return true;
	const wanted = canonicalLang(lang);
	const own = canonicalLang(comment.lang);
	if (!wanted || !own) return true;
	return own === wanted;
}

/** 去掉 HTML 标签，供预定义评论关键词过滤 */
function stripHtmlText(html: string): string {
	return html
		.replace(/<[^>]*>/g, " ")
		.replace(/\s+/g, " ")
		.trim();
}

/** 按评论区语言递归过滤预定义评论树 */
function filterPresetByLanguage(
	list: CommentDto[],
	lang: string,
): CommentDto[] {
	const out: CommentDto[] = [];
	for (const comment of list) {
		if (!matchesPresetLanguage(comment, lang)) continue;
		out.push({
			...comment,
			replies: filterPresetByLanguage(comment.replies ?? [], lang),
		});
	}
	return out;
}

/** 按关键词递归过滤预定义评论树（命中父级时保留其子回复） */
function filterPresetByKeyword(
	list: CommentDto[],
	keyword: string,
): CommentDto[] {
	const kw = keyword.trim().toLowerCase();
	if (!kw) return list;
	const out: CommentDto[] = [];
	for (const comment of list) {
		const hit = `${comment.nick ?? ""} ${stripHtmlText(comment.comment ?? "")}`
			.toLowerCase()
			.includes(kw);
		if (hit) {
			out.push(comment);
			continue;
		}
		const replies = filterPresetByKeyword(comment.replies ?? [], kw);
		if (replies.length > 0) out.push({ ...comment, replies });
	}
	return out;
}

/** 统计预定义评论节点数（含回复） */
function countPresetComments(list: CommentDto[]): number {
	let total = 0;
	for (const comment of list) {
		total += 1 + countPresetComments(comment.replies ?? []);
	}
	return total;
}

$: activeLang = languageLive
	? $commentLanguage
	: initialLang || $commentLanguage;
$: presetVisible = filterPresetByKeyword(
	filterPresetByLanguage(presetComments, activeLang),
	searchKeyword,
);
$: presetBefore = presetVisible.filter((item) => item.sortMode !== "after");
$: presetAfter = presetVisible.filter((item) => item.sortMode === "after");
$: presetCount = countPresetComments(presetVisible);
$: totalCount = count + presetCount;

async function initConfig(): Promise<void> {
	try {
		const res = await call(getAppState().tcb, "GET_CONFIG");
		const result = getResponse(res) as { config?: ServerConfig };
		if (result.config) {
			config = result.config;
		}
	} catch (e) {
		logger.warn("加载公开配置失败", e);
	}
}

async function initViewCount(): Promise<void> {
	try {
		const url = getUrl(getAppState().options.path);
		const res = await call(getAppState().tcb, "COUNTER_GET", {
			scope: "url",
			url,
			title: document.title,
		});
		const result = getResponse(res) as { time?: unknown };
		const time = Number(result?.time);
		if (!Number.isFinite(time)) return;
		document.dispatchEvent(
			new CustomEvent("moecounter:view", { detail: { time, url } }),
		);
	} catch (e) {
		logger.warn("加载页面阅读量失败", e);
	}
}

function onCommentLoaded(): void {
	const hook = getAppState().options.onCommentLoaded;
	if (typeof hook === "function") hook();
}

async function getComments(event: Record<string, unknown>): Promise<boolean> {
	const version = requestVersion;
	try {
		const res = await call(getAppState().tcb, "COMMENT_GET", event);
		if (version !== requestVersion) return false;
		const result = getResponse(res) as {
			message?: string;
			data?: CommentDto[];
			more?: boolean;
			count?: number;
		};
		if (result?.message) {
			error = new TwikooError("CLIENT_ERROR", result.message, {
				rawMessage: result.message,
				serverReason: true,
			});
			return false;
		}
		if (result?.data) {
			const append =
				event.before || (typeof event.page === "number" && event.page > 1);
			comments = append ? comments.concat(result.data) : result.data;
			showExpand = result.more === true;
			count = result.count ?? comments.length;
			setTimeout(onCommentLoaded, 0);
			return true;
		}
	} catch (e) {
		if (version === requestVersion) {
			error =
				e instanceof TwikooError
					? e
					: new TwikooError("UNKNOWN", getErrorMessage(e), {
							rawMessage: getErrorMessage(e),
						});
		}
	}
	return false;
}

async function initComments(): Promise<void> {
	const version = ++requestVersion;
	loading = true;
	error = null;
	const url = getUrl(getAppState().options.path);
	const event: Record<string, unknown> = {
		url,
		sort: currentSort,
		keyword: searchKeyword,
	};
	if (searchKeyword) event.page = 1;
	await getComments(event);
	if (version === requestVersion) loading = false;
}

function resetComments(): void {
	comments = [];
	loadedPages = 1;
}

async function refreshPreservingState(): Promise<void> {
	const version = ++requestVersion;
	loading = true;
	error = null;
	try {
		const url = getUrl(getAppState().options.path);
		const pages = loadedPages;
		const event: Record<string, unknown> = {
			url,
			sort: currentSort,
			keyword: searchKeyword,
		};
		if (searchKeyword) event.page = 1;
		if (!(await getComments(event))) return;
		for (let page = 2; page <= pages; page++) {
			if (!(await loadNextPage(url, page))) break;
		}
	} finally {
		if (version === requestVersion) loading = false;
	}
}

function getOldestCreated(): number | undefined {
	let min = Number.POSITIVE_INFINITY;
	for (const item of comments) {
		if (!item.top && (item.created ?? Number.POSITIVE_INFINITY) < min)
			min = item.created ?? Number.POSITIVE_INFINITY;
	}
	return min === Number.POSITIVE_INFINITY ? undefined : min;
}

async function loadNextPage(url: string, page = loadedPages): Promise<boolean> {
	if (searchKeyword) {
		return getComments({
			url,
			page,
			sort: currentSort,
			keyword: searchKeyword,
		});
	}
	const before = getOldestCreated();
	if (before === undefined) return false;
	return getComments({
		url,
		before,
		sort: currentSort,
		keyword: searchKeyword,
	});
}

async function onExpand(): Promise<void> {
	if (loadingMore) return;
	loadingMore = true;
	loadedPages++;
	try {
		const url = getUrl(getAppState().options.path);
		await loadNextPage(url, loadedPages);
	} finally {
		loadingMore = false;
	}
}

function search(): void {
	const keyword = searchInput.trim();
	searchInput = keyword;
	if (searchKeyword === keyword) return;
	searchKeyword = keyword;
	resetComments();
	void initComments();
}

function clearSearch(): void {
	if (!searchKeyword) return;
	searchKeyword = "";
	resetComments();
	void initComments();
}

function toggleSearch(): void {
	showSearch = !showSearch;
	if (showSearch) {
		void tick().then(() => searchInputEl?.focus());
	} else {
		searchInput = "";
		clearSearch();
	}
}

function refresh(): void {
	resetComments();
	void initComments();
}

function setSort(sort: string): void {
	if (currentSort === sort) return;
	currentSort = sort;
	resetComments();
	void initComments();
}

function onReply(id: string): void {
	replyId = id;
}

function onError(err: TwikooError): void {
	error = err;
}

function resolveLazyTarget(): Element | null {
	const root = commentsRootEl ?? null;
	const selector = getAppState().options.el;
	if (typeof selector !== "string" || !selector) return root;
	try {
		return document.querySelector(selector) ?? root;
	} catch (e) {
		logger.warn("评论懒加载选择器无效", e);
		return root;
	}
}

onMount(() => {
	mounted = true;
	const targetLang = twikooConfig.lang || resolveCommentLanguage();
	void loadLanguage({ lang: targetLang }).finally(() => {
		languageLive = true;
	});
	visibleWait = waitForVisible(resolveLazyTarget(), "100px 0px");
	void visibleWait.promise.then((visible) => {
		if (!visible || !mounted) return;
		void initConfig();
		void initViewCount();
		void initComments();
	});
});

onDestroy(() => {
	mounted = false;
	visibleWait?.cancel();
	visibleWait = null;
});
</script>

<div bind:this={commentsRootEl} class="tk-comments">
	<TkSubmit {config} onload={initComments} onerror={onError} />
	<div class="tk-comments-container">
		<div class="tk-comments-title">
			<span
				class="tk-comments-count"
				class:tk-hidden={(loading && presetCount === 0) || (totalCount === 0 && !searchKeyword)}
			>
				{#if searchKeyword}
					<span>{translate("COMMENTS_SEARCH_COUNT_PREFIX", $commentLanguage)}</span>
				{/if}
				<span>{totalCount}</span>
				<span>{translate("COMMENTS_COUNT_SUFFIX", $commentLanguage)}</span>
			</span>
			<span class="tk-comments-actions">
				{#if !loading && comments.length > 0 && config.SHOW_ORDER !== "false"}
					<span class="tk-comments-sort">
						<button
							type="button"
							class="tk-sort-item"
							class:active={currentSort === "newest"}
							onclick={() => setSort("newest")}
						>
							{translate("COMMENTS_SORT_NEWEST", $commentLanguage)}
						</button>
						<button
							type="button"
							class="tk-sort-item"
							class:active={currentSort === "oldest"}
							onclick={() => setSort("oldest")}
						>
							{translate("COMMENTS_SORT_OLDEST", $commentLanguage)}
						</button>
						<button
							type="button"
							class="tk-sort-item"
							class:active={currentSort === "popular"}
							onclick={() => setSort("popular")}
						>
							{translate("COMMENTS_SORT_POPULAR", $commentLanguage)}
						</button>
					</span>
				{/if}
				{#if !loading && !loadingMore}
					<button
						type="button"
						class="tk-icon-btn"
						class:active={showSearch}
						aria-expanded={showSearch}
						aria-label={translate("COMMENTS_SEARCH", $commentLanguage)}
						onclick={toggleSearch}
					>
						<TkIcon name="magnifying-glass" />
					</button>
					<button
						type="button"
						class="tk-icon-btn"
						onclick={refresh}
					>
						<TkIcon name="sync" />
					</button>
				{/if}
			</span>
		</div>
		{#if showSearch}
			<div class="tk-comments-search">
				<div class="tk-input-wrapper">
					<input
						bind:this={searchInputEl}
						class="tk-input__inner"
						type="text"
						maxlength="100"
						autocomplete="off"
						placeholder={translate("COMMENTS_SEARCH_PLACEHOLDER", $commentLanguage)}
						aria-label={translate("COMMENTS_SEARCH_PLACEHOLDER", $commentLanguage)}
						value={searchInput}
						oninput={(event) => (searchInput = event.currentTarget.value)}
						onkeydown={(event) => {
							if (event.key === "Enter") {
								event.preventDefault();
								search();
							}
						}}
					/>
					{#if searchInput}
						<button
							type="button"
							class="tk-input-clear"
							aria-label="clear"
							onclick={() => {
								searchInput = "";
								clearSearch();
								void tick().then(() => searchInputEl?.focus());
							}}
						>
							<TkIcon name="circle-xmark" />
						</button>
					{/if}
				</div>
				<button
					type="button"
					class="tk-btn tk-btn--small tk-btn--primary"
					onclick={search}
				>
					{translate("COMMENTS_SEARCH", $commentLanguage)}
				</button>
			</div>
		{/if}
		{#if error}
			<TkError error={error} />
		{/if}
		{#if !comments.length && presetCount === 0 && !loading && !error}
			<div class="tk-comments-empty">
				{#if searchKeyword}
					{translate("COMMENTS_SEARCH_NO_RESULT", $commentLanguage)}
				{:else}
					{translate("COMMENTS_NO_COMMENTS", $commentLanguage)}
				{/if}
			</div>
		{/if}
		{#each presetBefore as comment (comment.id)}
			<TkComment
				comment={comment}
				{config}
				replying={false}
				onReplyEvent={onReply}
				onLoadEvent={refreshPreservingState}
				onErrorEvent={onError}
			/>
		{/each}
		<div class="tk-comments-backend" class:tk-loading={loading}>
			{#if loading}
				<div class="tk-loading-mask" aria-hidden="true">
					<span class="tk-spinner"><TkIcon name="spinner" /></span>
				</div>
			{/if}
			{#each comments as comment (comment.id)}
				<TkComment
					comment={comment}
					{config}
					replying={replyId === comment.id}
					onReplyEvent={onReply}
					onLoadEvent={refreshPreservingState}
					onErrorEvent={onError}
				/>
			{/each}
			{#if showExpand && !loading && !error}
				<div class="tk-expand-wrap">
					<button
						type="button"
						class="tk-expand tk-expand--more"
						disabled={loadingMore}
						onclick={() => void onExpand()}
					>
						{#if loadingMore}
							<span class="tk-spinner"><TkIcon name="spinner" /></span>
						{/if}
						{translate("COMMENTS_EXPAND", $commentLanguage)}
					</button>
				</div>
			{/if}
		</div>
		{#each presetAfter as comment (comment.id)}
			<TkComment
				comment={comment}
				{config}
				replying={false}
				onReplyEvent={onReply}
				onLoadEvent={refreshPreservingState}
				onErrorEvent={onError}
			/>
		{/each}
	</div>
</div>

<style>
	.tk-comments-container {
		position: relative;
		margin-top: 0.35rem;
	}
	.tk-comments-container > :global(.tk-comment),
	.tk-comments-backend > :global(.tk-comment) {
		padding: 0.85rem 0;
		border-top: 1px solid var(--line-divider);
	}
	.tk-comments-backend {
		position: relative;
	}
	.tk-comments-backend.tk-loading {
		min-height: 4rem;
	}
	.tk-loading-mask {
		position: absolute;
		inset: 0;
		z-index: 20;
		display: flex;
		align-items: center;
		justify-content: center;
		background: color-mix(in oklab, var(--card-bg) 55%, transparent);
		border-radius: 0.75rem;
		backdrop-filter: blur(1px);
	}
	.tk-comments-title {
		display: flex;
		align-items: center;
		justify-content: space-between;
		flex-wrap: wrap;
		gap: 0.5rem;
		padding: 0.25rem 0 0.35rem;
		font-size: 0.78rem;
	}
	.tk-comments-count {
		display: inline-flex;
		align-items: baseline;
		flex-wrap: wrap;
		gap: 0.2rem;
		font-size: 0.82rem;
		font-weight: 600;
		opacity: 0.85;
	}
	.tk-comments-actions {
		display: inline-flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 0.3rem;
	}
	.tk-comments-sort {
		display: inline-flex;
		align-items: center;
		gap: 0.1rem;
		padding: 0.15rem;
		border-radius: 0.55rem;
		background: var(--btn-regular-bg);
	}
	.tk-sort-item {
		padding: 0.22rem 0.55rem;
		border: 0;
		border-radius: 0.42rem;
		background: transparent;
		color: inherit;
		opacity: 0.62;
		font-size: 0.72rem;
		font-weight: 500;
		transition: background 0.15s ease, opacity 0.15s ease, color 0.15s ease;
	}
	.tk-sort-item:hover {
		opacity: 1;
	}
	.tk-sort-item.active {
		background: var(--card-bg);
		color: var(--primary);
		font-weight: 600;
		opacity: 1;
		box-shadow: 0 1px 3px rgba(0, 0, 0, 0.08);
	}
	.tk-icon-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 1.8rem;
		height: 1.8rem;
		padding: 0;
		border: 0;
		border-radius: 0.5rem;
		background: transparent;
		color: var(--btn-content);
		font-size: 0.92rem;
		transition: background 0.15s ease, color 0.15s ease;
	}
	.tk-icon-btn:hover {
		background: var(--btn-regular-bg);
	}
	.tk-icon-btn.active {
		background: var(--btn-regular-bg);
		color: var(--primary);
	}
	.tk-comments-search {
		display: flex;
		align-items: center;
		gap: 0.4rem;
		margin: 0.35rem 0 0.45rem;
	}
	.tk-comments-empty {
		padding: 1.6rem 0.5rem;
		text-align: center;
		font-size: 0.82rem;
		opacity: 0.55;
	}
</style>
