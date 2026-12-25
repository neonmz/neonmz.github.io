<script lang="ts">
// @ts-expect-error virtual module
import "virtual:iconify-bundle";
import Icon from "@iconify/svelte";
import { at, type AccountKey } from "@/i18n/account";
import { language } from "@/i18n/client";
import type { ArticleKey } from "@/utils/auth";

export let keys: ArticleKey[] = [];
export let emptyKey: AccountKey = "keysEmpty";
export let descKey: AccountKey = "myKeysDesc";
export let showDesc = true;
export let copied = "";

async function copy(rawKey: string): Promise<void> {
	try {
		await navigator.clipboard.writeText(rawKey);
		copied = rawKey;
	} catch {
		copied = "";
	}
}
</script>

<div class="key-list">
	{#if showDesc}
		<p class="key-desc text-50">{at(descKey, $language)}</p>
	{/if}
	{#if keys.length === 0}
		<p class="key-empty text-50">{at(emptyKey, $language)}</p>
	{:else}
		<div class="key-table">
			{#each keys as item (item.id)}
				<div class="key-row">
					<div class="key-id" title={item.payload || item.id}>
						<span class="key-label text-50">{at("keyId", $language)}</span>
						{#if item.title}
							{#if item.url}
								<a class="key-title" href={item.url} target="_blank" rel="noopener noreferrer">{item.title}</a>
							{:else}
								<span class="key-title">{item.title}</span>
							{/if}
							<span class="key-meta text-50">
								{#if item.kind === "resource" && item.name}{item.name} · {/if}
								<code>{item.id}</code>
							</span>
						{:else}
							<code>{item.id}</code>
						{/if}
					</div>
					<div class="key-raw">
						<span class="key-label text-50">{at("keyValue", $language)}</span>
						<code class="truncate">{item.rawKey}</code>
					</div>
					<button
						type="button"
						class="key-copy btn-regular"
						title={at("keyValue", $language)}
						onclick={() => void copy(item.rawKey)}
					>
						<Icon icon={copied === item.rawKey ? "material-symbols:check-rounded" : "material-symbols:content-copy-outline-rounded"} class="text-[1rem]" />
						<span>{copied === item.rawKey ? at("keyCopied", $language) : at("keyValue", $language)}</span>
					</button>
				</div>
			{/each}
		</div>
	{/if}
</div>

<style>
	.key-list {
		display: flex;
		flex-direction: column;
		gap: 0.6rem;
	}
	.key-desc {
		margin: 0;
		font-size: 0.83rem;
		line-height: 1.55;
	}
	.key-empty {
		margin: 0.4rem 0;
		font-size: 0.85rem;
	}
	.key-table {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}
	.key-row {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(0, 1.4fr) auto;
		align-items: center;
		gap: 0.75rem;
		padding: 0.7rem 0.8rem;
		border-radius: 0.6rem;
		background: var(--btn-regular-bg);
	}
	.key-label {
		display: block;
		margin-bottom: 0.2rem;
		font-size: 0.7rem;
	}
	.key-row code {
		font-size: 0.78rem;
		word-break: break-all;
	}
	.key-title {
		display: inline-block;
		font-size: 0.88rem;
		font-weight: 600;
		color: var(--primary);
		text-decoration: none;
	}
	.key-title:hover {
		text-decoration: underline;
	}
	.key-meta {
		display: block;
		margin-top: 0.15rem;
		font-size: 0.72rem;
	}
	.key-meta code {
		font-size: 0.72rem;
	}
	.truncate {
		display: block;
		max-width: 100%;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.key-copy {
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		padding: 0.4rem 0.6rem;
		font-size: 0.75rem;
	}
	@media (max-width: 640px) {
		.key-row {
			grid-template-columns: minmax(0, 1fr);
		}
	}
</style>
