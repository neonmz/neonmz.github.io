<script lang="ts">
import { AUTO_MODE, DARK_MODE, LIGHT_MODE } from "@constants/constants.ts";
import I18nKey from "@i18n/i18nKey";
// @ts-expect-error virtual module
import 'virtual:iconify-bundle';
import Icon from "@iconify/svelte";
import { applyThemeToDocument } from "@utils/setting-utils.ts";
import { prefs, updatePrefs } from "@utils/prefs";
import { onMount } from "svelte";
import type { LIGHT_DARK_MODE } from "@/types/config.ts";
import { language, translate } from "@/i18n/client";

const seq: LIGHT_DARK_MODE[] = [LIGHT_MODE, DARK_MODE, AUTO_MODE];

onMount(() => {
	const darkModePreference = window.matchMedia("(prefers-color-scheme: dark)");
	const changeThemeWhenSchemeChanged: Parameters<
		typeof darkModePreference.addEventListener<"change">
	>[1] = (_e) => {
		applyThemeToDocument($prefs.theme);
	};
	darkModePreference.addEventListener("change", changeThemeWhenSchemeChanged);
	const handlePointerDown = (event: PointerEvent) => {
		const target = event.target;
		if (!(target instanceof Node)) return;
		const wrapper = document.querySelector("#light-dark-switch-wrapper");
		if (!wrapper?.contains(target)) {
			hidePanel();
		}
	};
	document.addEventListener("pointerdown", handlePointerDown);
	return () => {
		darkModePreference.removeEventListener(
			"change",
			changeThemeWhenSchemeChanged,
		);
		document.removeEventListener("pointerdown", handlePointerDown);
	};
});

function switchScheme(newMode: LIGHT_DARK_MODE) {
	updatePrefs({ theme: newMode });
}

function toggleScheme() {
	let i = 0;
	for (; i < seq.length; i++) {
		if (seq[i] === $prefs.theme) {
			break;
		}
	}
	switchScheme(seq[(i + 1) % seq.length]);
}

function getPanel(): Element | null {
	return document.querySelector("#light-dark-panel");
}

function showPanel() {
	const panel = getPanel();
	panel?.classList.remove("float-panel-closed");
}

function hidePanel() {
	const panel = getPanel();
	panel?.classList.add("float-panel-closed");
}

function togglePanel() {
	const panel = getPanel();
	if (!panel) return;
	panel.classList.toggle("float-panel-closed");
}
</script>

<!-- z-50 make the panel higher than other float panels -->
<div id="light-dark-switch-wrapper" class="relative z-50" role="menu" tabindex="-1">
    <button aria-label={translate(I18nKey.systemMode, $language)} data-i18n-aria-key={I18nKey.systemMode} role="menuitem" class="relative btn-plain scale-animation rounded-lg h-11 w-11 active:scale-90" id="scheme-switch" onclick={togglePanel}>
        <div class="absolute" class:opacity-0={$prefs.theme !== LIGHT_MODE}>
            <Icon icon="material-symbols:wb-sunny-outline-rounded" class="text-[1.25rem]"></Icon>
        </div>
        <div class="absolute" class:opacity-0={$prefs.theme !== DARK_MODE}>
            <Icon icon="material-symbols:dark-mode-outline-rounded" class="text-[1.25rem]"></Icon>
        </div>
        <div class="absolute" class:opacity-0={$prefs.theme !== AUTO_MODE}>
            <Icon icon="material-symbols:radio-button-partial-outline" class="text-[1.25rem]"></Icon>
        </div>
    </button>

    <div id="light-dark-panel" class="absolute transition float-panel-closed top-11 -right-2 pt-5" >
        <div class="card-base float-panel p-2">
            <button class="flex transition whitespace-nowrap items-center !justify-start w-full btn-plain scale-animation rounded-lg h-9 px-3 font-medium active:scale-95 mb-0.5"
                    class:current-theme-btn={$prefs.theme === LIGHT_MODE}
                    onclick={() => switchScheme(LIGHT_MODE)}
            >
                <Icon icon="material-symbols:wb-sunny-outline-rounded" class="text-[1.25rem] mr-3"></Icon>
                {translate(I18nKey.lightMode, $language)}
            </button>
            <button class="flex transition whitespace-nowrap items-center !justify-start w-full btn-plain scale-animation rounded-lg h-9 px-3 font-medium active:scale-95 mb-0.5"
                    class:current-theme-btn={$prefs.theme === DARK_MODE}
                    onclick={() => switchScheme(DARK_MODE)}
            >
                <Icon icon="material-symbols:dark-mode-outline-rounded" class="text-[1.25rem] mr-3"></Icon>
                {translate(I18nKey.darkMode, $language)}
            </button>
            <button class="flex transition whitespace-nowrap items-center !justify-start w-full btn-plain scale-animation rounded-lg h-9 px-3 font-medium active:scale-95"
                    class:current-theme-btn={$prefs.theme === AUTO_MODE}
                    onclick={() => switchScheme(AUTO_MODE)}
            >
                <Icon icon="material-symbols:radio-button-partial-outline" class="text-[1.25rem] mr-3"></Icon>
                {translate(I18nKey.systemMode, $language)}
            </button>
        </div>
    </div>
</div>
