---
title: 多语言文章示例
published: 2026-12-15
description: 演示同一篇文章的多语言版本收集、语言切换与回退行为。
image: ''
tags: [i18n, Example]
category: Examples
draft: false
lang: zh_CN
---

# 多语言文章示例

这是一篇用于演示多语言文章支持的示例文章。同一篇文章可以拥有多个语言版本，访客切换界面语言时，页面会优先显示对应语言的内容；没有对应版本时则自动回退。

## 文件组织

同一翻译组的语言版本放在同一个目录下：

```text
src/content/posts/example-multi-languages/
├── zh_CN.md   # 简体中文（/posts/example-multi-languages/zh_cn/）
├── en.md      # 英文版本（/posts/example-multi-languages/en/）
└── ja.md      # 日文版本（/posts/example-multi-languages/ja/）
```

所有语言都使用显式的语言文件名，不要用 `index.md` 作为任何语言的版本（包括默认语言）：`index.md` 会被当成直接形式，在 `preferLangVersion` 策略下优先级最低，默认语言的请求反而可能回退到其它语言版本。站点默认语言由 `src/config.ts` 中的 `siteConfig.lang` 决定（本仓库当前配置为 `zh_CN`），并不是固定写死为中文。逻辑路径 `/posts/example-multi-languages/` 会由构建过程自动生成，并按访客语言劫持到对应版本。

如果文件名无法直接推断出翻译组，可以在 frontmatter 中通过 `translationKey` 显式指定分组键。

## 语言切换与回退

- 文章元信息下方会显示语言版本切换器，列出本文所有可用语言。
- 当前界面语言存在对应版本时，客户端导航会直接显示该版本，逻辑路径 URL 保持不变。
- 当前界面语言没有对应版本时，会按「当前语言 → 同语系 → 站点默认语言（`siteConfig.lang`）→ 其它」的顺序回退，并提示实际显示的语言。
- 上一篇 / 下一篇会跳过同一翻译组，不会在中、英、日版本之间互相跳转。
