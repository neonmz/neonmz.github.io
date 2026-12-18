<script lang="ts">
import { ct } from "@/i18n/control";
import { language } from "@/i18n/client";
// @ts-expect-error virtual module
import "virtual:iconify-bundle";
import Icon from "@iconify/svelte";
import { getPerf, getRegistration, getStatus, on } from "@/sw/register";
import { prefs } from "@/utils/prefs";
import { onMount } from "svelte";
import Row from "./Row.svelte";

interface EnvInfo {
	userAgent: string;
	viewport: string;
	dpr: string;
	online: boolean;
}

interface SwInfo {
	supported: boolean;
	scope: string;
	controller: boolean;
	installing: boolean;
	waiting: boolean;
	active: boolean;
}

let env: EnvInfo = {
	userAgent: "—",
	viewport: "—",
	dpr: "—",
	online: true,
};

let sw: SwInfo = {
	supported: false,
	scope: "—",
	controller: false,
	installing: false,
	waiting: false,
	active: false,
};
let status: Record<string, unknown> | null = null;
let perf: Record<string, unknown> | null = null;
let note = "";

$: raw = JSON.stringify(
	{
		environment: {
			...env,
			language: $language,
			theme: $prefs.theme,
		},
		serviceWorker: sw,
		status,
		perf,
	},
	null,
	2,
);

function readSw(): void {
	const supported =
		typeof navigator !== "undefined" && "serviceWorker" in navigator;
	const registration = supported ? getRegistration() : null;
	sw = {
		supported,
		scope: registration?.scope ?? "—",
		controller: supported && !!navigator.serviceWorker.controller,
		installing: !!registration?.installing,
		waiting: !!registration?.waiting,
		active: !!registration?.active,
	};
}

function refresh(): void {
	readSw();
	getStatus();
	getPerf();
}

async function copy(): Promise<void> {
	try {
		await navigator.clipboard.writeText(raw);
		note = ct("copied", $language);
	} catch {
		note = ct("copyFailed", $language);
	}
}

onMount(() => {
	env = {
		userAgent: navigator.userAgent,
		viewport: `${window.innerWidth} × ${window.innerHeight}`,
		dpr: String(window.devicePixelRatio || 1),
		online: navigator.onLine !== false,
	};

	const offStatus = on("status", (payload) => {
		status = payload;
	});
	const offPerf = on("perf", (payload) => {
		perf = payload;
	});
	const offReady = on("ready", () => readSw());
	const hasSw = "serviceWorker" in navigator;
	if (hasSw) navigator.serviceWorker.addEventListener("controllerchange", readSw);
	refresh();

	return () => {
		offStatus();
		offPerf();
		offReady();
		if (hasSw)
			navigator.serviceWorker.removeEventListener("controllerchange", readSw);
	};
});
</script>

<div class="block text-90">
	<h3 class="sub-title">{ct("debugEnvironment", $language)}</h3>
	<Row label={ct("debugUserAgent", $language)}>
		<span class="value mono">{env.userAgent}</span>
	</Row>
	<Row label={ct("debugViewport", $language)}>
		<span class="value">{env.viewport}</span>
	</Row>
	<Row label={ct("debugDpr", $language)}>
		<span class="value">{env.dpr}</span>
	</Row>
	<Row label={ct("debugLanguage", $language)}>
		<span class="value">{$language}</span>
	</Row>
	<Row label={ct("debugTheme", $language)}>
		<span class="value">{$prefs.theme}</span>
	</Row>
	<Row label={ct("statusNetwork", $language)}>
		<span class="value">
			{env.online
				? ct("statusOnline", $language)
				: ct("statusOffline", $language)}
		</span>
	</Row>
</div>

<div class="divider"></div>

<div class="block text-90">
	<h3 class="sub-title">{ct("debugServiceWorker", $language)}</h3>
	<Row label={ct("debugScope", $language)}>
		<span class="value mono">{sw.scope}</span>
	</Row>
	<Row label={ct("debugController", $language)}>
		<span class="value">
			{sw.controller ? ct("debugYes", $language) : ct("debugNo", $language)}
		</span>
	</Row>
	<Row label={ct("debugRegistration", $language)}>
		<span class="value">
			{sw.installing ? ct("debugYes", $language) : ct("debugNo", $language)}
			/
			{sw.waiting ? ct("debugYes", $language) : ct("debugNo", $language)}
			/
			{sw.active ? ct("debugYes", $language) : ct("debugNo", $language)}
		</span>
	</Row>
	{#if !sw.supported}
		<p class="note text-50">{ct("debugNotSupported", $language)}</p>
	{/if}
	<div class="actions">
		<button
			type="button"
			class="btn-regular h-9 px-3 rounded-lg text-sm font-medium gap-2"
			onclick={refresh}
		>
			<Icon icon="material-symbols:refresh-rounded" class="text-[1.05rem]" />
			{ct("debugRefresh", $language)}
		</button>
		<button
			type="button"
			class="btn-regular h-9 px-3 rounded-lg text-sm font-medium gap-2"
			onclick={() => void copy()}
		>
			<Icon
				icon="material-symbols:content-copy-outline-rounded"
				class="text-[1.05rem]"
			/>
			{note || ct("debugCopy", $language)}
		</button>
	</div>
</div>

<div class="divider"></div>

<div class="block text-90">
	<h3 class="sub-title">{ct("debugMagicTitle", $language)}</h3>
	<p class="magic-desc text-50">{ct("debugMagicDesc", $language)}</p>
	<div class="actions">
		<a
			class="btn-regular h-9 px-3 rounded-lg text-sm font-medium gap-2 no-underline"
			href="/_sw/status"
			data-no-swup=""
		>
			<Icon icon="material-symbols:terminal-rounded" class="text-[1.05rem]" />
			{ct("debugMagicStatus", $language)}
		</a>
		<a
			class="btn-regular h-9 px-3 rounded-lg text-sm font-medium gap-2 no-underline"
			href="/_sw/"
			data-no-swup=""
		>
			<Icon icon="material-symbols:open-in-new-rounded" class="text-[1.05rem]" />
			{ct("debugMagicHelp", $language)}
		</a>
	</div>
</div>

<details class="raw">
	<summary class="text-50">{ct("debugRaw", $language)}</summary>
	<pre class="text-75">{raw}</pre>
</details>

<style>
	.divider {
		height: 1px;
		margin: 1.25rem 0;
		background: var(--line-divider);
	}
	.sub-title {
		margin: 0 0 0.5rem;
		font-size: 0.9rem;
		font-weight: 700;
		opacity: 0.75;
	}
	.value {
		font-size: 0.8rem;
		word-break: break-all;
		text-align: right;
	}
	.mono {
		font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		margin-top: 0.75rem;
	}
	.note,
	.magic-desc {
		margin: 0.25rem 0 0;
		font-size: 0.8rem;
	}
	.raw {
		margin-top: 0.75rem;
	}
	.raw summary {
		cursor: pointer;
		font-size: 0.78rem;
		user-select: none;
	}
	.raw pre {
		margin: 0.5rem 0 0;
		padding: 0.75rem;
		max-height: 18rem;
		overflow: auto;
		border-radius: 0.6rem;
		background: var(--codeblock-bg);
		font-size: 0.72rem;
		line-height: 1.5;
	}
	@media (max-width: 640px) {
		.value {
			text-align: left;
		}
	}
</style>
