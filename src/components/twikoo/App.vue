<!--
  Twikoo 根组件（1.x App.vue 的 Vue3 组合式 API 重写）。

  布局：评论区（TkComments）+ 页脚（TkFooter）。
  管理面板已迁移到站点 /admin/ 的 Twikoo 页签（Svelte 重写，直连 Twikoo API）。
  样式作用域挂 `.twikoo` 根选择器（禁 `<style scoped>`，类名 `tk-` 前缀）。

  1.x 的 element-ui 覆盖段（`.el-input__inner` / `.el-button` / `.el-loading-mask` /
  `.el-textarea .el-input__count`）已下沉为各组件的 `.tk-*` 基础样式——2.0 不再依赖
  theme-chalk，因此「覆盖」变成「定义」，视觉取值与 1.x 覆盖段保持一致。
-->
<template>
  <div id="twikoo" class="twikoo">
    <TkComments />
    <TkFooter />
  </div>
</template>

<script setup lang="ts">
import TkComments from "./components/TkComments.vue";
import TkFooter from "./components/TkFooter.vue";
</script>