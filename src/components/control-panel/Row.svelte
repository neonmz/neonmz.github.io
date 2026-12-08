<script lang="ts">
/** 控制面板的一行：左侧说明，右侧控件 */
export let label = "";
export let desc = "";
export let forId: string | undefined = undefined;
</script>

<div class="cp-row">
	<div class="cp-row-text">
		<label class="cp-row-label" for={forId}>{label}</label>
		{#if desc}
			<p class="cp-row-desc">{desc}</p>
		{/if}
	</div>
	<div class="cp-row-control">
		<slot></slot>
	</div>
</div>

<style>
	.cp-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1.25rem;
		padding: 0.8rem 0;
		border-bottom: 1px dashed var(--line-divider);
	}
	.cp-row:last-child {
		border-bottom: none;
		padding-bottom: 0;
	}
	.cp-row:first-child {
		padding-top: 0;
	}
	.cp-row-text {
		min-width: 0;
	}
	.cp-row-label {
		display: block;
		font-size: 0.95rem;
		font-weight: 600;
		line-height: 1.4;
	}
	.cp-row-desc {
		margin: 0.25rem 0 0;
		font-size: 0.8rem;
		line-height: 1.5;
		opacity: 0.6;
	}
	.cp-row-control {
		display: flex;
		flex: 0 0 auto;
		align-items: center;
		gap: 0.5rem;
	}
	@media (max-width: 640px) {
		.cp-row {
			flex-direction: column;
			align-items: flex-start;
			gap: 0.5rem;
		}
		.cp-row-control {
			width: 100%;
		}
	}
</style>
