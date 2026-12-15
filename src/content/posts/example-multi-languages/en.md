---
title: Multi-language Post Example
published: 2026-12-15
description: Demonstrates collecting language versions, switching languages, and fallback behavior for a single post.
image: ''
tags: [i18n, Example]
category: Examples
draft: false
lang: en
---

# Multi-language Post Example

This is a sample article demonstrating multi-language post support. A single post can have multiple language versions. When a visitor switches the interface language, the page shows the matching version when available, and falls back automatically when it is not.

## File layout

Language versions of the same translation group live in the same directory:

```text
src/content/posts/example-multi-languages/
├── zh_CN.md   # Simplified Chinese (/posts/example-multi-languages/zh_cn/)
├── en.md      # English version (/posts/example-multi-languages/en/)
└── ja.md      # Japanese version (/posts/example-multi-languages/ja/)
```

Always use an explicit language file name for every language; do not name any language version (including the default language) `index.md`. `index.md` is treated as the direct form and has the lowest priority under `preferLangVersion`, so requests for the default language may fall back to another version. The site default language is determined by `siteConfig.lang` in `src/config.ts` (currently `zh_CN` in this repository); it is not hard-coded to Chinese. The logical path `/posts/example-multi-languages/` is generated at build time and hijacked to the matching version for each visitor.

If the file names cannot imply the translation group, set `translationKey` explicitly in the frontmatter.

## Language switching and fallback

- A language switcher is rendered below the post metadata, listing every available language version.
- When a version exists for the current interface language, client-side navigation serves that version while keeping the logical URL unchanged.
- When no version exists for the current language, it falls back in the order "current language → same language family → site default language (`siteConfig.lang`) → others" and shows which language is being displayed.
- Previous / next links skip posts in the same translation group, so they never jump between the Chinese, English, and Japanese versions.
