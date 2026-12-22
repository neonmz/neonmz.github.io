---
date: 2026-12-23
time: "00:12:43+08:00"
title: "评论区重构、第三方拦截与性能优化"
description: "评论区迁移到 Svelte，Service Worker 新增第三方拦截与 CDN 探测，语言包按需加载，并优化构建产物。"
image: ""
tags: ["twikoo", "service-worker", "i18n", "performance"]
category: ""
type: feature
pinned: false
draft: false
lang: zh_CN
---

## 新增

- Twikoo 评论区客户端以 Svelte 全量重写（移除 Vue 集成与依赖），配套主题化 scoped 样式；管理后台配置页签补全完整配置项 schema，支持分组、示例 placeholder、下拉选项、联动显示与未配置项区分
- Service Worker 新增第三方资源拦截与白名单：按资源类型返回安全占位符，记录被拦截的 host 与 URL 明细（保留 7 天），支持 host、通配符、origin 与完整 URL 白名单；控制面板新增对应开关与白名单管理界面
- Service Worker 新增外部 CDN 探测、完整性 / CORS 校验与透明代理（保持源站缓存 key 不变），清单支持 `#meta base/mode` 指令与子清单 pragma
- 加密文章与资源支持 `passwordMeta: random | inherit`（构建期随机密码与多语言翻译组继承）

## 变更

- 站点与 Twikoo 语言表改为按 `siteConfig.lang` 懒加载；Twikoo 词表拆分为 front / admin 两块按需加载，首屏仅内置默认语言与英文兜底
- `lang-index.json` 改为按翻译组整组打包分片，条目较少时回退 v1 单文件清单，客户端按路由表只加载目标分片
- 构建期使用 SVGO 压缩 raw 导入 SVG 与 CSS `mask-image` 内联 SVG data URI，减小产物体积
- GitHub Actions 升级到 Node 24 运行时及新版 actions

## 修复

- 修复 `sw:status` 上报已注册清单路径变成实际cached 前五条条目的问题
