<script lang="ts">
import { at } from "@/i18n/account";
import { language } from "@/i18n/client";
import { authReady, fetchMyKeys, logout, user, type ArticleKey } from "@/utils/auth";
import Section from "../control-panel/Section.svelte";
import KeyList from "./KeyList.svelte";

let keys: ArticleKey[] = [];
/** Avatar URL that failed to load (falls back to initials; resets when URL changes). */
let failedAvatar = "";
let loaded = false;
let loadError = false;
let started = false;

async function load(): Promise<void> {
	try {
		keys = await fetchMyKeys();
	} catch {
		loadError = true;
	} finally {
		loaded = true;
	}
}

$: if ($user && !started) {
	started = true;
	void load();
}
$: if (!$user) {
	started = false;
	loaded = false;
	loadError = false;
	keys = [];
}

function initials(name: string): string {
	return name.trim().slice(0, 1).toUpperCase() || "?";
}
</script>

<div class="account-panel-page">
	{#if !$authReady}
		<div class="card-base account-card">
			<p class="text-50">{at("loading", $language)}</p>
		</div>
	{:else if !$user}
		<div class="card-base account-card">
			<h2 class="account-card-title text-90">{at("notLoggedIn", $language)}</h2>
			<p class="text-50">{at("notLoggedInDesc", $language)}</p>
		</div>
	{:else}
		<div class="card-base account-body text-90">
			<Section title={at("profileTitle", $language)} desc={at("profileDesc", $language)}>
				<div class="account-profile">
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
					<div class="account-info">
						<div class="account-name">{$user.nickname}</div>
						<div class="account-rows">
							<div>
								<span class="text-50">{at("role", $language)}</span>
								<code>{$user.role === "admin" ? at("roleAdmin", $language) : at("roleUser", $language)}</code>
							</div>
						</div>
					</div>
					<button class="btn-regular account-logout" type="button" onclick={() => void logout()}>
						{at("logout", $language)}
					</button>
				</div>
			</Section>

			<Section title={at("myKeys", $language)}>
				{#if !loaded}
					<p class="text-50">{at("loading", $language)}</p>
				{:else if loadError}
					<p class="account-error-note">{at("keysLoadFailed", $language)}</p>
				{:else}
					<KeyList {keys} />
				{/if}
			</Section>
		</div>
	{/if}
</div>

<style>
	.account-panel-page {
		display: flex;
		flex-direction: column;
		gap: 1rem;
	}
	.account-body {
		display: flex;
		flex-direction: column;
		gap: 1.5rem;
		padding: 1.5rem;
	}
	.account-card {
		padding: 1.4rem;
	}
	.account-card-title {
		margin: 0 0 0.5rem;
		font-size: 1.1rem;
		font-weight: 700;
	}
	.account-profile {
		display: flex;
		align-items: center;
		gap: 1rem;
		flex-wrap: wrap;
	}
	.account-avatar {
		width: 3.5rem;
		height: 3.5rem;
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
		font-size: 1.4rem;
		font-weight: 700;
	}
	.account-info {
		flex: 1 1 12rem;
		min-width: 0;
	}
	.account-name {
		font-size: 1.15rem;
		font-weight: 700;
		margin-bottom: 0.4rem;
	}
	.account-rows {
		display: flex;
		flex-direction: column;
		gap: 0.2rem;
		font-size: 0.82rem;
	}
	.account-rows > div {
		display: flex;
		gap: 0.6rem;
	}
	.account-rows span {
		min-width: 3.5rem;
	}
	.account-rows code {
		font-size: 0.82rem;
	}
	.account-logout {
		padding: 0.5rem 0.9rem;
		font-size: 0.85rem;
	}
	.account-error-note {
		margin: 0.4rem 0;
		font-size: 0.85rem;
		color: var(--primary);
	}
	@media (max-width: 640px) {
		.account-body {
			padding: 1.1rem;
		}
	}
</style>
