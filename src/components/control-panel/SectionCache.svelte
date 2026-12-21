<script lang="ts">
import { ct } from "@/i18n/control";
import { language } from "@/i18n/client";
// @ts-expect-error virtual module
import "virtual:iconify-bundle";
import Icon from "@iconify/svelte";
import {
	clearAll,
	fillMissing,
	getPerf,
	getStatus,
	on,
	precache,
	reloadHeaders,
	reregisterSW,
	syncNow,
} from "@/sw/register";
import { IMAGE_TTL_OPTIONS } from "@/types/prefs";
import { prefs, updatePrefs } from "@utils/prefs";
import { onMount } from "svelte";
import Row from "./Row.svelte";
import Section from "./Section.svelte";
import ThirdPartyAllowlist from "./ThirdPartyAllowlist.svelte";
import Toggle from "./Toggle.svelte";

interface SwStatus {
	manifest?: number;
	cached?: string[];
	online?: boolean;
}

interface SwPerf {
	perf?: {
		requests: number;
		memHit: number;
		cacheHit: number;
		miss: number;
		net: number;
	};
	scheduler?: { queue: number; activeRt: number; activeBg: number };
}

let status: SwStatus | null = null;
let perf: SwPerf | null = null;
let busy = "";
let note = "";

$: ttlList = IMAGE_TTL_OPTIONS.includes($prefs.imageCacheMinutes)
	? IMAGE_TTL_OPTIONS
	: [$prefs.imageCacheMinutes, ...IMAGE_TTL_OPTIONS];

$: requests = perf?.perf?.requests ?? 0;
$: hits = (perf?.perf?.memHit ?? 0) + (perf?.perf?.cacheHit ?? 0);
$: hitRate = requests > 0 ? `${Math.round((hits / requests) * 100)}%` : "—";
$: queue = perf?.scheduler
	? `${perf.scheduler.queue} · ${perf.scheduler.activeRt}/${perf.scheduler.activeBg}`
	: "—";

function ttlLabel(minutes: number): string {
	if (minutes % 1440 === 0)
		return `${minutes / 1440} ${ct("unitDay", $language)}`;
	if (minutes % 60 === 0) return `${minutes / 60} ${ct("unitHour", $language)}`;
	return `${minutes} ${ct("unitMinute", $language)}`;
}

type Action = "check" | "precache" | "fill" | "headers" | "clear" | "reregister";

async function run(action: Action): Promise<void> {
	if (action === "clear" && !window.confirm(ct("clearConfirm", $language))) {
		return;
	}
	if (
		action === "reregister" &&
		!window.confirm(ct("reregisterConfirm", $language))
	) {
		return;
	}
	busy = action;
	note = "";
	try {
		switch (action) {
			case "check":
				syncNow("background");
				break;
			case "precache":
				precache();
				break;
			case "fill":
				fillMissing();
				break;
			case "headers":
				reloadHeaders();
				break;
			case "clear":
				clearAll();
				break;
			case "reregister": {
				const ok = await reregisterSW();
				if (!ok) {
					note = ct("actionFailed", $language);
					busy = "";
					return;
				}
				// 注销后当前页面仍由旧实例控制，刷新一次让新实例接管
				window.setTimeout(() => window.location.reload(), 600);
				return;
			}
		}
	} catch {
		note = ct("actionFailed", $language);
		busy = "";
		return;
	}
	const delay = action === "clear" ? 3200 : 1600;
	window.setTimeout(() => {
		if (busy !== action) return;
		busy = "";
		note = ct("actionDone", $language);
		getStatus();
		getPerf();
	}, delay);
}

onMount(() => {
	const offStatus = on("status", (payload) => {
		status = payload as unknown as SwStatus;
	});
	const offPerf = on("perf", (payload) => {
		perf = payload as unknown as SwPerf;
	});
	getStatus();
	getPerf();
	return () => {
		offStatus();
		offPerf();
	};
});
</script>

<Section title={ct("cacheTitle", $language)} desc={ct("cacheDesc", $language)}>
	<div class="text-90">
		<Row
			label={ct("prefetchOnInstall", $language)}
			desc={ct("prefetchOnInstallDesc", $language)}
		>
			<Toggle
				checked={$prefs.prefetchOnInstall}
				label={ct("prefetchOnInstall", $language)}
				onchange={(v) => updatePrefs({ prefetchOnInstall: v })}
			/>
		</Row>
		<Row
			label={ct("groupPrefetch", $language)}
			desc={ct("groupPrefetchDesc", $language)}
		>
			<Toggle
				checked={$prefs.groupPrefetch}
				label={ct("groupPrefetch", $language)}
				onchange={(v) => updatePrefs({ groupPrefetch: v })}
			/>
		</Row>
		<Row
			label={ct("backgroundSync", $language)}
			desc={ct("backgroundSyncDesc", $language)}
		>
			<Toggle
				checked={$prefs.backgroundSync}
				label={ct("backgroundSync", $language)}
				onchange={(v) => updatePrefs({ backgroundSync: v })}
			/>
		</Row>
		<Row
			label={ct("memoryCache", $language)}
			desc={ct("memoryCacheDesc", $language)}
		>
			<Toggle
				checked={$prefs.memoryCache}
				label={ct("memoryCache", $language)}
				onchange={(v) => updatePrefs({ memoryCache: v })}
			/>
		</Row>
		<Row
			label={ct("outsideManifest", $language)}
			desc={ct("outsideManifestDesc", $language)}
		>
			<Toggle
				checked={$prefs.cacheOutsideManifest}
				label={ct("outsideManifest", $language)}
				onchange={(v) => updatePrefs({ cacheOutsideManifest: v })}
			/>
		</Row>
		<Row label={ct("imageTtl", $language)} desc={ct("imageTtlDesc", $language)}>
			<select
				class="h-9 rounded-lg px-2 text-sm font-medium bg-[var(--btn-regular-bg)] text-[var(--btn-content)] outline-none cursor-pointer"
				aria-label={ct("imageTtl", $language)}
				value={$prefs.imageCacheMinutes}
				onchange={(e) =>
					updatePrefs({ imageCacheMinutes: Number(e.currentTarget.value) })}
			>
				{#each ttlList as minutes}
					<option value={minutes}>{ttlLabel(minutes)}</option>
				{/each}
			</select>
		</Row>
		<Row
			label={ct("imageRefresh", $language)}
			desc={ct("imageRefreshDesc", $language)}
		>
			<Toggle
				checked={$prefs.imageBackgroundRefresh}
				label={ct("imageRefresh", $language)}
				onchange={(v) => updatePrefs({ imageBackgroundRefresh: v })}
			/>
		</Row>
		<Row
			label={ct("offlineFallback", $language)}
			desc={ct("offlineFallbackDesc", $language)}
		>
			<Toggle
				checked={$prefs.offlineFallback}
				label={ct("offlineFallback", $language)}
				onchange={(v) => updatePrefs({ offlineFallback: v })}
			/>
		</Row>
		<Row
			label={ct("blockThirdParty", $language)}
			desc={ct("blockThirdPartyDesc", $language)}
		>
			<Toggle
				checked={$prefs.blockThirdParty}
				label={ct("blockThirdParty", $language)}
				onchange={(v) => updatePrefs({ blockThirdParty: v })}
			/>
		</Row>
		{#if $prefs.blockThirdParty}
			<ThirdPartyAllowlist />
		{/if}
	</div>

	<div class="divider"></div>

	<div class="block text-90">
		<h3 class="sub-title">{ct("actionsTitle", $language)}</h3>
		<div class="actions">
			<button
				type="button"
				class="btn-regular h-9 px-3 rounded-lg text-sm font-medium gap-2"
				disabled={busy !== ""}
				onclick={() => void run("check")}
			>
				<Icon icon="material-symbols:sync-rounded" class="text-[1.1rem]" />
				{ct("actionCheck", $language)}
			</button>
			<button
				type="button"
				class="btn-regular h-9 px-3 rounded-lg text-sm font-medium gap-2"
				disabled={busy !== ""}
				onclick={() => void run("precache")}
			>
				<Icon
					icon="material-symbols:cloud-download-outline-rounded"
					class="text-[1.1rem]"
				/>
				{ct("actionPrecache", $language)}
			</button>
			<button
				type="button"
				class="btn-regular h-9 px-3 rounded-lg text-sm font-medium gap-2"
				disabled={busy !== ""}
				onclick={() => void run("fill")}
			>
				<Icon
					icon="material-symbols:playlist-add-check-rounded"
					class="text-[1.1rem]"
				/>
				{ct("actionFill", $language)}
			</button>
			<button
				type="button"
				class="btn-regular h-9 px-3 rounded-lg text-sm font-medium gap-2"
				disabled={busy !== ""}
				onclick={() => void run("headers")}
			>
				<Icon
					icon="material-symbols:shield-outline-rounded"
					class="text-[1.1rem]"
				/>
				{ct("actionHeaders", $language)}
			</button>
			<button
				type="button"
				class="btn-regular danger h-9 px-3 rounded-lg text-sm font-medium gap-2"
				disabled={busy !== ""}
				onclick={() => void run("clear")}
			>
				<Icon
					icon="material-symbols:delete-outline-rounded"
					class="text-[1.1rem]"
				/>
				{ct("actionClear", $language)}
			</button>
			<button
				type="button"
				class="btn-regular danger h-9 px-3 rounded-lg text-sm font-medium gap-2"
				disabled={busy !== ""}
				onclick={() => void run("reregister")}
			>
				<Icon
					icon="material-symbols:restart-alt-rounded"
					class="text-[1.1rem]"
				/>
				{ct("actionReregister", $language)}
			</button>
		</div>
		{#if busy || note}
			<p class="note text-50">
				{busy ? ct("actionRunning", $language) : note}
			</p>
		{/if}
	</div>

	<div class="divider"></div>

	<div class="block text-90">
		<h3 class="sub-title">{ct("statusTitle", $language)}</h3>
		<div class="stats">
			<div class="stat">
				<span class="stat-value">{status?.manifest ?? "—"}</span>
				<span class="stat-label">{ct("statusManifest", $language)}</span>
			</div>
			<div class="stat">
				<span class="stat-value">{status?.cached?.length ?? "—"}</span>
				<span class="stat-label">{ct("statusCached", $language)}</span>
			</div>
			<div class="stat">
				<span class="stat-value">{hitRate}</span>
				<span class="stat-label">{ct("statusHitRate", $language)}</span>
			</div>
			<div class="stat">
				<span class="stat-value">{queue}</span>
				<span class="stat-label">{ct("statusQueue", $language)}</span>
			</div>
			<div class="stat">
				<span class="stat-value">
					{status?.online === false
						? ct("statusOffline", $language)
						: ct("statusOnline", $language)}
				</span>
				<span class="stat-label">{ct("statusNetwork", $language)}</span>
			</div>
			<div class="stat">
				<span class="stat-value">
					{status
						? ct("statusSwActive", $language)
						: ct("statusSwNone", $language)}
				</span>
				<span class="stat-label">{ct("statusSw", $language)}</span>
			</div>
		</div>
	</div>
</Section>

<style>
	.divider {
		height: 1px;
		margin: 1.25rem 0;
		background: var(--line-divider);
	}
	.sub-title {
		margin: 0 0 0.75rem;
		font-size: 0.9rem;
		font-weight: 700;
		opacity: 0.75;
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}
	.danger {
		color: #e5484d;
	}
	.danger:hover {
		background: color-mix(in srgb, #e5484d 14%, var(--btn-regular-bg));
	}
	.note {
		margin: 0.6rem 0 0;
		font-size: 0.8rem;
	}
	.stats {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
		gap: 0.5rem;
	}
	.stat {
		display: flex;
		flex-direction: column;
		gap: 0.15rem;
		padding: 0.6rem 0.7rem;
		border-radius: 0.6rem;
		background: var(--btn-regular-bg);
	}
	.stat-value {
		font-size: 0.95rem;
		font-weight: 700;
		color: var(--btn-content);
	}
	.stat-label {
		font-size: 0.72rem;
		opacity: 0.6;
	}
</style>
