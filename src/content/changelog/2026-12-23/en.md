---
date: 2026-12-23
time: "00:12:43+08:00"
title: "Comment client rewrite, third-party blocking & performance"
description: "Comment client rewritten in Svelte, third-party request blocking and CDN probing in the Service Worker, lazy i18n, and build optimizations."
image: ""
tags: ["twikoo", "service-worker", "i18n", "performance"]
category: ""
type: feature
pinned: false
draft: false
lang: en
---

## Added

- Rewrote the Twikoo comment client in Svelte (dropping Vue integration and dependencies) with themed scoped styles; completed the admin config schema with groups, example placeholders, dropdown options, conditional visibility, and unset-state styling
- Added third-party resource blocking and an allowlist to the Service Worker: type-aware placeholders, blocked host/URL records retained for 7 days, and host / wildcard / origin / full-URL allowlist entries, surfaced in the control panel
- Added external CDN probing, integrity/CORS checks and transparent proxying in the Service Worker (origin cache keys unchanged), plus `#meta base/mode` manifest directives and child manifest pragmas
- Added `passwordMeta: random | inherit` for encrypted posts and resources (build-time random passwords and translation-group inheritance)

## Changed

- Site and Twikoo language tables are now lazy-loaded by `siteConfig.lang`; Twikoo locales are split into front/admin chunks so the initial payload only bundles the default language and the English fallback
- `lang-index.json` now packs whole translation groups into shards, falling back to a v1 single-file index when everything fits in one shard; clients load only the target shard via a route table
- Minified raw-imported SVGs and inline `mask-image` SVG data URIs with SVGO at build time
- Upgraded GitHub Actions to Node 24 runtimes and newer action versions

## Fixed

- Fixed `sw:status` reporting the first five cached entries instead of the registered manifest paths in `manifestSample`
