<script lang="ts">
import TkComments from "./TkComments.svelte";
</script>

<div class="twikoo">
	<TkComments />
	<div class="tk-footer">
		Powered by
		<a href="https://twikoo.js.org" target="_blank" rel="noopener noreferrer">Twikoo</a>
	</div>
</div>

<style>
	.tk-footer {
		margin-top: 0.75rem;
		text-align: center;
		font-size: 0.68rem;
		opacity: 0.4;
	}
	.tk-footer a {
		color: inherit;
		text-decoration: underline;
		text-decoration-style: dotted;
		text-underline-offset: 0.18em;
	}
	.tk-footer a:hover {
		color: var(--primary);
		opacity: 1;
	}
</style>
