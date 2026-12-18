<script lang="ts">
import { ct } from "@/i18n/control";
import { language } from "@/i18n/client";
// @ts-expect-error virtual module
import "virtual:iconify-bundle";
import Icon from "@iconify/svelte";
import {
	importPrefs,
	prefs,
	resetPrefs,
	updatePrefs,
} from "@utils/prefs";
import Row from "./Row.svelte";
import Section from "./Section.svelte";
import Toggle from "./Toggle.svelte";

let note = "";
let json = "";

$: json = JSON.stringify($prefs, null, 2);

async function copy(): Promise<void> {
	try {
		await navigator.clipboard.writeText(json);
		note = ct("copied", $language);
	} catch {
		note = ct("copyFailed", $language);
	}
}

async function paste(): Promise<void> {
	try {
		const text = await navigator.clipboard.readText();
		note = importPrefs(text)
			? ct("actionDone", $language)
			: ct("importFailed", $language);
	} catch {
		note = ct("importFailed", $language);
	}
}

function reset(): void {
	if (!window.confirm(ct("resetConfirm", $language))) return;
	resetPrefs();
	note = ct("actionDone", $language);
}
</script>

<Section
	title={ct("advancedTitle", $language)}
	desc={ct("advancedDesc", $language)}
>
	<div class="text-90">
		<Row
			label={ct("showExtraPages", $language)}
			desc={ct("showExtraPagesDesc", $language)}
		>
			<Toggle
				checked={$prefs.showExtraPages}
				label={ct("showExtraPages", $language)}
				onchange={(v) => updatePrefs({ showExtraPages: v })}
			/>
		</Row>

		<Row label={ct("storageNote", $language)}>
			<div class="actions">
				<button
					type="button"
					class="btn-regular h-9 px-3 rounded-lg text-sm font-medium gap-2"
					onclick={copy}
				>
					<Icon
						icon="material-symbols:content-copy-outline-rounded"
						class="text-[1.05rem]"
					/>
					{ct("exportPrefs", $language)}
				</button>
				<button
					type="button"
					class="btn-regular h-9 px-3 rounded-lg text-sm font-medium gap-2"
					onclick={paste}
				>
					<Icon
						icon="material-symbols:content-paste-rounded"
						class="text-[1.05rem]"
					/>
					{ct("importPrefs", $language)}
				</button>
				<button
					type="button"
					class="btn-regular h-9 px-3 rounded-lg text-sm font-medium gap-2"
					onclick={reset}
				>
					<Icon
						icon="material-symbols:restart-alt-rounded"
						class="text-[1.05rem]"
					/>
					{ct("resetAll", $language)}
				</button>
			</div>
		</Row>
	</div>

	{#if note}
		<p class="note text-50">{note}</p>
	{/if}

	<details class="raw">
		<summary class="text-50">JSON</summary>
		<pre class="text-75">{json}</pre>
	</details>
</Section>

<style>
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		justify-content: flex-end;
	}
	.note {
		margin: 0.25rem 0 0;
		font-size: 0.8rem;
	}
	.raw {
		margin-top: 0.25rem;
	}
	.raw summary {
		cursor: pointer;
		font-size: 0.78rem;
		user-select: none;
	}
	.raw pre {
		margin: 0.5rem 0 0;
		padding: 0.75rem;
		max-height: 16rem;
		overflow: auto;
		border-radius: 0.6rem;
		background: var(--codeblock-bg);
		font-size: 0.72rem;
		line-height: 1.5;
	}
</style>
