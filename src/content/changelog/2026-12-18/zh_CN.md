---
date: 2026-12-18
time: "16:40"
title: "新增更新日志页面"
description: "上线 Changelog 页面，记录本站的功能更新与改动。"
type: feature
tags: ["site", "changelog"]
lang: zh_CN
---

## 新增

- 新增 `/changelog/` 更新日志列表页，按时间倒序展示更新记录
- 每条更新记录拥有独立详情页，支持长内容与目录（TOC）
- 「其他」页面新增更新日志入口卡片

## 说明

- 使用 Markdown 编写，支持单文件与目录 bundle（bundle 内可放置图片等资源）
- 支持多语言：同一目录下的 `zh_CN.md` / `en.md` 会自动归为同一条更新记录
