<script lang="ts">
import TkIcon from "./TkIcon.svelte";
import type { ServerConfig } from "./types";
import { convertLink, resolveAvatarUrl } from "./utils";

/** 服务端配置（GRAVATAR_CDN / DEFAULT_GRAVATAR） */
export let config: ServerConfig = {};
/** 昵称（默认头像 initials 占位） */
export let nick = "";
/** 服务端下发的头像地址 */
export let avatar = "";
/** 本地填写的邮箱 */
export let mail = "";
/** 服务端下发的邮箱 hash */
export let mailMd5 = "";
/** 个人站点 */
export let link = "";

$: avatarInner = resolveAvatarUrl({ avatar, mailMd5, mail, nick }, config);
$: clickable = !!link;

function onClick(): void {
	if (!link) return;
	window.open(convertLink(link), "_blank")?.focus();
}
</script>

<button
	type="button"
	class="tk-avatar"
	class:tk-clickable={clickable}
	disabled={!clickable}
	aria-label={nick || "avatar"}
	onclick={onClick}
>
	{#if avatarInner}
		<img class="tk-avatar-img" src={avatarInner} alt="" loading="lazy" />
	{:else}
		<span class="tk-avatar-fallback"><TkIcon name="user-circle" /></span>
	{/if}
</button>

<style>
	.tk-avatar {
		flex: 0 0 auto;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 2.4rem;
		height: 2.4rem;
		padding: 0;
		border: 0;
		border-radius: 50%;
		overflow: hidden;
		background: var(--btn-regular-bg);
		color: var(--btn-content);
		transition: transform 0.15s ease, background 0.15s ease;
	}
	.tk-avatar:disabled {
		opacity: 1;
		cursor: default;
	}
	.tk-avatar.tk-clickable:hover {
		background: var(--btn-regular-bg-hover);
		transform: translateY(-1px);
	}
	.tk-avatar-img {
		display: block;
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
	.tk-avatar-fallback {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 100%;
		height: 100%;
		font-size: 1.8rem;
		opacity: 0.55;
	}
	.tk-avatar-fallback :global(.tk-icon),
	.tk-avatar-fallback :global(.tk-icon) :global(svg) {
		display: block;
		width: 100%;
		height: 100%;
	}
</style>
