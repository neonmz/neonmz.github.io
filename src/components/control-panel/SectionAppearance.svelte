<script lang="ts">
import { onMount } from "svelte";
import {
	AUTO_MODE,
	DARK_MODE,
	LIGHT_MODE,
} from "@constants/constants";
import I18nKey from "@i18n/i18nKey";
import { ct } from "@/i18n/control";
import { language, translate } from "@/i18n/client";
// @ts-expect-error virtual module
import "virtual:iconify-bundle";
import Icon from "@iconify/svelte";
import { getDefaultHue } from "@utils/setting-utils";
import { prefs, refreshBackgroundImage, updatePrefs } from "@utils/prefs";
import Row from "./Row.svelte";
import Section from "./Section.svelte";
import Toggle from "./Toggle.svelte";

const defaultHue = getDefaultHue();
const modes = [LIGHT_MODE, DARK_MODE, AUTO_MODE] as const;
const modeIcons: Record<string, string> = {
	[LIGHT_MODE]: "material-symbols:wb-sunny-outline-rounded",
	[DARK_MODE]: "material-symbols:dark-mode-outline-rounded",
	[AUTO_MODE]: "material-symbols:radio-button-partial-outline",
};
// 候选主题以 /mct/themes.json 为准，清单不可用时才用内置的常见主题兜底
let moeThemes: string[] = [
	"gelbooru",
	"moebooru",
	"gelbooru-h",
	"moebooru-h",
	"asoul",
	"nixietube-1",
	"nixietube-2",
];
onMount(() => {
	void (async () => {
		try {
			const res = await fetch("/mct/themes.json");
			if (!res.ok) return;
			const data = (await res.json()) as { themes?: unknown };
			if (!Array.isArray(data.themes)) return;
			const list = data.themes.filter(
				(theme): theme is string => typeof theme === "string" && theme.length > 0,
			);
			if (list.length) moeThemes = list;
		} catch {
			// 清单请求失败时保留内置候选
		}
	})();
});
// 旧配置里可能存着清单已移除的主题；保留它作为可选项，用户才改得回来
$: themeOptions = moeThemes.includes($prefs.moeTheme)
	? moeThemes
	: [$prefs.moeTheme, ...moeThemes];

// 背景图强刷状态：处理中禁用按钮，避免重复点击反复触发 reload
let bgRefreshing = false;
let bgRefreshFailed = false;

async function handleRefreshBackground(): Promise<void> {
	if (bgRefreshing || !$prefs.background) return;
	bgRefreshing = true;
	bgRefreshFailed = false;
	try {
		await refreshBackgroundImage();
		// 成功：refreshBackgroundImage 内部会 reload；保持禁用/处理中直到页面刷新
	} catch {
		bgRefreshFailed = true;
		bgRefreshing = false;
	}
}
</script>

<Section
	title={ct("appearanceTitle", $language)}
	desc={ct("appearanceDesc", $language)}
>
	<div class="text-90">
		<Row label={ct("themeColorLabel", $language)} forId="cp-hue">
			<span class="hue-value">{ $prefs.hue }</span>
			<input
				id="cp-hue"
				type="range"
				min="0"
				max="360"
				step="5"
				value={$prefs.hue}
				aria-label={ct("themeColorLabel", $language)}
				class="range hue-range"
				oninput={(e) => updatePrefs({ hue: Number(e.currentTarget.value) })}
			/>
			<button
				type="button"
				class="btn-regular w-8 h-8 rounded-md"
				aria-label={ct("reset", $language)}
				disabled={$prefs.hue === defaultHue}
				onclick={() => updatePrefs({ hue: defaultHue })}
			>
				<Icon icon="fa6-solid:arrow-rotate-left" class="text-[0.8rem]" />
			</button>
		</Row>

		<Row label={ct("themeMode", $language)}>
			<div class="segmented">
				{#each modes as mode}
					<button
						type="button"
						class="seg-btn"
						class:active={$prefs.theme === mode}
						aria-pressed={$prefs.theme === mode}
						onclick={() => updatePrefs({ theme: mode })}
					>
						<Icon icon={modeIcons[mode]} class="text-[1.05rem]" />
						<span>
							{mode === LIGHT_MODE
								? translate(I18nKey.lightMode, $language)
								: mode === DARK_MODE
									? translate(I18nKey.darkMode, $language)
									: translate(I18nKey.systemMode, $language)}
						</span>
					</button>
				{/each}
			</div>
		</Row>

		<Row label={ct("background", $language)} desc={ct("backgroundDesc", $language)}>
			<Toggle
				checked={$prefs.background}
				label={ct("background", $language)}
				onchange={(v) => updatePrefs({ background: v })}
			/>
			<button
				type="button"
				class="btn-regular h-8 px-2 rounded-md text-xs gap-1 disabled:opacity-40 disabled:cursor-not-allowed"
				aria-label={ct("refreshBackground", $language)}
				disabled={!$prefs.background || bgRefreshing}
				onclick={handleRefreshBackground}
			>
				<span class:animate-spin={bgRefreshing}>
					<Icon icon="fa6-solid:arrow-rotate-left" class="text-[0.75rem]" />
				</span>
				<span>
					{bgRefreshing
						? ct("actionRunning", $language)
						: ct("refreshBackground", $language)}
				</span>
			</button>
		</Row>
		{#if bgRefreshFailed}
			<p class="refresh-note text-50">{ct("actionFailed", $language)}</p>
		{/if}

		<Row
			label={ct("backgroundBlur", $language)}
			desc={ct("backgroundBlurDesc", $language)}
			forId="cp-blur"
		>
			<span class="hue-value">{$prefs.backgroundBlur}px</span>
			<input
				id="cp-blur"
				type="range"
				min="0"
				max="24"
				step="2"
				value={$prefs.backgroundBlur}
				disabled={!$prefs.background}
				aria-label={ct("backgroundBlur", $language)}
				class="range"
				oninput={(e) =>
					updatePrefs({ backgroundBlur: Number(e.currentTarget.value) })}
			/>
		</Row>

		<Row
			label={ct("reduceMotion", $language)}
			desc={ct("reduceMotionDesc", $language)}
		>
			<Toggle
				checked={$prefs.reduceMotion}
				label={ct("reduceMotion", $language)}
				onchange={(v) => updatePrefs({ reduceMotion: v })}
			/>
		</Row>

		<Row label={ct("codeWrap", $language)} desc={ct("codeWrapDesc", $language)}>
			<Toggle
				checked={$prefs.codeWrap}
				label={ct("codeWrap", $language)}
				onchange={(v) => updatePrefs({ codeWrap: v })}
			/>
		</Row>

		<Row
			label={ct("mermaidTransparent", $language)}
			desc={ct("mermaidTransparentDesc", $language)}
		>
			<Toggle
				checked={$prefs.mermaidTransparent}
				label={ct("mermaidTransparent", $language)}
				onchange={(v) => updatePrefs({ mermaidTransparent: v })}
			/>
		</Row>
	</div>

	<div class="divider"></div>

	<div class="block text-90">
		<h3 class="sub-title">{ct("moeTitle", $language)}</h3>
		<Row
			label={ct("moeTheme", $language)}
			desc={ct("moeThemeDesc", $language)}
			forId="cp-moe-theme"
		>
			<select
				id="cp-moe-theme"
				class="h-9 rounded-lg px-2 text-sm font-medium bg-[var(--btn-regular-bg)] text-[var(--btn-content)] outline-none cursor-pointer"
				aria-label={ct("moeTheme", $language)}
				value={$prefs.moeTheme}
				onchange={(e) => updatePrefs({ moeTheme: e.currentTarget.value })}
			>
				{#each themeOptions as theme}
					<option value={theme}>{theme}</option>
				{/each}
			</select>
		</Row>
		<Row
			label={ct("moeHeight", $language)}
			forId="cp-moe-height"
		>
			<span class="hue-value">{$prefs.moeHeight}px</span>
			<input
				id="cp-moe-height"
				type="range"
				min="60"
				max="240"
				step="10"
				value={$prefs.moeHeight}
				aria-label={ct("moeHeight", $language)}
				class="range"
				oninput={(e) =>
					updatePrefs({ moeHeight: Number(e.currentTarget.value) })}
			/>
		</Row>
	</div>
</Section>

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
	.refresh-note {
		margin: -0.35rem 0 0.5rem;
		font-size: 0.78rem;
		color: var(--primary);
	}
	.hue-value {
		min-width: 3.25rem;
		text-align: right;
		font-size: 0.8rem;
		font-variant-numeric: tabular-nums;
		opacity: 0.65;
	}
	.range {
		width: 10rem;
		max-width: 42vw;
		accent-color: var(--primary);
		cursor: pointer;
	}
	.hue-range {
		width: 9rem;
	}
	.range:disabled {
		opacity: 0.4;
		cursor: not-allowed;
	}
	.segmented {
		display: flex;
		gap: 0.25rem;
		padding: 0.2rem;
		border-radius: 0.6rem;
		background: var(--btn-regular-bg);
	}
	.seg-btn {
		display: flex;
		align-items: center;
		gap: 0.3rem;
		padding: 0.3rem 0.6rem;
		border-radius: 0.45rem;
		font-size: 0.78rem;
		font-weight: 600;
		color: var(--btn-content);
		transition: background 0.2s ease;
	}
	.seg-btn.active {
		background: var(--primary);
		color: #fff;
	}
</style>
