# 预定义评论（构建期评论）

放在 `src/content/comments/` 下的 Markdown 文件会在**构建期**渲染成评论区内容，直接输出进页面 HTML（水合前即可见），不写入后端数据库，**不可编辑、删除、点赞或回复**。

内容仓库同样支持：`.rope.json` 把评论文件输出到 `.build-cache/content-repos/comments/`，构建时会与本地 `src/content/comments/` 合并（本地可用 `CLEAR_LOCAL_COMMENTS=true` 跳过）。

## 路径与目标页面

评论文件所在目录（相对 `comments/`）就是目标页面路径，根目录对应首页 `/`。文件名默认作为评论 ID（去扩展名）；仅当文件名本身就是已知语言码（如 `en.md`、`zh_CN.md`）时额外作为 `lang` 默认值。目录名**没有 `index`、语言等特殊含义**。

| 文件 | 目标页面 | 说明 |
| --- | --- | --- |
| `comments/welcome.md` | `/` | 首页 |
| `comments/posts/hello/faq.md` | `/posts/hello/` | 同一页面可放多个文件 |
| `comments/posts/hello/notice.md` | `/posts/hello/` | 同页另一条评论 |
| `comments/posts/hello/zh_CN/faq.md` | `/posts/hello/zh_CN/` | 精确映射到该语言变体页，不反向归并 |
| `comments/posts/hello/index/faq.md` | `/posts/hello/index/` | 路径含 `index` 的页面同样原样映射 |

- 页面 URL 是 `/xxx/`，评论就放 `comments/xxx/<name>.md`
- **目录映射是单向的**：
  - **精确匹配**：`comments/about/zh_cn/foo.md` 只注入 `/about/zh_cn/` 的 HTML，
    不会因为它在 `/about/` 组里就被注入到 `/about/en/` 等其它变体（即只有界面语言为 zh_cn、
    swup 命中该变体时才可见——直观对应「这条评论属于中文版页面」）。
  - **逻辑页展开**：有 i18n HTML 变体的页面（`/about/` → `/about/zh_cn/`、`/about/en/`、`/about/ja/`；
    多语言文章/更新日志同理），放在逻辑页目录（如 `comments/about/`）下的评论会注入该组**所有语言变体**的 HTML。
  - 具体语言变体目录**不反向归并**回逻辑页组。
- 没有 i18n 变体的单 HTML 页（如 `/posts/markdown/`）按目录精确匹配。
- `page` 字段可选，用于把文件显式挂到其它页面（如 `page: posts/hello`）
- `_` 开头的文件（如 `_README.md`）不会进入 comments 集合
- `placeholder.md` 仅用于让 comments 集合非空（消除 Astro glob loader 的 "No files found" warn）：`draft: true` 且 `page` 指向不存在的路径，永远被 drop，不会出现在任何页面

## 语言（lang）

- **目录决定挂到哪个 HTML，`lang` 决定「评论区语言选哪种时显示」**，两者相互独立。
- **`lang` = 评论区语言**（Twikoo 词表语言码，如 `zh-CN`、`en`、`ja-JP`）：构建后原样保留，
  客户端始终按当前评论区语言过滤（`lang` 为空则任何评论区语言都可见）。SSR 首屏按站点默认评论区语言渲染，
  水合后跟随评论区语言切换。
- 示例：`comments/about/zh_cn/foo.md` 配 `lang: en` → 仅在 `/about/zh_cn/` 页面（界面语言 zh_cn），
  且评论区语言切到 English 时显示这条评论。

## Frontmatter

```yaml
---
date: "2026-12-24"        # 必填：YYYY-MM-DD 或可被 Date.parse 解析的日期时间
time: "12:30"             # 可选：HH:mm / HH:mm:ss，可带时区（同 changelog）
nick: "Neon"              # 可选：作者昵称；缺省显示本地化的「系统」
author: "Neon"            # 可选：nick 的别名
avatar: "https://..."     # 可选：头像地址（http(s) URL 或站内路径）；缺省使用系统默认头像
draft: false              # 可选：生产构建跳过
pinned: false             # 可选：置顶（排最前并显示置顶标记）
sortMode: "before"        # 可选：before（默认，优先于用户评论）| after（尾随用户评论）
sortWeight: 0             # 可选：预定义评论之间的排序权重，越大越靠前
badges: ["作者"]           # 可选：徽标；字面量或 Twikoo 词表键（如 COMMENT_MASTER_TAG）
lang: "en"                # 可选：限定评论区语言（Twikoo 词表码，如 zh-CN / en / ja-JP，精确匹配）；缺省所有评论区语言可见，仅文件名精确命中 Twikoo 词表码（如 en.md、zh_CN.md）时默认取该语言码
id: "my-comment"          # 可选：显式 ID；缺省取文件名（去扩展名）
replyTo: "my-comment"     # 可选：回复另一条预定义评论的 ID
page: "posts/hello"       # 可选：显式指定目标页面 slug
bypassRender: false       # 可选：正文按原始 HTML 输出（不跑 Markdown 渲染）
bypassSanitize: false     # 可选：跳过 HTML 消毒（与 bypassRender 同时开启则完全原样输出）
---
```

`bypassRender` / `bypassSanitize` 只在构建期（`import.meta.env.SSR`）解析，用于可信的原始 HTML；普通评论默认走 Markdown 渲染 + 消毒。

## 排序与回复

- 顶层顺序：`pinned` → `sortWeight`（降序）→ `date`（降序）。
- `replyTo` 指向另一条预定义评论的 `id`，会嵌套到其回复列表并显示 `@被回复者`；子回复跟随父级语言可见性。
- 任意页面在评论区语言切换时，带 `lang` 的预定义评论都会随之显示/隐藏；关键词搜索也会在预定义评论中本地过滤。
