---
title: "Encrypted Posts: How Password-Protected Articles Work"
published: 2026-12-17
description: 'A guide to the password-protected post system: setup, unlock methods, sealed and shared resources, and what the encryption does and does not protect.'
tags: [Encryption, Example, Guides]
category: Guides
draft: false
lang: ''
---

This site supports fully encrypted articles. The article body, its metadata and
every attached file are sealed at build time — nothing readable is published to
`dist/` — and the browser decrypts everything locally after you unlock it.

For a working demo, see [Encrypted Posts: Sealed and Shared Resources](/posts/c3fcf5537c7adf49/).
Its password is `a-strong-password`, and one of its resources uses a second,
different password (`demo-resource-password`).

## 1. Marking a post as encrypted

Add an algorithm and a password to the frontmatter:

```markdown
---
title: My private article
algorithm: aes-256-gcm
password: a-strong-password
---
```

Any non-empty `algorithm` other than `none` opts the post into the encrypted
pipeline. The only algorithm currently supported for decryption is
`aes-256-gcm` (the shorter alias `aes-gcm` is also accepted); a payload using
anything else is rejected.

At build time the post is removed from the public output and replaced by a
password gate. The public URL is not the real slug — it is a truncated SHA-256
hash of it, so the real title/slug never appears in the URL. The final HTML,
sealed assets and payload are written under `/locked/`.

### Cryptographic details

- **Algorithm:** AES-256-GCM (authenticated encryption — tampering is detected)
- **Key derivation:** PBKDF2-HMAC-SHA-256, 250,000 iterations, 16-byte random salt
- **IV:** 12 bytes, random per encryption
- **Payload format:** a small `.json` metadata file plus a sibling `.bin` file
  holding the raw ciphertext and GCM tag (never base64-inlined)
- **Compression:** article HTML/JSON payloads are gzip-compressed before
  encryption when that reduces size; the payload records `compression: "gzip"`,
  and older payloads without the field remain readable as-is
- All derivation and decryption happens in the browser via WebCrypto; the
  password is never sent to a server.

## 2. Three ways to unlock

**Password form (default).** The reader types the password into the gate. This
is the normal path and works everywhere.

**Password in the URL.** Append `?pwd=`, `?password=` or `?_key=` with the
secret. The gate decrypts on load and automatically reveals the article:

- [Unlock with `?pwd=`](/posts/c3fcf5537c7adf49/?pwd=a-strong-password)
- [Unlock with `?_key=` (password)](/posts/c3fcf5537c7adf49/?_key=a-strong-password)

Both links open the same [demo article](/posts/c3fcf5537c7adf49/) and decrypt
it automatically. `?_key=` is tried as a raw AES key first (useful for
automation) and falls back to password derivation if the value is not a valid
key — so passing the plain password there works too. Priority order is
`_key` → `pwd` → `password`. Once unlocked, the secret is stripped from the
address bar.

**About raw keys in links.** The 32-byte AES key is derived from the password
and the payload's salt (`PBKDF2-SHA-256`, 250,000 iterations, 16-byte salt), so
it *can* be computed in advance from a published payload. But the salt and IV
are freshly randomized on **every build**, which means a derived key is only
valid until the next deploy — a raw-key link would silently break on rebuild.
That is why only password-based links are shown above. It also shows why a raw
key in a URL is no more secret than the password it came from: treat such
links as access tokens, not stronger credentials.

**Direct key.** Inside the app, a raw 32-byte key can be supplied through the
`_key` parameter in base64/hex form; see `parseRawKey` in the source for the
accepted encodings.

If the password is wrong, the gate shows an error and stays locked. Failed
attempts are rate-limited only by the browser (there is no server-side oracle
to attack).

## 3. What happens after unlocking

The Service Worker creates a short-lived, in-memory **session** for the
unlocked article. Decrypted bytes are served through a session-scoped route;
there is no plaintext written to disk, and sessions are cleared on `pagehide`.

Media (images, audio, video) referenced in the post is sealed too and served
inline through that session. Assets shared with public posts are **not**
sealed: the encrypted article points at the same public copy, so they load
normally and are cacheable.

The session only exists in memory in the current tab. Reloading the page
returns to the gate (unless a URL secret is present), and closing the tab
destroys it.

## 4. `::resource` in encrypted posts

The `::resource` directive attaches downloadable files to a post; see
[Resource Cards: Attaching Files to a Post](/posts/resource-example/) for the
basics. In an encrypted article the directive gains extra behaviour:

- **No `password` attribute** → the file is sealed with the article password.
  Unlocking the article unlocks the file; a **View contents** action renders
  text files inline and media files expand inline.
- **`password="X"` where `X` differs from the article password** → the file is
  independently encrypted with its own envelope. Even after the article is
  unlocked, that card shows its own password prompt and stays sealed until
  `X` is entered.
- **`password="X"` where `X` equals the article password** → no extra prompt.
- A password on a `::resource` in a **public** post seals just that one file;
  the rest of the article remains public.

The demo article applies all three variants side by side.

### Resource attributes relevant here

| Attribute | Effect |
|---|---|
| `src` | Relative path to the file (required for encrypted resources) |
| `password` | Seal this file with its own password |
| `download="false"` | Open in the browser instead of forcing a download |
| `meta="hidden"` | Hide the file name and size until unlocked |
| `preview="false"` | Suppress the inline preview button |

## 5. Inline preview after unlock

Text files (code, JSON, Markdown, configs…) get a **View contents** action:
clicking it fetches the decrypted bytes lazily and renders them through the
site's Expressive Code highlighter, with a loading spinner and a size cap.
Browser-native media — images, video, audio, SVG — expands directly into the
corresponding media element.

Preview works for sealed files, independently password-protected files (after
their own unlock) and shared public files alike.

## 6. Scope and limits

This system protects content **at rest in the published site**: a visitor
without the password cannot read the article source or attached files from the
build output. It is client-side encryption, so keep the threat model in mind:

- The password necessarily reaches the browser that unlocks the article; a
  compromised client can read the content after decryption.
- Encrypted posts cannot be indexed by search engines or pagefind.
- Sealed assets use extra storage and a session-scoped Service Worker route;
  reload or tab close means unlocking again.
- The post's real slug is hidden behind a hash, but the hash itself is stable
  and public — treat it as an identifier, not a secret.
- Do not use this as a substitute for server-side access control on genuinely
  sensitive data.

## 7. Quick start checklist

1. Add `algorithm: aes-256-gcm` and `password: …` to the post frontmatter.
2. Put attachments next to the post and reference them with `::resource`.
3. Optionally give individual resources their own `password`.
4. Build and deploy; verify the public URL is the hashed slug and that the
   gate appears.
5. Test both the form and a `?pwd=` link, plus one sealed and one shared
   resource.

The [demo article](/posts/c3fcf5537c7adf49/) is a complete, working reference
implementation of every feature described here.
