<script lang="ts">
// @ts-expect-error virtual module
import "virtual:iconify-bundle";
import Icon from "@iconify/svelte";
import { at } from "@/i18n/account";
import { language } from "@/i18n/client";
import {
	authReady,
	hasBackend,
	logout,
	restoreSession,
	startSSOLogin,
	user,
} from "@/utils/auth";
import { initPrefs, prefs } from "@/utils/prefs";
import { onMount } from "svelte";

type Panel = "closed" | "login" | "menu";

let panel: Panel = "closed";
let root: HTMLDivElement | null = null;
/** Avatar URL that failed to load (falls back to initials; resets when URL changes). */
let failedAvatar = "";

function href(path: string): string {
	const base = import.meta.env.BASE_URL || "/";
	return `${base.replace(/\/$/, "")}${path}`;
}

/**
 * Defer `/api/auth/me` until the page has loaded so session restoration never
 * competes with (or blocks) first paint / critical page resources.
 */
function scheduleSessionRestore(): void {
	const run = (): void => {
		void restoreSession();
	};
	if (typeof window === "undefined") return;
	if (document.readyState === "complete") {
		window.setTimeout(run, 0);
	} else {
		window.addEventListener("load", () => window.setTimeout(run, 0), {
			once: true,
		});
	}
}

onMount(() => {
	initPrefs();
	scheduleSessionRestore();

	const onDocClick = (event: MouseEvent): void => {
		if (root && !root.contains(event.target as Node)) panel = "closed";
	};
	const onKey = (event: KeyboardEvent): void => {
		if (event.key === "Escape") panel = "closed";
	};
	const onNavigate = (): void => {
		panel = "closed";
	};
	document.addEventListener("click", onDocClick);
	document.addEventListener("keydown", onKey);
	document.addEventListener("astro:before-swap", onNavigate);
	document.addEventListener("astro:page-load", onNavigate);
	return () => {
		document.removeEventListener("click", onDocClick);
		document.removeEventListener("keydown", onKey);
		document.removeEventListener("astro:before-swap", onNavigate);
		document.removeEventListener("astro:page-load", onNavigate);
	};
});

function toggle(): void {
	if (panel !== "closed") {
		panel = "closed";
		return;
	}
	if (!$user) {
		panel = "login";
	} else {
		panel = "menu";
	}
}

function signIn(): void {
	if (!hasBackend()) return;
	panel = "closed";
	startSSOLogin();
}

function signOut(): void {
	panel = "closed";
	void logout();
}

function initials(name: string): string {
	return name.trim().slice(0, 1).toUpperCase() || "?";
}
</script>

{#if $prefs.showAccountEntry}
	<div class="account-root" bind:this={root}>
		<button
			type="button"
			class="account-trigger btn-plain scale-animation rounded-lg h-11 active:scale-90"
			aria-label={$user ? $user.nickname : at("login", $language)}
			aria-expanded={panel !== "closed"}
			onclick={toggle}
		>
			{#if $user}
				{#if $user.avatar && failedAvatar !== $user.avatar}
					<img
						class="account-avatar"
						src={$user.avatar}
						alt=""
						loading="lazy"
						referrerpolicy="no-referrer"
						onerror={() => {
							if ($user?.avatar) failedAvatar = $user.avatar;
						}}
					/>
				{:else}
					<span class="account-avatar account-avatar-fallback">{initials($user.nickname)}</span>
				{/if}
			{:else}
				<span class="account-login-label">{at("login", $language)}</span>
			{/if}
		</button>

		{#if panel === "login"}
			<div class="account-panel float-panel" role="dialog" aria-label={at("loginTitle", $language)}>
				<div class="account-panel-head">
					<Icon icon="material-symbols:login-rounded" class="text-[1.1rem] text-[var(--primary)]" />
					<span>{at("loginTitle", $language)}</span>
				</div>
				<p class="account-panel-desc text-50">{at("loginDesc", $language)}</p>
				{#if hasBackend()}
					<button
						class="btn-regular w-full py-2 text-sm font-bold"
						type="button"
						disabled={!$authReady}
						onclick={signIn}
					>
						{at("loginWithSSO", $language)}
					</button>
				{:else}
					<p class="account-error" role="alert">{at("backendOffline", $language)}</p>
				{/if}
			</div>
		{:else if panel === "menu" && $user}
			<div class="account-panel float-panel" role="dialog" aria-label={$user.nickname}>
				<div class="account-profile">
					{#if $user.avatar && failedAvatar !== $user.avatar}
						<img
							class="account-avatar account-avatar-lg"
							src={$user.avatar}
							alt=""
							loading="lazy"
							referrerpolicy="no-referrer"
							onerror={() => {
								if ($user?.avatar) failedAvatar = $user.avatar;
							}}
						/>
					{:else}
						<span class="account-avatar account-avatar-lg account-avatar-fallback">{initials($user.nickname)}</span>
					{/if}
					<div class="account-profile-text">
						<div class="account-nickname text-90">{$user.nickname}</div>
						{#if $user.role === "admin"}
							<div class="account-meta text-50">
								<span class="account-badge">admin</span>
							</div>
						{/if}
					</div>
				</div>
				<div class="account-menu">
					<!-- 不能在点击时同步/微任务关闭面板：Svelte 回调后浏览器会立即跑微任务，
					     anchor 在事件冒泡到 documentElement 前就被卸载，swup 的 delegate-it
					     检查 currentTarget.contains(anchor) 失败会回退成整页跳转。改为监听 swup 导航事件关闭。 -->
					<a class="account-menu-item" href={href("/account/")}>
						<Icon icon="material-symbols:person-outline-rounded" class="text-[1.1rem] text-[var(--primary)]" />
						<span>{at("profileTitle", $language)}</span>
					</a>
					{#if $user.role === "admin"}
						<a class="account-menu-item" href={href("/admin/")}>
							<Icon icon="material-symbols:admin-panel-settings-outline-rounded" class="text-[1.1rem] text-[var(--primary)]" />
							<span>{at("adminPanel", $language)}</span>
						</a>
					{/if}
					<button class="account-menu-item" type="button" onclick={signOut}>
						<Icon icon="material-symbols:logout-rounded" class="text-[1.1rem] text-[var(--primary)]" />
						<span>{at("logout", $language)}</span>
					</button>
				</div>
			</div>
		{/if}
	</div>
{/if}

<style>
	.account-root {
		position: relative;
		display: flex;
		align-items: center;
	}
	.account-trigger {
		padding: 0 0.6rem;
		gap: 0.35rem;
	}
	.account-login-label {
		font-size: 0.8rem;
		font-weight: 700;
		white-space: nowrap;
		color: var(--btn-content);
	}
	.account-avatar {
		width: 1.6rem;
		height: 1.6rem;
		border-radius: 9999px;
		object-fit: cover;
		flex: 0 0 auto;
	}
	.account-avatar-fallback {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		background: var(--primary);
		color: #fff;
		font-size: 0.8rem;
		font-weight: 700;
	}
	.account-avatar-lg {
		width: 2.75rem;
		height: 2.75rem;
		font-size: 1.1rem;
	}
	.account-panel {
		position: absolute;
		top: calc(100% + 0.35rem);
		right: 0;
		width: 17rem;
		z-index: 60;
		padding: 1rem;
		white-space: normal;
	}
	.account-panel-head {
		display: flex;
		align-items: center;
		gap: 0.45rem;
		font-size: 1rem;
		font-weight: 700;
		color: var(--primary);
	}
	.account-panel-desc {
		margin: 0.4rem 0 0.9rem;
		font-size: 0.78rem;
		line-height: 1.5;
	}
	.account-panel form {
		display: flex;
		flex-direction: column;
		gap: 0.55rem;
	}
	.account-error {
		margin: 0.7rem 0 0;
		font-size: 0.78rem;
		color: var(--primary);
	}
	.account-profile {
		display: flex;
		align-items: center;
		gap: 0.7rem;
		padding-bottom: 0.85rem;
		border-bottom: 1px solid var(--line-divider);
	}
	.account-profile-text {
		min-width: 0;
	}
	.account-nickname {
		font-size: 0.95rem;
		font-weight: 700;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.account-meta {
		margin-top: 0.15rem;
		font-size: 0.75rem;
	}
	.account-badge {
		margin-left: 0.35rem;
		padding: 0.05rem 0.35rem;
		border-radius: 0.3rem;
		background: var(--primary);
		color: #fff;
		font-size: 0.65rem;
	}
	.account-menu {
		display: flex;
		flex-direction: column;
		margin-top: 0.4rem;
	}
	.account-menu-item {
		display: flex;
		align-items: center;
		gap: 0.55rem;
		width: 100%;
		padding: 0.55rem 0.4rem;
		border-radius: 0.5rem;
		font-size: 0.85rem;
		font-weight: 600;
		color: var(--btn-content);
		text-align: left;
		transition: background 0.2s ease;
	}
	.account-menu-item:hover {
		background: var(--btn-plain-bg-hover);
	}
</style>
