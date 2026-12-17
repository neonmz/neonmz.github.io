<!--
  TkError 错误卡片（普通访客内联错误卡片——图标 + 标题 + 一行说明 +
  可折叠详情；全部 tk- 类名；组合式 API）。
-->
<template>
  <div class="tk-error">
    <div class="tk-error__icon">
      <TkIcon name="circle-exclamation" />
    </div>
    <div class="tk-error__body">
      <div class="tk-error__title">{{ title }}</div>
      <div class="tk-error__message">{{ message }}</div>
      <button class="tk-error__toggle" type="button" @click="expanded = !expanded">
        {{ expanded ? translate("ERROR_DETAIL_COLLAPSE") : translate("ERROR_DETAIL_EXPAND") }}
      </button>
      <div v-show="expanded" class="tk-error__detail">
        <div v-if="httpStatus" class="tk-error__row">HTTP: {{ httpStatus }}</div>
        <div v-if="requestId" class="tk-error__row">Request ID: {{ requestId }}</div>
        <pre v-if="detail" class="tk-error__raw">{{ detail }}</pre>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import { type TranslationKey, translate } from "../i18n";
import type { TwikooError } from "../utils/api";
import TkIcon from "./TkIcon.vue";

const props = defineProps<{
	/** 统一错误对象（TwikooError） */
	error: TwikooError;
}>();

/** 详情展开态（缺省收起） */
const expanded = ref(false);

/**
 * 标题翻译键（按 kind 映射，场景表）。
 * CORS 仅为兼容保留——浏览器无法区分网络失败与跨域拦截，api 层已统一抛 NETWORK，
 * 两者共用同一组文案。
 */
const KIND_TITLES: Record<string, TranslationKey> = {
	NETWORK: "ERROR_NETWORK_TITLE",
	CORS: "ERROR_NETWORK_TITLE",
	TIMEOUT: "ERROR_TIMEOUT_TITLE",
	REJECTED: "ERROR_REJECTED_TITLE",
	NOT_FOUND: "ERROR_NOT_FOUND_TITLE",
	CLIENT_ERROR: "ERROR_CLIENT_TITLE",
	SERVER_ERROR: "ERROR_SERVER_TITLE",
	UNKNOWN: "ERROR_UNKNOWN_TITLE",
};

/** 一行说明翻译键（按 kind 映射；仅传输层错误使用，服务器原文优先） */
const KIND_DESCS: Record<string, TranslationKey> = {
	NETWORK: "ERROR_NETWORK_DESC",
	CORS: "ERROR_NETWORK_DESC",
	TIMEOUT: "ERROR_TIMEOUT_DESC",
	REJECTED: "ERROR_REJECTED_DESC",
	NOT_FOUND: "ERROR_NOT_FOUND_DESC",
	CLIENT_ERROR: "ERROR_CLIENT_DESC",
	SERVER_ERROR: "ERROR_SERVER_DESC",
	UNKNOWN: "ERROR_UNKNOWN_DESC",
};

/** 卡片标题 */
const title = computed(() =>
	translate(KIND_TITLES[props.error.kind] ?? "ERROR_GENERIC_TITLE"),
);

/** 一行说明：服务器给出的业务原因（serverReason / 有 HTTP 状态码）优先展示原文，
 * 其余传输层错误（网络不可达 / 超时等）展示 i18n 文案，浏览器原始报错留在详情里。 */
const message = computed(() => {
	const raw = props.error.rawMessage || props.error.message;
	const isServerText =
		props.error.serverReason === true || props.error.httpStatus != null;
	if (isServerText && raw)
		return raw.length > 120 ? `${raw.slice(0, 120)}...` : raw;
	const desc = KIND_DESCS[props.error.kind];
	return translate(desc ?? "ERROR_UNKNOWN_DESC");
});

/** 详情（原始响应片段） */
const detail = computed(() => props.error.rawMessage || "");

/** HTTP 状态码 */
const httpStatus = computed(() => props.error.httpStatus);

/** 请求 ID */
const requestId = computed(() => props.error.requestId);
</script>
