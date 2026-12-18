<script lang="ts">
import { at } from "@/i18n/account";
import { language } from "@/i18n/client";
import { prefs, updatePrefs } from "@/utils/prefs";
import Row from "./Row.svelte";
import Toggle from "./Toggle.svelte";
</script>

<div class="text-90">
	<h3 class="debug-group">experimental</h3>
	<Row
		label={at("showAccountEntry", $language)}
		desc={at("showAccountEntryDesc", $language)}
	>
		<Toggle
			checked={$prefs.showAccountEntry}
			label={at("showAccountEntry", $language)}
			onchange={(v) => updatePrefs({ showAccountEntry: v })}
		/>
	</Row>
</div>

<style>
	.debug-group {
		margin: 0 0 0.5rem;
		font-size: 0.9rem;
		font-weight: 700;
		opacity: 0.75;
	}
</style>
