<script lang="ts">
import TkComments from "./TkComments.svelte";
import type { CommentDto } from "./types";
import { call, getResponse } from "./utils/api";
import { at } from "@/i18n/account";
import { language } from "@/i18n/client";
import { authReady, user } from "@/utils/auth";

/** 构建期预定义评论（SSR 首屏即可见） */
export let presetComments: CommentDto[] = [];
/** 首屏评论区语言（SSR 与早期水合使用，避免语言过滤闪烁） */
export let initialLang = "";

let mergeCheckedFor = "";

/** 登录后询问是否把本浏览器匿名 session 下的评论合并到当前账号（显式确认、幂等）。 */
async function maybeMergeAnonymous(accountId: string): Promise<void> {
	if (mergeCheckedFor === accountId) return;
	mergeCheckedFor = accountId;
	let anonymousUid = "";
	try {
		anonymousUid = localStorage.getItem("twikoo-access-token") ?? "";
	} catch {
		return;
	}
	if (!/^[0-9a-f]{32}$/.test(anonymousUid)) return;
	try {
		const dry = getResponse(
			await call(null, "COMMENT_CLAIM_ANONYMOUS", {
				accessToken: anonymousUid,
				dryRun: true,
			}),
		) as { count?: unknown };
		const count = Number(dry.count) || 0;
		if (count <= 0) return;
		const message = at("twMergeConfirm", $language).replace(
			"{n}",
			String(count),
		);
		if (!confirm(message)) {
			mergeCheckedFor = "";
			return;
		}
		const result = getResponse(
			await call(null, "COMMENT_CLAIM_ANONYMOUS", {
				accessToken: anonymousUid,
			}),
		) as { count?: unknown };
		const merged = Number(result.count) || 0;
		alert(at("twMergeDone", $language).replace("{n}", String(merged)));
	} catch (e) {
		// 未登录 / 令牌不可用 / 网络失败均不阻塞评论区
		console.warn("合并匿名评论失败：", e);
	}
}

$: if ($authReady && $user) void maybeMergeAnonymous($user.id);
</script>

<div class="twikoo">
	<TkComments {presetComments} {initialLang} />
</div>
