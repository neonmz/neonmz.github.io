---
title: "Encrypted Posts: Sealed and Shared Resources"
published: 2026-12-03
description: 'A guide to sealed, password-protected and shared resources inside an encrypted article.'
image: ''
tags: [Example, Demo]
category: Examples
draft: false 
lang: ''
algorithm: aes-256-gcm   # required; "none" is for normal posts
password: a-strong-password
---

This article demonstrates `::resource` inside an **encrypted post**. Unlock it
with `a-strong-password` — everything below, including the attached files, is
sealed into the article's encrypted payload and never published to dist.

## A sealed text file

This file is sealed together with the article. After unlocking, the Service
Worker serves the decrypted bytes, so the card's **View contents** action
renders it inline through Expressive Code:

::resource{src="./sealed-notes.txt" description="Sealed with the article password"}

```markdown
::resource{src="./sealed-notes.txt" description="Sealed with the article password"}
```

## A sealed image

Media files work the same way — the preview expands the decrypted image inline
without downloading:

::resource[Sealed chart]{src="./sealed-chart.png" description="Image preview available after unlocking"}

```markdown
::resource[Sealed chart]{src="./sealed-chart.png" description="Image preview available after unlocking"}
```

## A resource with its own password

This resource declares a password that **differs from the article password**.
Even after the article is unlocked, the file stays sealed behind its own
password (`demo-resource-password`) — unlocking it reveals a second password
prompt on the card, and only then the preview and download become available:

::resource{src="./private-keys.txt" password="demo-resource-password" description="Requires demo-resource-password, even after the article is unlocked"}

```markdown
::resource{src="./private-keys.txt" password="demo-resource-password" description="Requires demo-resource-password, even after the article is unlocked"}
```

## Shared resources (also referenced by public posts)

Files that a **public post also references** are never sealed — they already
exist as public copies under `/_astro/`, so the encrypted article just points
at the same public URL. This text file is the very same `notes.txt` the
resource cards article attaches:

::resource[Shared notes]{src="../resource-example/notes.txt" description="Same file as the public resource-cards post — served from the public copy"}

```markdown
::resource[Shared notes]{src="../resource-example/notes.txt" description="Same file as the public resource-cards post — served from the public copy"}
```

Plain Markdown images work identically — this is the guide cover, shared with
public posts, previewable inline even inside this encrypted article:

![Shared cover](../guide/cover.jpeg)

## Notes

- A resource **without** `password` (or with the same password as the article)
  follows the article password — it unlocks together with the article.
- A `password` different from the article's makes that resource independently
  encrypted: it needs its own unlock even inside an unlocked article.
- On a **public** post, adding `password` to a `::resource` seals that one
  attachment on its own — see the resource cards article for that variant.
