<script lang="ts">
import { at } from "@/i18n/account";
import { language } from "@/i18n/client";
import {
	fetchTwikooCounterStats,
	fetchTwikooCounters,
	type TwikooCounterItem,
} from "@/utils/twikoo-admin";
import { onMount } from "svelte";

let loading = true;
let error = "";
let siteTotal = 0;
let homeViews = 0;
let counters: TwikooCounterItem[] = [];
let countersAvailable = false;
let countersError = "";

let queryPath = "/";
let queryLoading = false;
let queryError = "";
let queryResult: {
	url: string;
	title?: string;
	time: number;
	site: number;
} | null = null;

let filter = "";

let filteredCounters: TwikooCounterItem[] = [];
let totalPageViews = 0;

$: filteredCounters = filterCounters(counters, filter);
$: totalPageViews = counters.reduce((sum, item) => sum + item.time, 0);

function filterCounters(list: TwikooCounterItem[], text: string): TwikooCounterItem[] {
	const keyword = text.trim().toLowerCase();
	if (!keyword) return list;
	return list.filter(
		(item) =>
			item.url.toLowerCase().includes(keyword) ||
			(item.title ?? "").toLowerCase().includes(keyword),
	);
}

function errMessage(e: unknown): string {
	return e instanceof Error ? e.message : String(e);
}

function formatTime(value?: number): string {
	if (!value) return "";
	try {
		return new Date(value).toLocaleString();
	} catch {
		return "";
	}
}

async function load(): Promise<void> {
	loading = true;
	error = "";
	countersError = "";
	try {
		const stats = await fetchTwikooCounterStats("/");
		siteTotal = stats.site;
		homeViews = stats.time;
	} catch (e) {
		error = errMessage(e);
	}
	try {
		counters = await fetchTwikooCounters();
		countersAvailable = true;
		counters.sort((a, b) => b.time - a.time);
	} catch (e) {
		countersAvailable = false;
		countersError = errMessage(e);
	}
	loading = false;
}

async function query(): Promise<void> {
	if (queryLoading) return;
	const path = queryPath.trim() || "/";
	queryLoading = true;
	queryError = "";
	queryResult = null;
	try {
		const stats = await fetchTwikooCounterStats(path);
		queryResult = {
			url: typeof stats.data?.url === "string" ? stats.data.url : path,
			title: typeof stats.data?.title === "string" ? stats.data.title : undefined,
			time: stats.time,
			site: stats.site,
		};
	} catch (e) {
		queryError = errMessage(e);
	} finally {
		queryLoading = false;
	}
}

onMount(() => {
	void load();
});
</script>

<div class="visit-stats">
	{#if loading}
		<p class="text-50 stats-note">{at("loading", $language)}</p>
	{:else}
		{#if error}
			<p class="stats-error" role="alert">{at("statsLoadFailed", $language)} {error}</p>
		{/if}

		<div class="stats-grid">
			<div class="stats-tile">
				<span class="text-50 stats-label">{at("statsSiteTotal", $language)}</span>
				<span class="stats-value text-90">{siteTotal.toLocaleString()}</span>
			</div>
			<div class="stats-tile">
				<span class="text-50 stats-label">{at("statsHomeViews", $language)}</span>
				<span class="stats-value text-90">{homeViews.toLocaleString()}</span>
			</div>
			<div class="stats-tile">
				<span class="text-50 stats-label">{at("statsPages", $language)}</span>
				<span class="stats-value text-90">
					{countersAvailable ? counters.length.toLocaleString() : "—"}
				</span>
				{#if countersAvailable}
					<span class="text-50 stats-sub">
						{at("statsColViews", $language)}: {totalPageViews.toLocaleString()}
					</span>
				{/if}
			</div>
		</div>

		<section class="stats-section">
			<h3 class="stats-title text-90">{at("statsQueryTitle", $language)}</h3>
			<form
				class="stats-query"
				onsubmit={(event) => {
					event.preventDefault();
					void query();
				}}
			>
				<input
					class="btn-regular stats-input"
					type="text"
					bind:value={queryPath}
					placeholder={at("statsQueryPlaceholder", $language)}
				/>
				<button
					class="btn-regular stats-btn stats-primary"
					type="submit"
					disabled={queryLoading}
				>
					{queryLoading ? "…" : at("statsQuery", $language)}
				</button>
			</form>
			{#if queryError}
				<p class="stats-error" role="alert">{queryError}</p>
			{/if}
			{#if queryResult}
				<div class="stats-result">
					<div class="stats-result-main">
						<code class="text-75">{queryResult.url}</code>
						{#if queryResult.title}
							<span class="text-50 stats-result-title">{queryResult.title}</span>
						{/if}
					</div>
					<div class="stats-result-value text-90">
						<span class="text-50">{at("statsQueryResult", $language)}</span>
						<strong>{queryResult.time.toLocaleString()}</strong>
					</div>
				</div>
			{/if}
		</section>

		<section class="stats-section">
			<div class="stats-section-head">
				<h3 class="stats-title text-90">{at("statsListTitle", $language)}</h3>
				{#if countersAvailable && counters.length > 0}
					<input
						class="btn-regular stats-filter"
						type="text"
						bind:value={filter}
						placeholder={at("statsAllPages", $language)}
					/>
				{/if}
			</div>
			{#if !countersAvailable}
				<p class="text-50 stats-note">
					{at("statsListUnavailable", $language)}
					{#if countersError}<span class="stats-error-inline">({countersError})</span>{/if}
				</p>
			{:else if counters.length === 0}
				<p class="text-50 stats-note">{at("statsListEmpty", $language)}</p>
			{:else if filteredCounters.length === 0}
				<p class="text-50 stats-note">{at("statsListEmpty", $language)}</p>
			{:else}
				<div class="stats-table">
					<div class="stats-row stats-row-head text-50">
						<span>{at("statsColPage", $language)}</span>
						<span>{at("statsColViews", $language)}</span>
						<span>{at("statsUpdated", $language)}</span>
					</div>
					{#each filteredCounters as item (item.url)}
						<div class="stats-row">
							<div class="stats-page">
								<span class="stats-page-title text-90">{item.title || item.url}</span>
								<code class="text-50 stats-page-url">{item.url}</code>
							</div>
							<span class="stats-count text-90">{item.time.toLocaleString()}</span>
							<span class="text-50 stats-updated">{formatTime(item.updated)}</span>
						</div>
					{/each}
				</div>
			{/if}
		</section>
	{/if}
</div>

<style>
	.visit-stats {
		display: flex;
		flex-direction: column;
		gap: 1.25rem;
	}
	.stats-note {
		margin: 0;
		font-size: 0.82rem;
		line-height: 1.6;
	}
	.stats-error {
		margin: 0;
		font-size: 0.8rem;
		color: #e5484d;
	}
	.stats-error-inline {
		margin-left: 0.35rem;
	}
	.stats-grid {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 0.75rem;
	}
	.stats-tile {
		display: flex;
		flex-direction: column;
		gap: 0.3rem;
		padding: 0.85rem 1rem;
		border: 1px solid var(--line-divider);
		border-radius: 0.7rem;
	}
	.stats-label {
		font-size: 0.75rem;
	}
	.stats-value {
		font-size: 1.5rem;
		font-weight: 700;
		line-height: 1.2;
		font-variant-numeric: tabular-nums;
	}
	.stats-sub {
		font-size: 0.72rem;
	}
	.stats-section {
		display: flex;
		flex-direction: column;
		gap: 0.6rem;
		padding-top: 1rem;
		border-top: 1px solid var(--line-divider);
	}
	.stats-title {
		margin: 0;
		font-size: 0.92rem;
		font-weight: 700;
	}
	.stats-section-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		flex-wrap: wrap;
	}
	.stats-query {
		display: flex;
		gap: 0.5rem;
		flex-wrap: wrap;
	}
	.stats-input {
		flex: 1 1 16rem;
		min-width: 10rem;
		padding: 0.45rem 0.7rem;
		border-radius: 0.5rem;
		font-size: 0.82rem;
		text-align: left;
		outline: none;
	}
	.stats-input:focus {
		box-shadow: 0 0 0 2px var(--primary);
	}
	.stats-btn {
		padding: 0.45rem 0.85rem;
		border-radius: 0.5rem;
		font-size: 0.82rem;
		font-weight: 600;
	}
	.stats-primary {
		background: var(--primary);
		color: #fff;
	}
	.stats-filter {
		padding: 0.35rem 0.6rem;
		border-radius: 0.5rem;
		font-size: 0.78rem;
		outline: none;
		min-width: 10rem;
	}
	.stats-result {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
		flex-wrap: wrap;
		padding: 0.7rem 0.85rem;
		border-radius: 0.6rem;
		border: 1px solid var(--line-divider);
	}
	.stats-result-main {
		display: flex;
		flex-direction: column;
		gap: 0.15rem;
		min-width: 0;
	}
	.stats-result-main code {
		font-size: 0.8rem;
		word-break: break-all;
	}
	.stats-result-title {
		font-size: 0.75rem;
	}
	.stats-result-value {
		display: flex;
		align-items: baseline;
		gap: 0.5rem;
		font-size: 0.78rem;
	}
	.stats-result-value strong {
		font-size: 1.15rem;
		font-variant-numeric: tabular-nums;
	}
	.stats-table {
		display: flex;
		flex-direction: column;
	}
	.stats-row {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 6rem 10rem;
		align-items: center;
		gap: 0.75rem;
		padding: 0.6rem 0;
		border-bottom: 1px dashed var(--line-divider);
	}
	.stats-row:last-child {
		border-bottom: none;
	}
	.stats-row-head {
		font-size: 0.72rem;
		padding-top: 0;
	}
	.stats-page {
		display: flex;
		flex-direction: column;
		gap: 0.15rem;
		min-width: 0;
	}
	.stats-page-title {
		font-size: 0.84rem;
		font-weight: 600;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.stats-page-url {
		font-size: 0.72rem;
		word-break: break-all;
	}
	.stats-count {
		font-size: 0.88rem;
		font-weight: 700;
		font-variant-numeric: tabular-nums;
		text-align: right;
	}
	.stats-updated {
		font-size: 0.74rem;
		text-align: right;
	}
	@media (max-width: 760px) {
		.stats-grid {
			grid-template-columns: minmax(0, 1fr);
		}
		.stats-row {
			grid-template-columns: minmax(0, 1fr) auto;
		}
		.stats-row-head span:last-child,
		.stats-updated {
			display: none;
		}
	}
</style>
