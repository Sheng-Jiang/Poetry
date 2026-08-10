# One-Click Battle Share — Design

## Summary

Adds a "share to social media" feature to the existing 诗人大比拼 (Poets' Battle) game
(`src/components/PoetsBattlePage.tsx`, `src/services/poetsBattle.ts`). At the end of a battle,
the user can share either a single poet's creation or the whole battle's results, as a
nicely designed poster **image** sized for sharing into 微信 (对话框 + 朋友圈) and 小红书.

This is a client-side-only feature — no backend changes. It ships on the Firebase/Gemini web
flavor only, matching the scope of the battle feature itself (the CloudBase/小程序 port is
deferred there and is out of scope here too).

## Why an image, not a native share integration

The app is a web SPA, not a native app, and 微信/小红书 don't reliably unfurl arbitrary web
links as rich previews. The standard, proven pattern for this exact use case ("生成海报图片
分享到微信") is: render a poster image client-side, then hand it to the OS share sheet via
`navigator.share()` with a `File`, which is supported in most mobile browsers including
WeChat's in-app browser. Where that API or file-sharing isn't supported, fall back to a
full-size image preview the user can long-press-save.

## Scope for v1

- Firebase/Gemini web flavor only (matches `PoetsBattlePage`'s existing scope).
- Two share entry points:
  - Per-card share button (only on flipped/revealed cards) → shares that one poet's poem.
  - One "分享全部" button below the battle grid, shown once at least one card reaches
    `status === 'done'` → shares a combined poster of all successful poets.
- Both posters include: the user's prompt (`inputText`), cropped to the **first 20 Chinese
  characters** (+ "…" if longer — matches how the rest of the app already measures Chinese
  text, e.g. the existing prose char limit), and the poem response(s).
- If some poets failed when "分享全部" is clicked, the combined poster silently includes only
  the successful ones — no failure notice.
- No AI-provider (Gemini/混元) branding on the poster — that's an internal comparison detail,
  not relevant to a social audience.
- Small app-name + URL footer branding (text only, no QR code) on both poster types, as a
  lightweight CTA.
- Manual Canvas 2D rendering (not DOM-to-image rasterization) — chosen specifically because
  Canvas 2D is reliably supported in WeChat's in-app browser (older/X5 kernel), whereas
  SVG-`foreignObject`-based DOM screenshot libraries have known compatibility gaps there. Since
  poem lines are already fixed-length (no natural-language word-wrap needed), the only text
  layout problem is wrapping the free-form cropped prompt, which is simple naive char-wrapping.

## Out of scope / deferred

- CloudBase/小程序 port of this share feature — follows once/if the battle game itself is
  ported there (per `docs/superpowers/specs/2026-07-05-tencent-miniprogram-port-design.md`).
- QR code generation — text URL only in v1; a QR code would need a small new client-side
  dependency, deferred as a possible follow-up if link-typing friction turns out to matter.
- Any backend/HITL logging of share events — this is a pure client-side rendering feature,
  no new data is sent to the server.
- Failure-count transparency on the combined poster (e.g. "另 1 位诗人今日灵感全无") — explicitly
  rejected; the poster only ever shows successes.

## Architecture

### `src/services/shareImage.ts` (new)

Pure Canvas 2D rendering module, no React dependency.

- `renderPoetShareCard({ poet, prompt, poem }): Promise<Blob>` — single-poet poster.
- `renderBattleShareCard({ entries, prompt }): Promise<Blob>` — combined poster, where
  `entries` is the list of `{ poet, poem }` for poets with `status === 'done'` (caller filters
  before calling — this module doesn't know about card status).
- Internal helpers:
  - `cropPrompt(text, maxChars = 20)` — first 20 Chinese characters + "…" if truncated. Pure,
    unit-testable.
  - `wrapText(ctx, text, maxWidth)` — naive char-by-char wrap for the cropped prompt only
    (poem lines are pre-wrapped by the poem itself — one canvas text draw per line, no
    wrapping logic needed for poem text). Pure given a canvas context, unit-testable with a
    mocked/measured context.
  - `ensureFontsLoaded()` — `document.fonts.load(...)` for each Noto Serif SC weight/size used
    in the poster, awaited before any drawing, since a weight not already rendered elsewhere on
    the page may not be loaded yet.
  - `drawSeal(ctx, x, y, label)` — draws the small vermillion rounded-square seal-stamp
    decoration with the poet's 号 (art name).
- **Two-pass measure-then-draw**: both renderers first compute total canvas height from known
  row heights (header, avatar/name block, wrapped-prompt line count × line height, poem line
  count × line height, dividers, footer, margins) — without drawing — then set the canvas's
  actual height to that computed value, then draw using the same layout logic. This is what
  makes poster height invariant to poem length (绝句 vs 律诗) and, for the combined poster, to
  how many poets succeeded (1–4).
- Canvas is sized at a fixed logical width (750px) scaled by a fixed factor (2x) for retina
  sharpness, matching the app's existing dark/gold palette (`--bg-gradient`, `--accent-gold`
  `#d4b170`, `--text-primary`, `--text-secondary` from `src/index.css`) so the shared image is
  recognizably "from this app" without a heavy logo.
- Poet avatars are bundled local assets (Vite `import`, same-origin) — safe to `drawImage` onto
  canvas without CORS-tainting `toBlob()`.
- Output: `canvas.toBlob('image/png')` wrapped in a `Promise`.

### `src/services/poets.ts` (modified)

Add `sealLabel: string` to `PoetConfig` — each poet's 号 (art name), used only for the seal
decoration: 李白→太白, 白居易→香山, 李清照→易安, 苏轼→东坡.

### `src/components/ShareButton.tsx` (new)

Reusable button, decoupled from any specific poster content:

```ts
interface ShareButtonProps {
  generate: () => Promise<Blob>;
  filename: string;       // e.g. "声律华章-李白-分享.png"
  shareTitle: string;
  shareText: string;
  label: React.ReactNode; // button contents (icon/text differs per entry point)
}
```

On click: shows a loading state → calls `generate()` → tries
`navigator.canShare?.({ files: [file] })` → `navigator.share({ files: [file], title, text })`.
If unsupported or the Blob generation throws, opens `SharePreviewModal` with the image (if one
was successfully generated) or an inline error message (if generation itself failed). A user
cancelling the native share sheet is not treated as an error (silently resolves).

### `src/components/SharePreviewModal.tsx` (new)

Fallback UI: full-size rendered image (`object-fit: contain`), the hint text "长按图片保存，然后
分享到微信/小红书", and a plain `<a download>` link for desktop/testing convenience. Closeable.

### `PoetsBattlePage.tsx` (modified)

- Each card's `.card-back-footer` (only reachable once flipped, i.e. `status === 'done'`) gets
  a `ShareButton` calling `renderPoetShareCard({ poet, prompt: inputText, poem: card.poem })`,
  with `filename: "声律华章-${poet.name}-分享.png"`.
- Below `.battle-grid`, a `ShareButton` labeled "分享全部" renders once
  `Object.values(cards).some(c => c.status === 'done')`, calling `renderBattleShareCard` with
  `entries` built from every card where `status === 'done'`, with
  `filename: "声律华章-诗人大比拼-分享.png"`.

## Data flow

```
user clicks share (per-card or "分享全部")
  → ShareButton.generate() → shareImage.render*ShareCard()
      → ensureFontsLoaded()
      → measure pass (compute canvas height)
      → draw pass (background, header, avatar(s), seal(s), prompt, poem(s), footer)
      → canvas.toBlob() → Blob
  → ShareButton tries navigator.share(); falls back to SharePreviewModal
```

No network calls, no server involvement, no HITL logging — purely a client-side rendering and
OS-integration feature layered on top of already-generated poem state.

## Error handling

- Font-loading or canvas-drawing failure → `ShareButton` shows an inline error state ("生成图片
  失败，请重试") instead of crashing the page; the rest of the battle UI is unaffected.
- `navigator.share()` promise rejection from user cancellation is expected and silent (not
  surfaced as an error).
- The "分享全部" button simply doesn't render until at least one card is `done` — no separate
  empty/disabled state needed.
- Per-card share button is only reachable on a flipped card, which already implies
  `status === 'done'` — no additional guard needed there.

## Testing

- Unit tests for `cropPrompt` and `wrapText` — pure, deterministic, no canvas/DOM needed for
  `cropPrompt`; `wrapText` tested against a real or minimally-stubbed `CanvasRenderingContext2D.
  measureText`.
- Manual browser E2E (per this project's established pattern for AI/visual output that isn't
  deterministically unit-testable): generate both poster types, confirm layout/legibility for
  both 绝句 and 律诗 lengths and for 1–4 successful poets, and confirm `navigator.share()` +
  the `SharePreviewModal` fallback both work — ideally checked in a real WeChat in-app browser,
  not just desktop Chrome, since that's the actual target environment and the reason Canvas 2D
  was chosen over DOM-to-image rasterization.
- Rhythm engine (`npm run test`) is untouched by this work; existing coverage stays valid.
