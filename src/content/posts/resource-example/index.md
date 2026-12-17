---
title: "Resource Cards: Attaching Files to a Post"
published: 2026-12-15
description: "A quick tour of the ::resource directive — attach downloads, images and links to any post."
tags: [Markdown, Demo]
category: Examples
draft: false
---

Sometimes a post is more than text: a dataset, a PDF, a zip archive, a printable
cheat sheet. The `::resource` directive turns any file into a compact download
card that matches the rest of the site.

## Attach a file next to the post

The simplest form only needs `src`. Relative paths are resolved against the
markdown file, so `notes.txt` can sit right beside `index.md`:

::resource{src="./notes.txt"}

```markdown
::resource{src="./notes.txt"}
```

## Add a title and a description

Wrap a label in square brackets to override the name, and use `description` for
a short hint. The file size is detected at build time:

::resource[Sample dataset]{src="./sample-data.json" description="A tiny JSON file used by the demo"}

```markdown
::resource[Sample dataset]{src="./sample-data.json" description="A tiny JSON file used by the demo"}
```

## Preview content inline

Text-like files (code, JSON, Markdown, configs…) get a second **View contents**
action. Clicking it expands the file inline — code files are highlighted by
Expressive Code, and the content is fetched lazily on first expand. Browser-native
media (images, video, audio) preview inline too:

::resource[Fibonacci demo]{src="./snippet.ts" description="TypeScript source, rendered inline"}

```markdown
::resource[Fibonacci demo]{src="./snippet.ts" description="TypeScript source, rendered inline"}
```

Use `preview="false"` to hide the inline preview for a supported file:

::resource{src="./sample-data.json" preview="false" description="JSON, preview disabled"}

```markdown
::resource{src="./sample-data.json" preview="false" description="JSON, preview disabled"}
```

Encrypted resources offer the same preview **after unlocking** — the demo
password is `demo-password`:

::resource{src="./encrypted-notes.txt" password="demo-password" description="Text preview available after unlocking"}

```markdown
::resource{src="./encrypted-notes.txt" password="demo-password" description="Text preview available after unlocking"}
```

Non-previewable binaries (archives and other opaque formats) only offer
download/open.

## Images work too

Point `src` at an image and the card still behaves like a download — the saved
file keeps its real name even when a label is shown:

::resource[Post cover]{src="../guide/cover.jpeg" description="JPEG, resolved from the sibling folder"}

And if you just want the image inline, plain Markdown still works as usual:

![Post cover](../guide/cover.jpeg)

## Files from public/

Paths starting with `/` are served from `public/` as-is and are not copied:

::resource{src="/demo-banner.png"}

## External links

Absolute URLs are never copied or rewritten. They render with an **Open** action
instead of a download:

::resource{src="https://example.com/handbook.pdf" name="handbook.pdf" description="Hosted somewhere else"}

## Open in the browser instead

Pass `download="false"` to get a normal link:

::resource{src="./notes.txt" download="false"}

In an encrypted post the same attribute works for types a browser can display
safely (`txt`, `csv`, `json`, `pdf`, images, audio and video): the Service
Worker serves the decrypted bytes inline instead of as an attachment. Anything
else — `zip`, `svg`, `html`, unknown extensions — cannot be rendered safely and
falls back to a download.

## What about encrypted posts?

Nothing changes in the Markdown. A file referenced **only** by an encrypted post
keeps its relative `href` and is sealed into the encrypted payload, so it can
only be fetched after unlocking — exactly like images. A file that is also
referenced by a public post is never sealed: the encrypted post simply points at
the public `/_astro/` copy.

```markdown
---
title: Secret archive
algorithm: aes-256-gcm
password: my-password
---

::resource{src="./private.zip"}
```

## Encrypt a single resource

A public post can encrypt one attachment on its own by adding `password="..."`.
The file is never copied to `/_astro/`; the card asks for the password, then the
Service Worker streams the decrypted file. The demo password is `demo-password`:

::resource{src="./encrypted-notes.txt" password="demo-password" description="Encrypted with its own password"}

```markdown
::resource{src="./encrypted-notes.txt" password="demo-password" description="Encrypted with its own password"}
```

Add `meta="hidden"` to hide the card's name, description, size and type until
unlocked — the card shows a generic placeholder, then reveals the real file
details from the decrypted metadata. The demo password is `demo-password`:

::resource{src="./encrypted-hidden.txt" password="demo-password" meta="hidden" description="Revealed after unlocking"}

```markdown
::resource{src="./encrypted-hidden.txt" password="demo-password" meta="hidden" description="Revealed after unlocking"}
```

On an encrypted post, a resource without `password` (or with the same password
as the post) keeps following the article password; a different `password` makes
that resource require its own password after the post is unlocked.

## Quick reference

| Attribute          | Description                                                               |
|:-------------------|:--------------------------------------------------------------------------|
| `src`              | Required. `./x` next to the post, `/x` from `public/`, or an absolute URL |
| `name` / `[label]` | Display name, defaults to the file name                                   |
| `description`      | Second line, shown before the file size                                   |
| `download="false"` | Render a normal link instead of a download                                |
| `preview="false"`  | Hide the inline text preview offered to text-like files                   |
| `password`         | Encrypt this file independently with its own password (relative `src` only) |
| `meta="hidden"`    | With `password`, hide the card's name/description/size/type until unlocked |
