---
date: 2026-12-21
time: "20:09"
title: "内容流水线与 CI 全面升级"
description: "外部内容改在 src/ 之外物化，并同步更新 CI、工具链与部署配置。"
image: ""
tags: ["content", "ci", "tooling"]
category: ""
type: maintenance
pinned: false
draft: false
lang: zh_CN
---

## 新增

- 内容仓库现在可通过 `.build-cache/content-repos/` 提供 `posts`、`changelog` 与静态 `public/` 文件；物化脚本会将它们与本站内容合并到 `.build-cache/content` 和 `.build-cache/public`
- CI 新增站点配置生成（`site` / `base`），并支持在 GitHub Pages 之外选择部署 Cloudflare Pages
- build 工作流新增构建产物上传；封面图 glob 收窄到明确的图片目录

## 变更

- checkout 目标限制在 `.build-cache/` 下，不再删除或覆盖仓库内 tracked 的本地内容
- 加密清单移至 `.build-cache/locked-manifest.json`，构建期状态统一放在 `.build-cache/`
- pnpm 升级到 12.30.1，CI Node 版本升级到 24 / 26
- 采用可用的 Dependabot patch / minor 依赖更新，并显式声明 `sass` 以适配 pnpm 12

## 修复

- 恢复完整的 canonical / License 文章链接，社交元数据与许可链接重新带上站点前缀
- 修复 CI 中仓库公开状态的检测，公开仓库现在会正确显示站点源码链接
- 在 Astro 7 / 类型修复迁移前，暂时保持 `@astrojs/vue` 与 `dompurify` 在兼容版本
