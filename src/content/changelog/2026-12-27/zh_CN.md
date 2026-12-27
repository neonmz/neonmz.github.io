---
date: 2026-12-27
time: "19:49:38+08:00"
title: "账号 SSO、加密内容自动解锁与 RSS"
description: "SSO 账号登录、后端密钥自动解锁、Twikoo 身份与评论删除、RSS 订阅与预定义评论。"
image: ""
tags: ["auth", "twikoo", "rss", "comments", "service-worker"]
category: ""
type: feature
pinned: false
draft: false
lang: zh_CN
---

## 新增

- 完善登录系统与 SSO/OIDC 账号后端
- 加密文章与资源支持后端密钥自动解锁
- Twikoo 接入账号身份（短时 JWT / `Authorization`）：已验证徽标、免密管理面板、匿名评论合并提示与可选删除口令
- 新增 changelog 与分类/标签 RSS
- Twikoo 事件请求批处理（`TWIKOO_BATCH`）

## 变更

- locked 产物路径改为按 build 隔离： `/locked/<buildId>/`
- 评论区启用 SSR（`client:idle`）；管理端登录改为保存后端签发 token
- hash manifest 生成改为配置驱动，构建/插件脚本整理到 `scripts/lib`、`scripts/config`、`scripts/ci` 与 `src/plugins`
- 更新 Svelte、DOMPurify、Terser，移除未使用的 `sass`

## 修复

- 修复 Service Worker 清单同步期间跨源背景图加载失败与接管过慢的问题，移除废弃的 `prefetchOnInstall` 偏好
