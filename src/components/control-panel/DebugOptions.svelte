<script lang="ts">
import { at } from "@/i18n/account";
import { language } from "@/i18n/client";
import { ct, type ControlKey } from "@/i18n/control";
import {
	type BackendEndpoint,
	type BackendOverrides,
	clearBackendOverride,
	getBackendOverrides,
	isValidBackendUrl,
	setBackendOverride,
} from "@/utils/backend-override";
import { prefs, updatePrefs } from "@/utils/prefs";
import Row from "./Row.svelte";
import Toggle from "./Toggle.svelte";

interface BackendField {
	key: BackendEndpoint;
	labelKey: ControlKey;
	descKey: ControlKey;
}

const fields: BackendField[] = [
	{ key: "auth", labelKey: "debugBackendAuth", descKey: "debugBackendAuthDesc" },
	{
		key: "twikoo",
		labelKey: "debugBackendTwikoo",
		descKey: "debugBackendTwikooDesc",
	},
	{
		key: "counter",
		labelKey: "debugBackendCounter",
		descKey: "debugBackendCounterDesc",
	},
];

let values: BackendOverrides = getBackendOverrides();
let invalid: Partial<Record<BackendEndpoint, boolean>> = {};

function applyValue(key: BackendEndpoint, value: string): void {
	const raw = value.trim();
	values = { ...values, [key]: raw };
	if (!raw) {
		clearBackendOverride(key);
		invalid = { ...invalid, [key]: false };
		return;
	}
	if (!isValidBackendUrl(raw)) {
		invalid = { ...invalid, [key]: true };
		return;
	}
	setBackendOverride(key, raw);
	invalid = { ...invalid, [key]: false };
}

/** 输入过程中即保存合法地址，或清空覆盖；非法中间态不覆盖已有值 */
function handleInput(key: BackendEndpoint, value: string): void {
	const raw = value.trim();
	if (!raw) {
		clearBackendOverride(key);
		invalid = { ...invalid, [key]: false };
		return;
	}
	if (isValidBackendUrl(raw)) {
		setBackendOverride(key, raw);
		invalid = { ...invalid, [key]: false };
	}
}

function resetValue(key: BackendEndpoint): void {
	clearBackendOverride(key);
	values = { ...values, [key]: "" };
	invalid = { ...invalid, [key]: false };
}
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

<div class="divider"></div>

<div class="text-90">
	<h3 class="debug-group">{ct("debugBackendTitle", $language)}</h3>
	<p class="debug-desc text-50">{ct("debugBackendDesc", $language)}</p>
	{#each fields as field (field.key)}
		<Row
			label={ct(field.labelKey, $language)}
			desc={ct(field.descKey, $language)}
			forId={`debug-backend-${field.key}`}
		>
			<div class="backend-control">
				<div class="backend-input-row">
					<input
						id={`debug-backend-${field.key}`}
						class="btn-regular backend-input"
						class:invalid={invalid[field.key]}
						type="url"
						inputmode="url"
						autocomplete="off"
						spellcheck="false"
						placeholder={ct("debugBackendPlaceholder", $language)}
						bind:value={values[field.key]}
						oninput={(e) => handleInput(field.key, e.currentTarget.value)}
						onchange={(e) => applyValue(field.key, e.currentTarget.value)}
					/>
					{#if values[field.key]}
						<button
							type="button"
							class="btn-regular backend-reset"
							onclick={() => resetValue(field.key)}
						>
							{ct("debugBackendReset", $language)}
						</button>
					{/if}
				</div>
				{#if invalid[field.key]}
					<p class="backend-error" role="alert">
						{ct("debugBackendInvalid", $language)}
					</p>
				{/if}
			</div>
		</Row>
	{/each}
</div>

<style>
	.debug-group {
		margin: 0 0 0.5rem;
		font-size: 0.9rem;
		font-weight: 700;
		opacity: 0.75;
	}
	.debug-desc {
		margin: -0.25rem 0 0.35rem;
		font-size: 0.8rem;
		line-height: 1.55;
	}
	.divider {
		height: 1px;
		margin: 1.25rem 0;
		background: var(--line-divider);
	}
	.backend-control {
		display: flex;
		flex-direction: column;
		align-items: flex-end;
		gap: 0.3rem;
		width: 18rem;
		max-width: 100%;
	}
	.backend-input-row {
		display: flex;
		align-items: center;
		gap: 0.4rem;
		width: 100%;
	}
	.backend-input {
		flex: 1 1 auto;
		min-width: 0;
		padding: 0.45rem 0.65rem;
		border-radius: 0.5rem;
		font-size: 0.78rem;
		font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
		text-align: left;
		outline: none;
	}
	.backend-input:focus {
		box-shadow: 0 0 0 2px var(--primary);
	}
	.backend-input.invalid {
		box-shadow: 0 0 0 2px #e5484d;
	}
	.backend-reset {
		flex: 0 0 auto;
		padding: 0.45rem 0.6rem;
		border-radius: 0.5rem;
		font-size: 0.72rem;
		font-weight: 600;
		white-space: nowrap;
	}
	.backend-error {
		margin: 0;
		font-size: 0.7rem;
		line-height: 1.4;
		text-align: right;
		word-break: break-all;
	}
	.backend-error {
		color: #e5484d;
	}
	@media (max-width: 640px) {
		.backend-control {
			width: 100%;
			align-items: flex-start;
		}
		.backend-error {
			text-align: left;
		}
	}
</style>
