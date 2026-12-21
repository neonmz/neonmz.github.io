<script lang="ts">
import TkIcon from "./TkIcon.svelte";

/** 当前访问者是否已点赞 */
export let liked = false;
/** 当前访问者是否已点踩 */
export let disliked = false;
export let likeCount = 0;
export let dislikeCount = 0;
export let repliesCount = 0;
/** 是否显示点踩按钮（SHOW_DISLIKE 配置） */
export let showDislike = true;
/** 是否显示删除按钮（仅评论作者） */
export let showDelete = false;

export let onlike: () => void = () => {};
export let ondislike: () => void = () => {};
export let onreply: () => void = () => {};
export let ondelete: () => void = () => {};
</script>

<div class="tk-action">
	{#if showDelete}
		<button type="button" class="tk-action-link tk-action-delete" onclick={() => ondelete()}>
			<span class="tk-action-icon"><TkIcon name="trash-regular" /></span>
			<span class="tk-action-icon tk-action-icon-solid"><TkIcon name="trash" /></span>
		</button>
	{/if}
	<button
		type="button"
		class="tk-action-link"
		class:tk-liked={liked}
		aria-pressed={liked}
		onclick={() => onlike()}
	>
		<span class="tk-action-icon"><TkIcon name="thumbs-up-regular" /></span>
		<span class="tk-action-icon tk-action-icon-solid"><TkIcon name="thumbs-up" /></span>
		{#if likeCount > 0}<span class="tk-action-count">{likeCount}</span>{/if}
	</button>
	{#if showDislike}
		<button
			type="button"
			class="tk-action-link"
			class:tk-disliked={disliked}
			aria-pressed={disliked}
			onclick={() => ondislike()}
		>
			<span class="tk-action-icon"><TkIcon name="thumbs-down-regular" /></span>
			<span class="tk-action-icon tk-action-icon-solid"><TkIcon name="thumbs-down" /></span>
			{#if dislikeCount > 0}<span class="tk-action-count">{dislikeCount}</span>{/if}
		</button>
	{/if}
	<button type="button" class="tk-action-link" onclick={() => onreply()}>
		<span class="tk-action-icon"><TkIcon name="comment-regular" /></span>
		<span class="tk-action-icon tk-action-icon-solid"><TkIcon name="comment" /></span>
		{#if repliesCount > 0}<span class="tk-action-count">{repliesCount}</span>{/if}
	</button>
</div>

<style>
	.tk-action {
		display: inline-flex;
		align-items: center;
		gap: 0.1rem;
		margin-left: auto;
		flex: 0 0 auto;
	}
	.tk-action-link {
		display: inline-flex;
		align-items: center;
		gap: 0.18rem;
		padding: 0.22rem 0.35rem;
		border: 0;
		border-radius: 0.4rem;
		background: transparent;
		color: inherit;
		opacity: 0.5;
		font-size: 0.72rem;
		line-height: 1;
		transition: background 0.15s ease, opacity 0.15s ease, color 0.15s ease;
	}
	.tk-action-link:hover {
		opacity: 1;
		background: var(--btn-regular-bg);
	}
	.tk-action-icon {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		font-size: 0.9rem;
	}
	.tk-action-icon-solid {
		display: none;
	}
	.tk-action-link:hover .tk-action-icon,
	.tk-action-link.tk-liked .tk-action-icon,
	.tk-action-link.tk-disliked .tk-action-icon {
		display: none;
	}
	.tk-action-link:hover .tk-action-icon-solid,
	.tk-action-link.tk-liked .tk-action-icon-solid,
	.tk-action-link.tk-disliked .tk-action-icon-solid {
		display: inline-flex;
	}
	.tk-action-link.tk-liked,
	.tk-action-link.tk-disliked {
		opacity: 1;
	}
	.tk-action-link.tk-liked {
		color: var(--primary);
	}
	.tk-action-link.tk-disliked {
		color: #e5484d;
	}
	.tk-action-count {
		font-size: 0.7rem;
		font-variant-numeric: tabular-nums;
	}
	@media (max-width: 640px) {
		.tk-action {
			margin-left: 0;
		}
	}
</style>
