---
date: 2026-12-21
time: "20:09"
title: "Content pipeline and CI overhaul"
description: "External content is materialized outside src/, with refreshed CI, tooling and deployment config."
image: ""
tags: ["content", "ci", "tooling"]
category: ""
type: maintenance
pinned: false
draft: false
lang: en
---

## Added

- Content repos can now contribute `posts`, `changelog` and static `public/` files via `.build-cache/content-repos/`; a materializer merges them with the repo's own content into `.build-cache/content` and `.build-cache/public`
- CI now generates site config (`site` / `base`) and supports optional Cloudflare Pages deployment alongside GitHub Pages
- Build artifacts are uploaded from the build workflow, and the cover-image glob is narrowed to explicit image roots

## Changed

- Checkout targets are restricted to `.build-cache/`; tracked local content is no longer deleted or overwritten by checkout
- Locked manifest moved to `.build-cache/locked-manifest.json`, keeping build-time state under `.build-cache/`
- Upgraded pnpm to 12.30.1 and CI Node versions to 24 / 26
- Applied usable Dependabot patch and minor dependency updates, with `sass` declared explicitly for pnpm 12

## Fixed

- Restored absolute canonical / License post URLs so social metadata and license links include the site prefix
- Fixed public-repository detection in CI; the site source link now appears in public repos
- Kept `@astrojs/vue` and `dompurify` at compatible versions until an Astro 7 / type-fix migration
