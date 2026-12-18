<script lang="ts">
import { ct } from "@/i18n/control";
import { language } from "@/i18n/client";
import DebugDiagnostics from "./DebugDiagnostics.svelte";
import DebugOptions from "./DebugOptions.svelte";
import Section from "./Section.svelte";

type DebugPage = "options" | "diagnostics";

let page: DebugPage = "options";

const pages: { id: DebugPage; key: "debugTabOptions" | "debugTabDiagnostics" }[] =
	[
		{ id: "options", key: "debugTabOptions" },
		{ id: "diagnostics", key: "debugTabDiagnostics" },
	];
</script>

<Section title={ct("debugTitle", $language)} desc={ct("debugDesc", $language)}>
	<nav class="debug-pages" role="tablist" aria-label={ct("debugTitle", $language)}>
		{#each pages as item}
			<button
				type="button"
				role="tab"
				aria-selected={page === item.id}
				class="debug-page-tab"
				class:active={page === item.id}
				onclick={() => (page = item.id)}
			>
				{ct(item.key, $language)}
			</button>
		{/each}
	</nav>

	<div class="debug-page-body">
		{#if page === "options"}
			<DebugOptions />
		{:else}
			<DebugDiagnostics />
		{/if}
	</div>
</Section>

<style>
	.debug-pages {
		display: inline-flex;
		gap: 0.25rem;
		padding: 0.2rem;
		margin-bottom: 1rem;
		border-radius: 0.6rem;
		background: var(--btn-regular-bg);
	}
	.debug-page-tab {
		padding: 0.3rem 0.7rem;
		border-radius: 0.45rem;
		font-size: 0.78rem;
		font-weight: 600;
		color: var(--btn-content);
		transition: background 0.2s ease;
	}
	.debug-page-tab:hover {
		background: var(--btn-regular-bg-hover);
	}
	.debug-page-tab.active {
		background: var(--primary);
		color: #fff;
	}
	.debug-page-body {
		min-height: 12rem;
	}
</style>
