<script lang="ts">
import I18nKey from "@i18n/i18nKey";
// @ts-expect-error virtual module
import 'virtual:iconify-bundle';
import Icon from "@iconify/svelte";
import { onMount } from "svelte";
import { language, translate } from "@/i18n/client";
import {
	applyUpdateAndReload,
	dismissUpdate,
	type UpdateInfo,
	watchForUpdate,
} from "@/sw/update";

let visible = false;
let applying = false;
let current: UpdateInfo | null = null;

onMount(() => {
	// SW 检测到新版本时才出现；同一次更新只提示一次
	return watchForUpdate((info) => {
		current = info;
		applying = false;
		visible = true;
	});
});

function ignore() {
	visible = false;
	if (current) dismissUpdate(current.signature);
}

async function reload() {
	if (applying) return;
	applying = true;
	await applyUpdateAndReload(current?.signature);
}
</script>

{#if visible}
	<div
		class="update-prompt fixed z-40 bottom-4 right-4 left-4 sm:left-auto sm:w-80 max-w-[20rem] ml-auto"
		role="status"
		aria-live="polite"
	>
		<div class="card-base px-3 py-2.5 flex items-start gap-2.5">
			<div
				class="shrink-0 w-7 h-7 rounded-md flex items-center justify-center bg-[var(--btn-regular-bg)] text-[var(--primary)]"
			>
				<Icon icon="material-symbols:system-update-alt-rounded" class="text-[1.05rem]"></Icon>
			</div>

			<div class="flex-1 min-w-0">
				<p class="text-[0.875rem] font-bold text-90 leading-snug">
					{translate(I18nKey.updateAvailable, $language)}
				</p>
				<p class="text-[0.75rem] text-50 leading-snug mt-0.5">
					{translate(I18nKey.updateAvailableDescription, $language)}
				</p>

				<div class="flex items-center gap-1.5 mt-2">
					<button
						class="btn-regular rounded-md h-7 px-2.5 text-[0.75rem] font-bold active:scale-95 disabled:opacity-60 disabled:pointer-events-none"
						onclick={reload}
						disabled={applying}
					>
						{applying
							? translate(I18nKey.updateReloading, $language)
							: translate(I18nKey.updateReload, $language)}
					</button>
					<button
						class="btn-plain rounded-md h-7 px-2.5 text-[0.75rem] active:scale-95"
						onclick={ignore}
					>
						{translate(I18nKey.updateLater, $language)}
					</button>
				</div>
			</div>

			<button
				class="btn-plain shrink-0 w-6 h-6 rounded-md -mt-0.5 -mr-1 active:scale-90"
				aria-label={translate(I18nKey.updateClose, $language)}
				onclick={ignore}
			>
				<Icon icon="material-symbols:close-rounded" class="text-[1rem]"></Icon>
			</button>
		</div>
	</div>
{/if}

<style>
	@keyframes update-prompt-in {
		from {
			opacity: 0;
			transform: translateY(12px);
		}
		to {
			opacity: 1;
			transform: translateY(0);
		}
	}

	.update-prompt {
		animation: update-prompt-in 240ms ease-out;
	}

	@media (prefers-reduced-motion: reduce) {
		.update-prompt {
			animation: none;
		}
	}
</style>
