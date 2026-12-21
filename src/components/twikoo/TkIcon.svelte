<script lang="ts">
import { ICONS } from "./icons";

/** 图标名（icons.ts 注册表键名） */
export let name: string;

$: svg = ICONS[name] ?? "";
</script>

<span class="tk-icon" aria-hidden="true">{@html svg}</span>

<style>
	.tk-icon {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		line-height: 0;
		vertical-align: middle;
	}
	.tk-icon :global(svg) {
		display: block;
		width: 1em;
		height: 1em;
		fill: currentColor;
	}
</style>
