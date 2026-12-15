<script lang="ts">
import { ct } from "@/i18n/control";
import { language, supportedLanguages } from "@/i18n/client";
// @ts-expect-error virtual module
import "virtual:iconify-bundle";
import Icon from "@iconify/svelte";
import { prefs, updatePrefs } from "@utils/prefs";
import Section from "./Section.svelte";
</script>

<Section
	title={ct("languageTitle", $language)}
	desc={ct("languageDesc", $language)}
>
	<div class="lang-grid">
		{#each supportedLanguages as item}
			<button
				type="button"
				class="lang-btn"
				class:active={$prefs.language === item.code}
				aria-pressed={$prefs.language === item.code}
				onclick={() => updatePrefs({ language: item.code })}
			>
				<span class="lang-code">{item.code.replace("_", "-")}</span>
				<span class="lang-label">{item.label}</span>
				{#if $prefs.language === item.code}
					<Icon
						icon="material-symbols:check-rounded"
						class="text-[1.1rem] lang-check"
					/>
				{/if}
			</button>
		{/each}
	</div>
	<p class="hint text-50">{ct("languageHint", $language)}</p>
</Section>

<style>
	.lang-grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
		gap: 0.5rem;
	}
	.lang-btn {
		position: relative;
		display: flex;
		align-items: center;
		gap: 0.5rem;
		padding: 0.6rem 0.75rem;
		border-radius: 0.6rem;
		background: var(--btn-regular-bg);
		text-align: left;
		transition: background 0.2s ease;
	}
	.lang-btn:hover {
		background: var(--btn-regular-bg-hover);
	}
	.lang-btn.active {
		outline: 2px solid var(--primary);
		outline-offset: -2px;
	}
	.lang-code {
		flex: 0 0 auto;
		padding: 0.1rem 0.35rem;
		border-radius: 0.3rem;
		background: color-mix(in srgb, var(--primary) 18%, transparent);
		color: var(--btn-content);
		font-size: 0.68rem;
		font-weight: 700;
		letter-spacing: 0.02em;
	}
	.lang-label {
		font-size: 0.85rem;
		font-weight: 600;
		color: var(--btn-content);
	}
	.lang-check {
		margin-left: auto;
		color: var(--primary);
	}
	.hint {
		margin: 0.9rem 0 0;
		font-size: 0.78rem;
	}
</style>
