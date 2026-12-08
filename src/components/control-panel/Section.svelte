<script lang="ts">
/** 面板分区：标题 + 说明 + 内容 */
export let title = "";
export let desc = "";
</script>

<section class="cp-section">
	<header class="cp-section-head">
		<h2 class="cp-section-title">{title}</h2>
		{#if desc}
			<p class="cp-section-desc">{desc}</p>
		{/if}
	</header>
	<div class="cp-section-body">
		<slot></slot>
	</div>
</section>

<style>
	.cp-section {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
	}
	.cp-section-title {
		margin: 0;
		font-size: 1.1rem;
		font-weight: 700;
		line-height: 1.3;
	}
	.cp-section-desc {
		margin: 0.35rem 0 0;
		font-size: 0.83rem;
		line-height: 1.55;
		opacity: 0.6;
	}
</style>
