<script lang="ts">
/** 开关控件：原生 button + role=switch，键盘可用 */
export let checked = false;
export let label = "";
export let disabled = false;
export let onchange: (value: boolean) => void = () => {};
</script>

<button
	type="button"
	role="switch"
	aria-checked={checked}
	aria-label={label}
	{disabled}
	class="cp-toggle"
	class:on={checked}
	onclick={() => onchange(!checked)}
>
	<span class="cp-toggle-knob"></span>
</button>

<style>
	.cp-toggle {
		position: relative;
		flex: 0 0 auto;
		width: 2.75rem;
		height: 1.5rem;
		border-radius: 9999px;
		background: var(--btn-regular-bg);
		transition: background 0.2s ease;
	}
	.cp-toggle:hover {
		background: var(--btn-regular-bg-hover);
	}
	.cp-toggle.on {
		background: var(--primary);
	}
	.cp-toggle:disabled {
		opacity: 0.45;
		cursor: not-allowed;
	}
	.cp-toggle:focus-visible {
		outline: 2px solid var(--primary);
		outline-offset: 2px;
	}
	.cp-toggle-knob {
		position: absolute;
		top: 0.2rem;
		left: 0.2rem;
		width: 1.1rem;
		height: 1.1rem;
		border-radius: 9999px;
		background: #fff;
		box-shadow: 0 1px 3px rgba(0, 0, 0, 0.25);
		transition: transform 0.2s ease;
	}
	.cp-toggle.on .cp-toggle-knob {
		transform: translateX(1.25rem);
	}
</style>
