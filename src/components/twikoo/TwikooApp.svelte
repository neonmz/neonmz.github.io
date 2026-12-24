<script lang="ts">
import TkComments from "./TkComments.svelte";
import type { CommentDto } from "./types";

/** 构建期预定义评论（SSR 首屏即可见） */
export let presetComments: CommentDto[] = [];
/** 首屏评论区语言（SSR 与早期水合使用，避免语言过滤闪烁） */
export let initialLang = "";
</script>

<div class="twikoo">
	<TkComments {presetComments} {initialLang} />
</div>
