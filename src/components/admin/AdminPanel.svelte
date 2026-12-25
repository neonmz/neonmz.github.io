<script lang="ts">
import { at, type AccountKey } from "@/i18n/account";
import { language } from "@/i18n/client";
import {
	authReady,
	fetchAdminKeyBuilds,
	fetchUsers,
	user,
	type ArticleKey,
	type ArticleKeyBuild,
	type BackendUser,
} from "@/utils/auth";
import Section from "../control-panel/Section.svelte";
import KeyList from "../account/KeyList.svelte";
import ArticleAssignments from "./ArticleAssignments.svelte";
import TwikooAdmin from "./TwikooAdmin.svelte";
import VisitStats from "./VisitStats.svelte";

type AdminTab = "users" | "assign" | "keys" | "stats" | "twikoo";
const tabs: { id: AdminTab; key: AccountKey }[] = [
	{ id: "users", key: "usersTitle" },
	{ id: "assign", key: "adminAssignTitle" },
	{ id: "keys", key: "adminKeysTitle" },
	{ id: "stats", key: "statsTitle" },
	{ id: "twikoo", key: "twikooAdmin" },
];

let tab: AdminTab = "users";
let users: BackendUser[] = [];
let keyBuilds: ArticleKeyBuild[] = [];
let currentBuild = "";
let loaded = false;
let usersError = false;
let keysError = false;
let started = false;

/** Assignments always edit the current build (post hashes are stable). */
$: keys = (keyBuilds.find((item) => item.current)?.keys ??
	keyBuilds[0]?.keys ?? []) as ArticleKey[];

function formatTime(ts: number): string {
	return ts > 0 ? new Date(ts).toLocaleString() : "-";
}

async function load(): Promise<void> {
	const [usersResult, keysResult] = await Promise.allSettled([
		fetchUsers(),
		fetchAdminKeyBuilds(),
	]);
	if (usersResult.status === "fulfilled") users = usersResult.value;
	else usersError = true;
	if (keysResult.status === "fulfilled") {
		keyBuilds = keysResult.value.builds;
		currentBuild = keysResult.value.currentBuild;
	} else keysError = true;
	loaded = true;
}

$: if ($user?.role === "admin" && !started) {
	started = true;
	void load();
}
$: if ($user?.role !== "admin") {
	started = false;
	loaded = false;
	usersError = false;
	keysError = false;
	users = [];
	keyBuilds = [];
	currentBuild = "";
}
</script>

<div class="admin-panel-page">
	{#if !$authReady}
		<div class="card-base admin-card">
			<p class="text-50">{at("loading", $language)}</p>
		</div>
	{:else if !$user}
		<div class="card-base admin-card">
			<h2 class="admin-card-title text-90">{at("notLoggedIn", $language)}</h2>
			<p class="text-50">{at("notLoggedInDesc", $language)}</p>
		</div>
	{:else if $user.role !== "admin"}
		<div class="card-base admin-card">
			<h2 class="admin-card-title text-90">{at("permissionDenied", $language)}</h2>
			<p class="text-50">{at("permissionDeniedDesc", $language)}</p>
		</div>
	{:else}
		<div class="admin-layout">
			<nav class="admin-tabs card-base" role="tablist" aria-label={at("adminSettings", $language)}>
				{#each tabs as item}
					<button
						type="button"
						role="tab"
						aria-selected={tab === item.id}
						class="admin-tab"
						class:active={tab === item.id}
						onclick={() => (tab = item.id)}
					>
						{at(item.key, $language)}
					</button>
				{/each}
			</nav>

			<div class="admin-body card-base text-90">
				{#if tab === "users"}
					<Section title={at("usersTitle", $language)} desc={at("usersDesc", $language)}>
						{#if !loaded}
							<p class="text-50">{at("loading", $language)}</p>
						{:else if usersError}
							<p class="admin-note text-50">{at("usersLoadFailed", $language)}</p>
						{:else if users.length === 0}
							<p class="admin-note text-50">{at("usersEmpty", $language)}</p>
						{:else}
							<div class="user-table">
								{#each users as item (item.id)}
									<div class="user-row">
										<span class="user-name">{item.nickname}</span>
										<code class="user-account text-50">@{item.username}</code>
										<span class="user-role" class:admin={item.role === "admin"}>
											{item.role === "admin" ? at("roleAdmin", $language) : at("roleUser", $language)}
										</span>
									</div>
								{/each}
							</div>
						{/if}
					</Section>
				{:else if tab === "assign"}
					<Section title={at("adminAssignTitle", $language)}>
						{#if !loaded}
							<p class="text-50">{at("loading", $language)}</p>
						{:else if keysError}
							<p class="admin-note text-50">{at("keysLoadFailed", $language)}</p>
						{:else}
							<ArticleAssignments {keys} {users} build={currentBuild} />
						{/if}
					</Section>
				{:else if tab === "keys"}
					<Section title={at("adminKeysTitle", $language)} desc={at("adminKeysDesc", $language)}>
						{#if !loaded}
							<p class="text-50">{at("loading", $language)}</p>
						{:else if keysError}
							<p class="admin-note text-50">{at("keysLoadFailed", $language)}</p>
						{:else if keyBuilds.length === 0}
							<p class="admin-note text-50">{at("adminAssignEmpty", $language)}</p>
						{:else}
							<div class="key-builds">
								{#each keyBuilds as group (group.build || "legacy")}
									<div class="key-build" class:current={group.current}>
										<div class="key-build-head">
											<code class="key-build-id">{group.build || at("adminKeyBuildCurrent", $language)}</code>
											{#if group.current}
												<span class="key-build-badge">{at("adminKeyBuildCurrent", $language)}</span>
											{/if}
											{#if group.createdAt > 0}
												<span class="text-50 key-build-meta">
													{at("adminKeyBuildCreated", $language).replace("{time}", formatTime(group.createdAt))}
												</span>
											{/if}
											{#if group.expiresAt !== null}
												<span class="text-50 key-build-meta">
													{at("adminKeyBuildExpires", $language).replace("{time}", formatTime(group.expiresAt))}
												</span>
											{/if}
										</div>
										<KeyList keys={group.keys} showDesc={false} />
									</div>
								{/each}
							</div>
						{/if}
					</Section>
				{:else if tab === "stats"}
					<VisitStats />
				{:else}
					<TwikooAdmin />
				{/if}
			</div>
		</div>
	{/if}
</div>

<style>
	.admin-panel-page {
		display: flex;
		flex-direction: column;
		gap: 1rem;
	}
	.admin-card {
		padding: 1.4rem;
	}
	.admin-card-title {
		margin: 0 0 0.5rem;
		font-size: 1.1rem;
		font-weight: 700;
	}
	.admin-note {
		margin: 0.4rem 0;
		font-size: 0.85rem;
	}
	.admin-layout {
		display: grid;
		grid-template-columns: 11.5rem minmax(0, 1fr);
		gap: 1rem;
		align-items: start;
	}
	.admin-tabs {
		position: sticky;
		top: 5.5rem;
		display: flex;
		flex-direction: column;
		gap: 0.2rem;
		padding: 0.5rem;
	}
	.admin-tab {
		padding: 0.55rem 0.7rem;
		border-radius: 0.6rem;
		font-size: 0.85rem;
		font-weight: 600;
		color: var(--btn-content);
		text-align: left;
		transition: background 0.2s ease, color 0.2s ease;
	}
	.admin-tab:hover {
		background: var(--btn-plain-bg-hover);
	}
	.admin-tab.active {
		background: var(--primary);
		color: #fff;
	}
	.admin-body {
		padding: 1.5rem;
		min-height: 22rem;
	}
	.user-table {
		display: flex;
		flex-direction: column;
	}
	.user-row {
		display: flex;
		align-items: center;
		gap: 0.7rem;
		padding: 0.7rem 0;
		border-bottom: 1px dashed var(--line-divider);
	}
	.user-row:last-child {
		border-bottom: none;
	}
	.user-name {
		font-weight: 600;
	}
	.user-account {
		font-size: 0.8rem;
	}
	.user-role {
		margin-left: auto;
		padding: 0.15rem 0.5rem;
		border-radius: 0.4rem;
		background: var(--btn-regular-bg);
		font-size: 0.72rem;
	}
	.user-role.admin {
		background: var(--primary);
		color: #fff;
	}
	.key-builds {
		display: flex;
		flex-direction: column;
		gap: 1.1rem;
	}
	.key-build {
		display: flex;
		flex-direction: column;
		gap: 0.7rem;
		padding: 0.85rem 0.95rem;
		border-radius: 0.65rem;
		background: var(--btn-regular-bg);
	}
	.key-build.current {
		outline: 1px solid var(--primary);
	}
	.key-build-head {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 0.5rem;
	}
	.key-build-id {
		font-size: 0.82rem;
		font-weight: 600;
		word-break: break-all;
	}
	.key-build-badge {
		padding: 0.1rem 0.45rem;
		border-radius: 0.4rem;
		background: var(--primary);
		color: #fff;
		font-size: 0.7rem;
	}
	.key-build-meta {
		font-size: 0.72rem;
	}
	@media (max-width: 900px) {
		.admin-layout {
			grid-template-columns: minmax(0, 1fr);
		}
		.admin-tabs {
			position: static;
			flex-direction: row;
			overflow-x: auto;
		}
		.admin-tab {
			flex: 0 0 auto;
			white-space: nowrap;
		}
		.admin-body {
			padding: 1.1rem;
		}
	}
</style>
