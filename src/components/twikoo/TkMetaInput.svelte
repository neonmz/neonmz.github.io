<script lang="ts">
import { onMount } from "svelte";
import {
	commentLanguage,
	type TranslationKey,
	translate,
} from "./i18n";
import type { MetaData, ServerConfig } from "./types";
import { isQQ } from "./utils";
import { call } from "./utils/api";
import { user } from "@/utils/auth";
import { at } from "@/i18n/account";
import { language } from "@/i18n/client";

/** 服务端配置（DISPLAYED_FIELDS / REQUIRED_FIELDS） */
export let config: ServerConfig = {};
/** meta 变更回调（每次输入/校验/保存都会触发） */
export let onmeta: (meta: MetaData, valid: boolean) => void = () => {};

/** 邮箱校验（MDN input[type=email] 规则，与 1.x 同源） */
const MAIL_REGEXP =
	/^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;

type MetaKey = keyof MetaData;

const META_INPUTS: { key: MetaKey; locale: TranslationKey; type: string }[] = [
	{ key: "nick", locale: "META_INPUT_NICK", type: "text" },
	{ key: "mail", locale: "META_INPUT_MAIL", type: "email" },
	{ key: "link", locale: "META_INPUT_LINK", type: "text" },
];

let meta: MetaData = { nick: "", mail: "", link: "" };
let mounted = false;

$: displayedFields = {
	nick: !config.DISPLAYED_FIELDS || config.DISPLAYED_FIELDS.includes("nick"),
	mail: !config.DISPLAYED_FIELDS || config.DISPLAYED_FIELDS.includes("mail"),
	link: !config.DISPLAYED_FIELDS || config.DISPLAYED_FIELDS.includes("link"),
};
$: displayedInputs = $user
	? META_INPUTS.filter((item) => item.key === "link" && displayedFields.link)
	: META_INPUTS.filter((item) => displayedFields[item.key]);
$: requiredFields = {
	nick: config.REQUIRED_FIELDS
		? config.REQUIRED_FIELDS.includes("nick")
		: true,
	mail: config.REQUIRED_FIELDS
		? config.REQUIRED_FIELDS.includes("mail")
		: true,
	link: config.REQUIRED_FIELDS
		? config.REQUIRED_FIELDS.includes("link")
		: false,
};

function checkValid(): boolean {
	if ($user) return !!meta.link || !requiredFields.link;
	const isValidMail = MAIL_REGEXP.test(meta.mail);
	return (
		(!!meta.nick || !requiredFields.nick) &&
		(isValidMail || !requiredFields.mail) &&
		(!!meta.link || !requiredFields.link)
	);
}

function emitCurrent(): void {
	if ($user) {
		// 登录态：昵称/邮箱由 account 身份令牌声明决定，服务端会忽略客户端值
		onmeta(
			{
				nick: $user.nickname || "User",
				mail: "",
				link: meta.link,
			},
			checkValid(),
		);
		return;
	}
	onmeta({ nick: meta.nick, mail: meta.mail, link: meta.link }, checkValid());
}

function saveAndEmit(): void {
	try {
		localStorage.setItem(
			"twikoo",
			JSON.stringify({ nick: meta.nick, mail: meta.mail, link: meta.link }),
		);
	} catch {
		/* 隐私模式 / 配额不足：仅本次会话生效 */
	}
	emitCurrent();
}

function clearNickIfFromQQInput(): void {
	if (isQQ(meta.nick)) {
		meta.nick = "";
		saveAndEmit();
	}
}

async function getQQNick(qqNum: string): Promise<void> {
	try {
		const res = await call(null, "GET_QQ_NICK", { qq: qqNum });
		const payload = (res.result ?? res) as { nick?: string };
		if (payload.nick) {
			meta.nick = payload.nick;
			saveAndEmit();
		} else {
			clearNickIfFromQQInput();
		}
	} catch (e) {
		console.warn("获取 QQ 昵称失败：", e);
		clearNickIfFromQQInput();
	}
}

/** 昵称填 QQ 号时自动补全邮箱并拉取 QQ 昵称 */
function checkQQ(): void {
	if (!isQQ(meta.nick)) return;
	const qqNum = meta.nick.replace(/@qq\.com/gi, "");
	meta.mail = `${qqNum}@qq.com`;
	void getQQNick(qqNum);
}

function onMetaInput(key: MetaKey, value: string): void {
	meta[key] = value;
	emitCurrent();
}

function onMetaChange(): void {
	checkQQ();
	saveAndEmit();
}

// 配置变化（如 REQUIRED_FIELDS 晚于挂载到达）时重新校验并上报
$: if (mounted) {
	requiredFields;
	$user;
	emitCurrent();
}

onMount(() => {
	const raw = localStorage.getItem("twikoo");
	let saved: Partial<MetaData> = {};
	if (raw) {
		try {
			saved = JSON.parse(raw) as Partial<MetaData>;
		} catch {
			saved = {};
		}
	}
	meta = {
		nick: saved.nick ?? "",
		mail: saved.mail ?? "",
		link: saved.link ?? "",
	};
	mounted = true;
	saveAndEmit();
});
</script>

<div class="tk-meta-input">
	{#if $user}
		<div class="tk-meta-identity">
			<strong>{$user.nickname || "User"}</strong>
			<span class="tk-tag tk-tag--verified">{at("twVerified", $language)}</span>
		</div>
	{/if}
	{#each displayedInputs as input (input.key)}
		<label class="tk-meta-field">
			<span class="tk-meta-label">{translate(input.locale, $commentLanguage)}</span>
			<input
				class="tk-input__inner tk-meta-input__inner"
				type={input.type}
				name={input.key}
				value={meta[input.key]}
				placeholder={requiredFields[input.key]
					? translate("META_INPUT_REQUIRED", $commentLanguage)
					: translate("META_INPUT_NOT_REQUIRED", $commentLanguage)}
				autocomplete="off"
				oninput={(event) => onMetaInput(input.key, event.currentTarget.value)}
				onchange={onMetaChange}
			/>
		</label>
	{/each}
</div>

<style>
	.tk-meta-input {
		display: flex;
		flex-wrap: wrap;
		gap: 0.45rem;
		margin-bottom: 0.5rem;
	}
	.tk-meta-field {
		flex: 1 1 8.5rem;
		min-width: 0;
		display: flex;
		align-items: stretch;
		border-radius: 0.55rem;
		background: color-mix(in oklab, var(--btn-regular-bg) 66%, transparent);
		backdrop-filter: blur(10px);
		-webkit-backdrop-filter: blur(10px);
		overflow: hidden;
		border: 1px solid color-mix(in oklab, var(--line-divider) 70%, transparent);
		transition: border-color 0.15s ease, background 0.15s ease;
	}
	.tk-meta-field:focus-within {
		border-color: var(--primary);
	}
	.tk-meta-label {
		display: inline-flex;
		align-items: center;
		padding: 0.4rem 0.55rem;
		font-size: 0.72rem;
		font-weight: 600;
		color: var(--btn-content);
		background: color-mix(in oklab, var(--btn-regular-bg-hover) 64%, transparent);
		white-space: nowrap;
	}
	.tk-meta-input .tk-meta-input__inner {
		flex: 1 1 auto;
		min-width: 0;
		border: 0;
		border-radius: 0;
		background: transparent;
		padding: 0.4rem 0.55rem;
		font-size: 0.78rem;
		outline: none;
		box-shadow: none;
	}
	.tk-meta-input__inner::placeholder {
		color: color-mix(in oklab, currentColor 45%, transparent);
	}
</style>
