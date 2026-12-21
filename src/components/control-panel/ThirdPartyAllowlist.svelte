<script lang="ts">
import { ct } from "@/i18n/control";
import { language } from "@/i18n/client";
import {
	getThirdPartyHosts,
	on,
	type BlockedThirdPartyHost,
} from "@/sw/register";
import { normalizeThirdPartyEntry } from "@/types/prefs";
import { prefs, updatePrefs } from "@utils/prefs";
import { onMount } from "svelte";

interface AllowlistItem {
	value: string;
	enabled: boolean;
	recorded: boolean;
	custom: boolean;
	count: number;
	lastSeen: number;
}

let recorded: BlockedThirdPartyHost[] = [];
let input = "";
let error = "";
let loaded = false;

function buildItems(
	allow: readonly string[],
	custom: readonly string[],
	hosts: readonly BlockedThirdPartyHost[],
): AllowlistItem[] {
	const enabled = new Set(allow);
	const customSet = new Set(custom);
	const recordedMap = new Map(hosts.map((item) => [item.host, item]));
	const values = new Set<string>();
	for (const value of allow) values.add(value);
	for (const value of custom) values.add(value);
	for (const item of hosts) values.add(item.host);
	const items: AllowlistItem[] = [];
	for (const value of values) {
		const hit = recordedMap.get(value);
		items.push({
			value,
			enabled: enabled.has(value),
			recorded: !!hit,
			custom: customSet.has(value),
			count: hit?.count ?? 0,
			lastSeen: hit?.lastSeen ?? 0,
		});
	}
	return items.sort(
		(a, b) =>
			Number(b.enabled) - Number(a.enabled) ||
			b.lastSeen - a.lastSeen ||
			a.value.localeCompare(b.value),
	);
}

$: items = buildItems($prefs.thirdPartyAllow, $prefs.thirdPartyCustom, recorded);

function toggle(value: string, enabled: boolean): void {
	const next = $prefs.thirdPartyAllow.filter((item) => item !== value);
	if (enabled) next.push(value);
	updatePrefs({ thirdPartyAllow: next });
}

function addEntry(): void {
	const normalized = normalizeThirdPartyEntry(input);
	if (!normalized) {
		error = ct("thirdPartyAllowInvalid", $language);
		return;
	}
	error = "";
	const isRecorded = recorded.some((item) => item.host === normalized);
	const allow = $prefs.thirdPartyAllow.includes(normalized)
		? $prefs.thirdPartyAllow
		: [...$prefs.thirdPartyAllow, normalized];
	const custom = isRecorded
		? $prefs.thirdPartyCustom
		: $prefs.thirdPartyCustom.includes(normalized)
			? $prefs.thirdPartyCustom
			: [...$prefs.thirdPartyCustom, normalized];
	updatePrefs({ thirdPartyAllow: allow, thirdPartyCustom: custom });
	input = "";
}

function removeEntry(value: string): void {
	updatePrefs({
		thirdPartyAllow: $prefs.thirdPartyAllow.filter((item) => item !== value),
		thirdPartyCustom: $prefs.thirdPartyCustom.filter((item) => item !== value),
	});
}

function refresh(): void {
	loaded = false;
	getThirdPartyHosts();
}

onMount(() => {
	const off = on("third-party-hosts", (payload) => {
		recorded = payload.hosts;
		loaded = true;
	});
	getThirdPartyHosts();
	return off;
});
</script>

<div class="tp-allow">
	<div class="tp-head">
		<div>
			<h3 class="tp-title">{ct("thirdPartyAllowTitle", $language)}</h3>
			<p class="tp-desc">{ct("thirdPartyAllowDesc", $language)}</p>
		</div>
		<button
			type="button"
			class="btn-regular tp-refresh"
			onclick={refresh}
			aria-label={ct("thirdPartyAllowRefresh", $language)}
		>
			{ct("thirdPartyAllowRefresh", $language)}
		</button>
	</div>

	<form class="tp-form" onsubmit={(event) => { event.preventDefault(); addEntry(); }}>
		<input
			class="btn-regular tp-input"
			type="text"
			autocomplete="off"
			spellcheck="false"
			placeholder={ct("thirdPartyAllowPlaceholder", $language)}
			aria-label={ct("thirdPartyAllowPlaceholder", $language)}
			bind:value={input}
		/>
		<button type="submit" class="btn-regular tp-add">
			{ct("thirdPartyAllowAdd", $language)}
		</button>
	</form>
	{#if error}
		<p class="tp-error" role="alert">{error}</p>
	{/if}

	{#if items.length === 0}
		<p class="tp-empty text-50">
			{loaded
				? ct("thirdPartyAllowEmpty", $language)
				: ct("thirdPartyAllowLoading", $language)}
		</p>
	{:else}
		<ul class="tp-list">
			{#each items as item (item.value)}
				<li class="tp-item">
					<div class="tp-item-text">
						<span class="tp-host">{item.value}</span>
						<span class="tp-meta text-50">
							{#if item.recorded}
								{item.count}× · {ct("thirdPartyAllowRecorded", $language)}
							{:else}
								{ct("thirdPartyAllowManual", $language)}
							{/if}
						</span>
					</div>
					<div class="tp-item-actions">
						<button
							type="button"
							role="switch"
							aria-checked={item.enabled}
							aria-label={item.value}
							class="tp-toggle"
							class:on={item.enabled}
							onclick={() => toggle(item.value, !item.enabled)}
						>
							<span class="tp-knob"></span>
						</button>
						{#if item.custom || (!item.recorded && item.enabled)}
							<button
								type="button"
								class="tp-remove"
								aria-label={ct("thirdPartyAllowRemove", $language)}
								title={ct("thirdPartyAllowRemove", $language)}
								onclick={() => removeEntry(item.value)}
							>
								×
							</button>
						{/if}
					</div>
				</li>
			{/each}
		</ul>
	{/if}
</div>

<style>
	.tp-allow {
		margin-top: 1.15rem;
		padding-top: 1rem;
		border-top: 1px dashed var(--line-divider);
	}
	.tp-head {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 0.75rem;
	}
	.tp-title {
		margin: 0;
		font-size: 0.85rem;
		font-weight: 700;
	}
	.tp-desc,
	.tp-empty,
	.tp-error {
		margin: 0.3rem 0 0;
		font-size: 0.76rem;
		line-height: 1.5;
	}
	.tp-refresh,
	.tp-add {
		flex: 0 0 auto;
		padding: 0.4rem 0.7rem;
		border-radius: 0.5rem;
		font-size: 0.75rem;
		font-weight: 600;
	}
	.tp-form {
		display: flex;
		gap: 0.45rem;
		margin-top: 0.7rem;
	}
	.tp-input {
		flex: 1 1 auto;
		min-width: 0;
		padding: 0.45rem 0.65rem;
		border-radius: 0.5rem;
		font-size: 0.78rem;
		outline: none;
	}
	.tp-input:focus {
		box-shadow: 0 0 0 2px var(--primary);
	}
	.tp-error {
		color: #e5484d;
	}
	.tp-list {
		display: flex;
		flex-direction: column;
		gap: 0.35rem;
		margin: 0.75rem 0 0;
		padding: 0;
		list-style: none;
		max-height: 16rem;
		overflow: auto;
	}
	.tp-item {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		padding: 0.5rem 0.65rem;
		border-radius: 0.5rem;
		background: var(--btn-regular-bg);
	}
	.tp-item-text {
		display: flex;
		flex-direction: column;
		min-width: 0;
		gap: 0.12rem;
	}
	.tp-host {
		font-size: 0.78rem;
		font-weight: 600;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.tp-meta {
		font-size: 0.68rem;
	}
	.tp-item-actions {
		display: flex;
		align-items: center;
		gap: 0.4rem;
		flex: 0 0 auto;
	}
	.tp-toggle {
		position: relative;
		width: 2.3rem;
		height: 1.25rem;
		border-radius: 9999px;
		background: var(--btn-regular-bg-hover);
		transition: background 0.2s ease;
	}
	.tp-toggle.on {
		background: var(--primary);
	}
	.tp-knob {
		position: absolute;
		top: 0.15rem;
		left: 0.15rem;
		width: 0.95rem;
		height: 0.95rem;
		border-radius: 9999px;
		background: #fff;
		box-shadow: 0 1px 3px rgba(0, 0, 0, 0.25);
		transition: transform 0.2s ease;
	}
	.tp-toggle.on .tp-knob {
		transform: translateX(1.05rem);
	}
	.tp-toggle:focus-visible,
	.tp-remove:focus-visible {
		outline: 2px solid var(--primary);
		outline-offset: 2px;
	}
	.tp-remove {
		width: 1.35rem;
		height: 1.35rem;
		border-radius: 0.35rem;
		font-size: 1rem;
		line-height: 1;
		color: var(--btn-content);
	}
	.tp-remove:hover {
		background: var(--btn-regular-bg-hover);
	}
</style>
