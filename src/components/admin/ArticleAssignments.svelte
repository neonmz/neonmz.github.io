<script lang="ts">
import { at } from "@/i18n/account";
import { language } from "@/i18n/client";
import { setPostAssignment, type ArticleKey, type BackendUser } from "@/utils/auth";

export let keys: ArticleKey[] = [];
export let users: BackendUser[] = [];
export let build = "";

interface ArticleGroup {
	hash: string;
	title: string;
	url: string;
	owners: string[];
	resourceCount: number;
	resourceNames: string[];
}

let groups: ArticleGroup[] = [];
let savingHash: string | null = null;
let errorHash: string | null = null;
let drafts: Record<string, string> = {};

function groupArticles(list: ArticleKey[]): ArticleGroup[] {
	const map = new Map<string, ArticleGroup>();
	for (const key of list) {
		const hash = key.postHash || key.id;
		const isResource = key.kind === "resource";
		let group = map.get(hash);
		if (!group) {
			group = {
				hash,
				title: "",
				url: "",
				owners: Array.isArray(key.owners) ? key.owners : [],
				resourceCount: 0,
				resourceNames: [],
			};
			map.set(hash, group);
		}
		if (!group.title && key.title) group.title = key.title;
		if (!group.url && key.url) group.url = key.url;
		if (!isResource && Array.isArray(key.owners)) group.owners = key.owners;
		if (isResource) {
			group.resourceCount += 1;
			if (key.name) group.resourceNames.push(key.name);
		}
	}
	return [...map.values()].sort((a, b) =>
		(a.title || a.hash).localeCompare(b.title || b.hash),
	);
}

$: groups = groupArticles(keys);

function userLabel(id: string): string {
	const user = users.find((item) => item.id === id || item.username === id);
	if (!user) return id;
	return user.nickname
		? `${user.nickname} (@${user.username})`
		: `@${user.username}`;
}

async function save(group: ArticleGroup, nextOwners: string[]): Promise<void> {
	if (savingHash) return;
	savingHash = group.hash;
	errorHash = null;
	try {
		const saved = await setPostAssignment(group.hash, nextOwners);
		groups = groups.map((item) =>
			item.hash === group.hash ? { ...item, owners: saved } : item,
		);
	} catch {
		errorHash = group.hash;
	} finally {
		savingHash = null;
	}
}

function removeOwner(group: ArticleGroup, owner: string): void {
	void save(
		group,
		group.owners.filter((item) => item !== owner),
	);
}

function addOwner(group: ArticleGroup): void {
	const raw = (drafts[group.hash] || "").trim();
	if (!raw) return;
	const match = users.find(
		(item) =>
			item.id === raw || item.username === raw || item.nickname === raw,
	);
	const owner = match?.id || raw;
	drafts[group.hash] = "";
	if (group.owners.includes(owner)) return;
	void save(group, [...group.owners, owner]);
}
</script>

<div class="assign-list">
	<p class="assign-desc text-50">{at("adminAssignDesc", $language)}</p>
	{#if build}
		<p class="assign-build text-50">
			{at("adminAssignBuild", $language).replace("{build}", build)}
		</p>
	{/if}
	{#if groups.length === 0}
		<p class="text-50">{at("adminAssignEmpty", $language)}</p>
	{:else}
		{#each groups as group (group.hash)}
			<div class="assign-card">
				<div class="assign-head">
					{#if group.url}
						<a
							class="assign-title"
							href={group.url}
							target="_blank"
							rel="noopener noreferrer">{group.title || group.hash}</a
						>
					{:else}
						<span class="assign-title">{group.title || group.hash}</span>
					{/if}
					<code class="assign-hash text-50" title={at("adminAssignHash", $language)}
						>{group.hash}</code
					>
					{#if group.resourceCount > 0}
						<span
							class="assign-badge"
							title={group.resourceNames.join(", ")}
							>{at("adminAssignResources", $language).replace(
								"{n}",
								String(group.resourceCount),
							)}</span
						>
					{/if}
					{#if savingHash === group.hash}
						<span class="assign-state text-50"
							>{at("adminAssignSaving", $language)}</span
						>
					{/if}
				</div>

				<div class="assign-owners">
					<span class="assign-label text-50"
						>{at("adminAssignOwners", $language)}</span
					>
					{#if group.owners.length === 0}
						<span class="assign-none text-50"
							>{at("adminAssignNone", $language)}</span
						>
					{:else}
						{#each group.owners as owner (owner)}
							<span class="assign-chip">
								<span>{userLabel(owner)}</span>
								<button
									type="button"
									class="assign-remove"
									title={at("adminAssignRemove", $language)}
									aria-label={at("adminAssignRemove", $language)}
									disabled={savingHash === group.hash}
									onclick={() => removeOwner(group, owner)}>×</button
								>
							</span>
						{/each}
					{/if}
				</div>

				<form
					class="assign-add"
					onsubmit={(event) => {
						event.preventDefault();
						addOwner(group);
					}}
				>
					<input
						class="btn-regular assign-input"
						list={`assign-users-${group.hash}`}
						bind:value={drafts[group.hash]}
						placeholder={at("adminAssignUserPlaceholder", $language)}
						aria-label={at("adminAssignUserPlaceholder", $language)}
					/>
					<datalist id={`assign-users-${group.hash}`}>
						{#each users as user (user.id)}
							<option value={user.id}>{user.nickname} @{user.username}</option>
						{/each}
					</datalist>
					<button
						class="btn-regular assign-btn"
						type="submit"
						disabled={savingHash === group.hash ||
							!(drafts[group.hash] || "").trim()}
					>
						{at("adminAssignAdd", $language)}
					</button>
				</form>

				{#if errorHash === group.hash}
					<p class="assign-error" role="alert">
						{at("adminAssignSaveFailed", $language)}
					</p>
				{/if}
			</div>
		{/each}
	{/if}
</div>

<style>
	.assign-list {
		display: flex;
		flex-direction: column;
		gap: 0.7rem;
	}
	.assign-desc {
		margin: 0;
		font-size: 0.83rem;
		line-height: 1.55;
	}
	.assign-build {
		margin: -0.35rem 0 0;
		font-size: 0.75rem;
	}
	.assign-card {
		display: flex;
		flex-direction: column;
		gap: 0.6rem;
		padding: 0.85rem 0.9rem;
		border-radius: 0.65rem;
		background: var(--btn-regular-bg);
	}
	.assign-head {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 0.5rem;
	}
	.assign-title {
		font-weight: 700;
		font-size: 0.95rem;
		color: var(--primary);
		text-decoration: none;
	}
	.assign-title:hover {
		text-decoration: underline;
	}
	.assign-hash {
		font-size: 0.72rem;
	}
	.assign-badge {
		padding: 0.1rem 0.45rem;
		border-radius: 0.4rem;
		background: var(--btn-plain-bg-hover);
		font-size: 0.7rem;
	}
	.assign-state {
		margin-left: auto;
		font-size: 0.75rem;
	}
	.assign-owners {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 0.4rem;
	}
	.assign-label {
		font-size: 0.75rem;
		margin-right: 0.15rem;
	}
	.assign-none {
		font-size: 0.78rem;
	}
	.assign-chip {
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		padding: 0.15rem 0.2rem 0.15rem 0.55rem;
		border-radius: 9999px;
		background: var(--primary);
		color: #fff;
		font-size: 0.75rem;
	}
	.assign-remove {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 1.15rem;
		height: 1.15rem;
		border-radius: 9999px;
		background: rgba(255, 255, 255, 0.22);
		color: inherit;
		font-size: 0.8rem;
		line-height: 1;
		cursor: pointer;
	}
	.assign-remove:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}
	.assign-add {
		display: flex;
		gap: 0.5rem;
	}
	.assign-input {
		flex: 1 1 auto;
		min-width: 0;
		padding: 0.45rem 0.6rem;
		font-size: 0.8rem;
	}
	.assign-btn {
		flex: 0 0 auto;
		padding: 0.45rem 0.8rem;
		font-size: 0.8rem;
	}
	.assign-btn:disabled {
		opacity: 0.55;
		cursor: not-allowed;
	}
	.assign-error {
		margin: 0;
		font-size: 0.8rem;
		color: var(--primary);
	}
	@media (max-width: 640px) {
		.assign-add {
			flex-direction: column;
		}
	}
</style>
