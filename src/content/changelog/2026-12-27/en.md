---
date: 2026-12-27
time: "19:49:38+08:00"
title: "Account SSO, encrypted content auto-unlock & RSS"
description: "SSO account sign-in, backend key auto-unlock, Twikoo identity and comment deletion, RSS feeds and preset comments."
image: ""
tags: ["auth", "twikoo", "rss", "comments", "service-worker"]
category: ""
type: feature
pinned: false
draft: false
lang: en
---

## Added

- Improved sign-in with the SSO/OIDC account backend
- Auto-unlock encrypted posts and resources via backend keys
- Twikoo account identity (short-lived JWT / `Authorization`): verified badges, passwordless admin access, anonymous comment merge prompt and optional delete passphrase
- Added changelog and category/tag RSS feeds
- Batched Twikoo event requests (`TWIKOO_BATCH`)

## Changed

- Locked artifact paths are now build-scoped: `/locked/<buildId>/`
- Enabled SSR (`client:idle`) for the comment section; admin login now stores the server-issued token
- Config-driven hash manifest generation; build/plugin scripts reorganized into `scripts/lib`, `scripts/config`, `scripts/ci` and `src/plugins`
- Updated Svelte, DOMPurify and Terser; removed unused `sass`

## Fixed

- Fixed cross-origin background images failing during Service Worker manifest sync and slow SW activation; removed the obsolete `prefetchOnInstall` preference
