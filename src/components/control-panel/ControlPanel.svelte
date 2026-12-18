<script lang="ts">
import { ct, type ControlKey } from "@/i18n/control";
import { language } from "@/i18n/client";
// @ts-expect-error virtual module
import "virtual:iconify-bundle";
import Icon from "@iconify/svelte";
import { initPrefs, prefs } from "@utils/prefs";
import { onMount } from "svelte";
import SectionAdvanced from "./SectionAdvanced.svelte";
import SectionAppearance from "./SectionAppearance.svelte";
import SectionCache from "./SectionCache.svelte";
import SectionDebug from "./SectionDebug.svelte";
import SectionLanguage from "./SectionLanguage.svelte";

type TabId = "cache" | "debug" | "appearance" | "language" | "advanced";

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
		id: "debug",
		key: "tabDebug",
		icon: "material-symbols:bug-report-outline-rounded",
	},
	{
		id: "advanced",
		key: "tabAdvanced",
		icon: "material-symbols:tune-rounded",
	},
];

let tab: TabId = "appearance";

/** 需要额外设置才在侧栏露出按钮的页；hash 直达不受此限制 */
const extraTabIds: ReadonlySet<TabId> = new Set<TabId>(["cache", "debug"]);
$: visibleTabs = tabs.filter(
	(item) => $prefs.showExtraPages || !extraTabIds.has(item.id),
);

/** URL hash 前缀：深链形式 /control#panel-language（加前缀避免与页内锚点冲突） */
const HASH_PREFIX: string = "#panel-";

/** 从当前 URL hash 解析出标签页 id；按完整清单校验，隐藏的页也能直达 */
function tabFromHash(): TabId | null {
	const h = window.location.hash;
	if (!h.startsWith(HASH_PREFIX)) return null;
	const id = h.slice(HASH_PREFIX.length) as TabId;
	return tabs.some((t) => t.id === id) ? id : null;
}

/**
 * 用 history.replaceState 写 hash：不产生历史记录、不滚动、不触发
 * hashchange / popstate，因此不会惊动 swup 的导航处理。
 */
function setTabHash(id: TabId): void {
	try {
		history.replaceState(null, "", `${HASH_PREFIX}${id}`);
	} catch {
		/* 沙箱化 iframe 等环境下 replaceState 可能抛错，切换本身不受影响 */
	}
}

function switchTab(id: TabId): void {
	tab = id;
	setTabHash(id);
}

onMount(() => {
	// 面板可能先于 Layout 的 init 挂载：这里再读一次，保证 store 与存储一致
	initPrefs();
	// 深链：加载时带 #panel-xxx 则直接切到该标签页
	const fromHash = tabFromHash();
	if (fromHash && fromHash !== tab) tab = fromHash;
	// 手动改 URL hash 时同步切换；replaceState 不触发 hashchange，不会成环
	const onHashChange = (): void => {
		const id = tabFromHash();
		if (id && id !== tab) tab = id;
	};
	window.addEventListener("hashchange", onHashChange);
	return (): void => {
		window.removeEventListener("hashchange", onHashChange);
	};
});
</script>

<div class="cp">
	<nav class="cp-tabs card-base" role="tablist" aria-label={ct("title", $language)}>
		{#each visibleTabs as item}
			<button
				type="button"
				role="tab"
				aria-selected={tab === item.id}
				class="cp-tab"
				class:active={tab === item.id}
				onclick={() => switchTab(item.id)}
			>
				<Icon icon={item.icon} class="text-[1.15rem] cp-tab-icon" />
				<span>{ct(item.key, $language)}</span>
			</button>
		{/each}
	</nav>

	<div class="cp-body card-base">
		{#if tab === "cache"}
			<SectionCache />
		{:else if tab === "debug"}
			<SectionDebug />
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
