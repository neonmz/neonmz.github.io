<script lang="ts">
import { ct, type ControlKey } from "@/i18n/control";
import { language } from "@/i18n/client";
// @ts-expect-error virtual module
import "virtual:iconify-bundle";
import Icon from "@iconify/svelte";
import { initPrefs } from "@utils/prefs";
import { onMount } from "svelte";
import SectionAdvanced from "./SectionAdvanced.svelte";
import SectionAppearance from "./SectionAppearance.svelte";
import SectionCache from "./SectionCache.svelte";
import SectionLanguage from "./SectionLanguage.svelte";

type TabId = "cache" | "appearance" | "language" | "advanced";

const tabs: { id: TabId; key: ControlKey; icon: string }[] = [
	{
		id: "appearance",
		key: "tabAppearance",
		icon: "material-symbols:palette-outline",
	},
	{
		id: "language",
		key: "tabLanguage",
		icon: "material-symbols:translate-rounded",
	},
	{
		id: "cache",
		key: "tabCache",
		icon: "material-symbols:storage-rounded",
	},
	{
		id: "advanced",
		key: "tabAdvanced",
		icon: "material-symbols:tune-rounded",
	},
];

let tab: TabId = "appearance";

onMount(() => {
	// 面板可能先于 Layout 的 init 挂载：这里再读一次，保证 store 与存储一致
	initPrefs();
});
</script>

<div class="cp">
	<nav class="cp-tabs card-base" role="tablist" aria-label={ct("title", $language)}>
		{#each tabs as item}
			<button
				type="button"
				role="tab"
				aria-selected={tab === item.id}
				class="cp-tab"
				class:active={tab === item.id}
				onclick={() => (tab = item.id)}
			>
				<Icon icon={item.icon} class="text-[1.15rem] cp-tab-icon" />
				<span>{ct(item.key, $language)}</span>
			</button>
		{/each}
	</nav>

	<div class="cp-body card-base">
		{#if tab === "cache"}
			<SectionCache />
		{:else if tab === "appearance"}
			<SectionAppearance />
		{:else if tab === "language"}
			<SectionLanguage />
		{:else}
			<SectionAdvanced />
		{/if}
	</div>
</div>

<style>
	.cp {
		display: grid;
		grid-template-columns: 11.5rem minmax(0, 1fr);
		gap: 1rem;
		align-items: start;
	}
	.cp-tabs {
		position: sticky;
		top: 5.5rem;
		display: flex;
		flex-direction: column;
		gap: 0.2rem;
		padding: 0.5rem;
	}
	.cp-tab {
		display: flex;
		align-items: center;
		gap: 0.55rem;
		padding: 0.55rem 0.7rem;
		border-radius: 0.6rem;
		font-size: 0.85rem;
		font-weight: 600;
		color: var(--btn-content);
		transition: background 0.2s ease, color 0.2s ease;
		text-align: left;
	}
	.cp-tab:hover {
		background: var(--btn-plain-bg-hover);
	}
	.cp-tab.active {
		background: var(--primary);
		color: #fff;
	}
	.cp-tab-icon {
		flex: 0 0 auto;
	}
	.cp-body {
		padding: 1.5rem;
		min-height: 22rem;
	}
	@media (max-width: 900px) {
		.cp {
			grid-template-columns: minmax(0, 1fr);
		}
		.cp-tabs {
			position: static;
			flex-direction: row;
			overflow-x: auto;
			scrollbar-width: none;
		}
		.cp-tabs::-webkit-scrollbar {
			display: none;
		}
		.cp-tab {
			flex: 0 0 auto;
			white-space: nowrap;
		}
		.cp-body {
			padding: 1.1rem;
		}
	}
</style>
