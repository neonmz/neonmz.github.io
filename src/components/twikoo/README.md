# Twikoo comments client (Svelte)

A Svelte rewrite of the [twikoo@2.0.17 client](https://github.com/twikoojs/twikoo/tree/2.0.17/packages/client) (MIT),
integrated directly into the Fuwari theme. The Vue components, Element-UI shims and
the bundled OwO picker DOM builder were replaced by Svelte components; the
backend protocol is unchanged, so any existing Twikoo deployment works without
changes.

- Website / docs: <https://twikoo.js.org>
- Backend deployment guide: <https://twikoo.js.org/backend.html>

## Layout

```
src/components/twikoo/
├── TwikooApp.svelte        # root: comment tree wrapper
├── TkComments.svelte       # lazy mount, config/list fetching, sort, search, error state
├── TkComment.svelte        # recursive comment item (replies, like/dislike, admin actions, lightbox)
├── TkSubmit.svelte         # editor, preview, OwO picker, image upload, CAPTCHA, draft
├── TkMetaInput.svelte      # nickname / email / website fields (QQ shortcut, localStorage)
├── TkAction.svelte         # like / dislike / reply / delete action bar
├── TkAvatar.svelte         # avatar resolution + fallback icon
├── TkError.svelte          # unified error card
├── TkIcon.svelte           # inline SVG icon renderer
├── icons.ts                # Font Awesome Free SVG registry (build-time inlined)
├── twikoo.css              # global layer: resets, shared controls, rendered markdown, lightbox
├── i18n/                   # locale JSON tables + Svelte store runtime (front/admin built-time split; siteLang + en front built-in, others lazy)
├── types/                  # shared client types
└── utils/                  # API transport, markdown, highlight, avatar, emotion, etc.
```

`src/components/Twikoo.astro` provides the card/heading wrapper and imports
`twikoo.css`; its island is mounted with `client:only="svelte"`.

## Features kept from the original client

- Public config (`GET_CONFIG`), comment list (`COMMENT_GET`) with lazy first load
  (IntersectionObserver, 100px prefetch margin), sort (newest / oldest / popular),
  keyword search, refresh, cursor-based "load more" and state-preserving refresh.
- Markdown submission payload (`comment` HTML + `markdown` source), preview,
  draft persistence (`twikoo-draft`), `Ctrl/Cmd + Enter` submit.
- Meta fields honoring `DISPLAYED_FIELDS` / `REQUIRED_FIELDS`, persisted to
  `localStorage.twikoo`, QQ number shortcut with `GET_QQ_NICK`, required/optional
  validation.
- OwO emotion loader (`EMOTION_CDN`, multiple sources): the picker is rendered
  as a native Svelte panel with `text-90` theme color, portaled to
  `document.body` and positioned with document-relative `absolute` coordinates;
  it escapes ancestor `overflow: hidden` on the card/main container and scrolls
  with the page naturally (no scroll/resize listeners or observers — any part
  below the fold is reachable by normal page scrolling). Text emotions insert
  their literal text and image emotions insert `:name:` (or Markdown image)
  syntax. `marked` gets the emotion mapping for previews.
- Image upload (`IMAGE_CDN`): extension check, WebP compression (max edge 1920,
  non-GIF), paste/select upload, placeholder replacement, `UPLOAD_IMAGE` errors
  and NSFW code 1041 handling.
- CAPTCHA providers: Cloudflare Turnstile, GeeTest v4 and Cap (including
  `CAP_BUILTIN` challenge/redeem bridge via `CAP_CHALLENGE` / `CAP_REDEEM`).
- Comment rendering: sanitized HTML, safe external links, KaTeX hook, code
  highlighting via `HIGHLIGHT*` or the site `codeRenderer` (Expressive Code when
  `useSiteCodeRenderer` is enabled), content/reply collapsing, hash scrolling,
  image lightbox (`LIGHTBOX`), UA/region extras.
- Like / dislike optimistic updates, author delete, inline admin hide/show,
  pin/unpin and delete when `GET_CONFIG` reports `IS_ADMIN`.
- Page view counter (`COUNTER_GET` with `scope: "url"`) + `moecounter:view`
  CustomEvent for `MoeCounter`, gated by the same visibility trigger as comments.
- Comment language preference (control panel `commentLanguage`) driven by the
  `commentLanguage` Svelte store; `twikooConfig.lang` overrides it when set.

## Styling

Every component owns its layout styles in a scoped `<style>` block; only shared
that must reach runtime HTML (`{@html}` comment bodies and preview content) or
dynamically appended nodes (lightbox) live in `twikoo.css`. All colors, radii,
dividers and button states use Fuwari CSS variables (`--primary`,
`--btn-regular-bg*`, `--line-divider`, `--card-bg`, `--codeblock-bg`, ...), so
the comment area follows hue, dark mode and theme switches automatically.

## Configuration

Options live in `twikooConfig` (`src/config.ts`); `envId` is read from
`PUBLIC_TWIKOO_ENVID` and can be overridden at runtime from the debug panel's
backend override. The debug page may also override `twikoo` to any HTTP Twikoo
backend (for example a local server on `http://127.0.0.1:3001`).
