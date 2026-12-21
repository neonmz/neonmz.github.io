<script lang="ts">
import TkIcon from "./TkIcon.svelte";
import {
	commentLanguage,
	type TranslationKey,
	translate,
} from "./i18n";
import type { TwikooError } from "./utils/api";

/** 统一错误对象 */
export let error: TwikooError;

let expanded = false;

const KIND_TITLES: Record<string, TranslationKey> = {
	NETWORK: "ERROR_NETWORK_TITLE",
	CORS: "ERROR_NETWORK_TITLE",
	TIMEOUT: "ERROR_TIMEOUT_TITLE",
	REJECTED: "ERROR_REJECTED_TITLE",
	NOT_FOUND: "ERROR_NOT_FOUND_TITLE",
	CLIENT_ERROR: "ERROR_CLIENT_TITLE",
	SERVER_ERROR: "ERROR_SERVER_TITLE",
	UNKNOWN: "ERROR_UNKNOWN_TITLE",
};

const KIND_DESCS: Record<string, TranslationKey> = {
	NETWORK: "ERROR_NETWORK_DESC",
	CORS: "ERROR_NETWORK_DESC",
	TIMEOUT: "ERROR_TIMEOUT_DESC",
	REJECTED: "ERROR_REJECTED_DESC",
	NOT_FOUND: "ERROR_NOT_FOUND_DESC",
	CLIENT_ERROR: "ERROR_CLIENT_DESC",
	SERVER_ERROR: "ERROR_SERVER_DESC",
	UNKNOWN: "ERROR_UNKNOWN_DESC",
};

$: kind = error.kind ?? "UNKNOWN";
$: title = translate(KIND_TITLES[kind] ?? "ERROR_GENERIC_TITLE", $commentLanguage);
$: raw = error.rawMessage || error.message;
$: serverText = error.serverReason === true || error.httpStatus != null;
$: message =
	serverText && raw
		? raw.length > 120
			? `${raw.slice(0, 120)}...`
			: raw
		: translate(KIND_DESCS[kind] ?? "ERROR_UNKNOWN_DESC", $commentLanguage);
$: detail = error.rawMessage || "";
$: httpStatus = error.httpStatus;
$: requestId = error.requestId;
</script>

<div class="tk-error" role="alert">
	<span class="tk-error__icon"><TkIcon name="circle-exclamation" /></span>
	<div class="tk-error__body">
		<div class="tk-error__title">{title}</div>
		<div class="tk-error__message">{message}</div>
		<button
			type="button"
			class="tk-error__toggle"
			aria-expanded={expanded}
			onclick={() => (expanded = !expanded)}
		>
			{expanded
				? translate("ERROR_DETAIL_COLLAPSE", $commentLanguage)
				: translate("ERROR_DETAIL_EXPAND", $commentLanguage)}
		</button>
		{#if expanded}
			<div class="tk-error__detail">
				{#if httpStatus != null}
					<div class="tk-error__row">HTTP: {httpStatus}</div>
				{/if}
				{#if requestId}
					<div class="tk-error__row">Request ID: {requestId}</div>
				{/if}
				{#if detail}
					<pre class="tk-error__raw">{detail}</pre>
				{/if}
			</div>
		{/if}
	</div>
</div>

<style>
	.tk-error {
		display: flex;
		align-items: flex-start;
		gap: 0.6rem;
		margin: 0.55rem 0 0.65rem;
		padding: 0.7rem 0.85rem;
		border: 1px solid color-mix(in oklab, #e5484d 32%, transparent);
		border-radius: 0.75rem;
		background: color-mix(in oklab, #e5484d 9%, transparent);
	}
	.tk-error__icon {
		flex: 0 0 auto;
		display: inline-flex;
		margin-top: 0.1rem;
		color: #e5484d;
		font-size: 1.05rem;
	}
	.tk-error__body {
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 0.15rem;
		flex: 1 1 auto;
	}
	.tk-error__title {
		font-size: 0.82rem;
		font-weight: 700;
	}
	.tk-error__message {
		font-size: 0.78rem;
		opacity: 0.85;
		overflow-wrap: anywhere;
	}
	.tk-error__toggle {
		align-self: flex-start;
		margin-top: 0.1rem;
		padding: 0;
		border: 0;
		background: transparent;
		color: var(--primary);
		font-size: 0.72rem;
		font-weight: 600;
	}
	.tk-error__toggle:hover {
		text-decoration: underline;
	}
	.tk-error__detail {
		display: flex;
		flex-direction: column;
		gap: 0.2rem;
		margin-top: 0.25rem;
		font-size: 0.7rem;
		opacity: 0.85;
	}
	.tk-error__raw {
		margin: 0.2rem 0 0;
		padding: 0.45rem 0.55rem;
		max-height: 9rem;
		overflow: auto;
		border-radius: 0.45rem;
		background: var(--codeblock-bg);
		font-family: "JetBrains Mono Variable", ui-monospace, SFMono-Regular, Menlo,
			Monaco, Consolas, "Liberation Mono", "Courier New", monospace;
		font-size: 0.68rem;
		line-height: 1.5;
		white-space: pre-wrap;
		word-break: break-all;
	}
</style>
