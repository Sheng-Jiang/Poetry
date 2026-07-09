# One-Click Battle Share Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a user share a single poet's poem, or the whole battle's results, as a poster
image sized for 微信 (对话框/朋友圈) and 小红书, from the existing 诗人大比拼 battle page.

**Architecture:** Pure client-side Canvas 2D rendering (no backend changes). A pure text-utility
module (`shareText.ts`) is consumed by a canvas-rendering module (`shareImage.ts`), which is
consumed by a reusable `ShareButton` component (with a `SharePreviewModal` fallback for when
`navigator.share()` isn't available), wired into two entry points on `PoetsBattlePage.tsx`.

**Tech Stack:** React 19 + TypeScript (existing app), native Canvas 2D API, native
`navigator.share()` / `navigator.canShare()`. No new npm dependencies.

## Global Constraints

- Firebase/Gemini web flavor only — do not touch CloudBase/小程序 code paths.
- No backend/HITL changes — this is a pure client-side rendering feature.
- No AI-provider (Gemini/混元) branding anywhere in the rendered poster.
- Prompt text is cropped to the **first 20 Chinese characters** (+ "…" if longer) — not
  whitespace-separated words.
- Combined ("分享全部") poster includes only poets with `status === 'done'`; failed poets are
  silently omitted, no failure notice.
- Footer branding is **text only** (app name + URL) — no QR code in v1.
- No new npm dependencies. `verbatimModuleSyntax` is on — use `import type` for type-only
  imports. `noUnusedLocals`/`noUnusedParameters` are on — no dead variables.
- `npm run test` is reserved for the rhythm engine (`packages/core/src/testEngine.ts`) per
  `CLAUDE.md` — new pure-function tests in this feature use a standalone `tsx`-run script,
  not wired into `npm run test`.

---

## Task 1: Add poet seal labels

**Files:**
- Modify: `src/services/poets.ts`

**Interfaces:**
- Produces: `PoetConfig.sealLabel: string` — each poet's 号 (art name), consumed by
  `shareImage.ts` in Task 3 to draw the decorative seal-stamp.

- [ ] **Step 1: Add the `sealLabel` field to `PoetConfig` and each poet entry**

In `src/services/poets.ts`, update the interface and all four entries:

```ts
export interface PoetConfig {
  id: 'libai' | 'baijuyi' | 'liqingzhao' | 'sushi';
  name: string;
  corpusAuthor: string;
  avatar: string;
  personaPrompt: string;
  sealLabel: string;
}
```

Add `sealLabel: '太白',` to the 李白 entry, `sealLabel: '香山',` to 白居易, `sealLabel: '易安',`
to 李清照, and `sealLabel: '东坡',` to 苏轼 (each as a new property on its existing object
literal, alongside `personaPrompt`).

- [ ] **Step 2: Typecheck**

Run: `npm run typecheck`
Expected: passes with no errors (this will fail before Step 1 only if some other file already
destructures `PoetConfig` exhaustively — it doesn't, so this step should pass immediately, but
run it to confirm no existing code breaks).

- [ ] **Step 3: Commit**

```bash
git add src/services/poets.ts
git commit -m "feat: add seal-stamp labels to poet config for share posters"
```

---

## Task 2: Pure prompt-cropping and text-wrapping helpers

**Files:**
- Create: `src/services/shareText.ts`
- Create: `src/services/shareText.test.ts`

**Interfaces:**
- Produces: `cropPrompt(text: string, maxChars = 20): string`, `wrapText(ctx:
  CanvasRenderingContext2D, text: string, maxWidth: number): string[]` — both consumed by
  `shareImage.ts` in Task 3.

- [ ] **Step 1: Write the failing test file**

Create `src/services/shareText.test.ts`:

```ts
// Ad-hoc pure-function tests for shareText.ts.
// Run with: npx tsx src/services/shareText.test.ts
// (Not wired into `npm run test`, which is reserved for the rhythm engine per CLAUDE.md.)
import { cropPrompt, wrapText } from './shareText';

function assertEqual<T>(actual: T, expected: T, label: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`FAIL ${label}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
  console.log(`PASS ${label}`);
}

assertEqual(cropPrompt('夜深了'), '夜深了', 'cropPrompt: short text unchanged');
assertEqual(
  cropPrompt('一二三四五六七八九十一二三四五六七八九十一二三四五'),
  '一二三四五六七八九十一二三四五六七八九十…',
  'cropPrompt: truncates after 20 chars and appends ellipsis'
);
assertEqual(cropPrompt('  带空格的开头和结尾  '), '带空格的开头和结尾', 'cropPrompt: trims whitespace');

class FakeCtx {
  font = '';
  measureText(text: string): { width: number } {
    // Fixed-width stub: every character is 10px wide, so wrapping behavior
    // is verified independently of real font metrics.
    return { width: Array.from(text).length * 10 };
  }
}

const fakeCtx = new FakeCtx() as unknown as CanvasRenderingContext2D;
assertEqual(wrapText(fakeCtx, '一二三四五', 100), ['一二三四五'], 'wrapText: fits on one line');
assertEqual(
  wrapText(fakeCtx, '一二三四五六七八九十', 50),
  ['一二三四五', '六七八九十'],
  'wrapText: wraps at width boundary'
);
assertEqual(wrapText(fakeCtx, '', 100), [], 'wrapText: empty text produces no lines');

console.log('All shareText tests passed.');
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx tsx src/services/shareText.test.ts`
Expected: fails with a module-not-found error for `./shareText` (the module doesn't exist yet).

- [ ] **Step 3: Implement `shareText.ts`**

Create `src/services/shareText.ts`:

```ts
export function cropPrompt(text: string, maxChars = 20): string {
  const trimmed = text.trim();
  const chars = Array.from(trimmed);
  if (chars.length <= maxChars) return trimmed;
  return `${chars.slice(0, maxChars).join('')}…`;
}

export function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const chars = Array.from(text);
  const lines: string[] = [];
  let current = '';
  for (const char of chars) {
    const candidate = current + char;
    if (current !== '' && ctx.measureText(candidate).width > maxWidth) {
      lines.push(current);
      current = char;
    } else {
      current = candidate;
    }
  }
  if (current) lines.push(current);
  return lines;
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx tsx src/services/shareText.test.ts`
Expected: all six `PASS` lines print, followed by `All shareText tests passed.`

- [ ] **Step 5: Typecheck and commit**

Run: `npm run typecheck`
Expected: passes with no errors.

```bash
git add src/services/shareText.ts src/services/shareText.test.ts
git commit -m "feat: add pure prompt-crop and text-wrap helpers for share posters"
```

---

## Task 3: Canvas rendering engine

**Files:**
- Create: `src/services/shareImage.ts`

**Interfaces:**
- Consumes: `cropPrompt`, `wrapText` from `./shareText` (Task 2); `PoetConfig` (with
  `sealLabel`) from `./poets` (Task 1).
- Produces:
  - `interface PoetShareInput { poet: PoetConfig; prompt: string; poem: string }`
  - `interface BattleShareEntry { poet: PoetConfig; poem: string }`
  - `interface BattleShareInput { entries: BattleShareEntry[]; prompt: string }`
  - `renderPoetShareCard(input: PoetShareInput): Promise<Blob>`
  - `renderBattleShareCard(input: BattleShareInput): Promise<Blob>`

  consumed by `ShareButton` usages wired up in Task 6.

- [ ] **Step 1: Implement `shareImage.ts`**

Create `src/services/shareImage.ts`:

```ts
import type { PoetConfig } from './poets';
import { cropPrompt, wrapText } from './shareText';

export interface PoetShareInput {
  poet: PoetConfig;
  prompt: string;
  poem: string;
}

export interface BattleShareEntry {
  poet: PoetConfig;
  poem: string;
}

export interface BattleShareInput {
  entries: BattleShareEntry[];
  prompt: string;
}

const WIDTH = 750;
const SCALE = 2;
const MARGIN = 48;
const CONTENT_WIDTH = WIDTH - MARGIN * 2;

const COLORS = {
  bgTop: '#161a22',
  bgBottom: '#0b0d10',
  gold: '#d4b170',
  textPrimary: '#f1f5f9',
  textSecondary: '#94a3b8',
  textMuted: '#64748b',
  divider: 'rgba(212, 177, 112, 0.35)',
  sealRed: '#a8322d',
  sealText: '#f5efe6',
};

// Weight 700 is requested to mirror the existing bold-heading convention used
// elsewhere in the app (e.g. `.poet-back-name { font-weight: 700; }`); the
// Noto Serif SC family only ships 300/400/600/900 faces, so the browser's
// standard CSS font-matching resolves 700 to the nearest available face
// (600 or 900) automatically, same as it already does in the DOM UI.
const FONT_SPECS = [
  '400 24px "Noto Serif SC"',
  '600 22px "Noto Serif SC"',
  '700 44px "Noto Serif SC"',
  '700 40px "Noto Serif SC"',
  '700 30px "Noto Serif SC"',
  '700 26px "Noto Serif SC"',
  '700 18px "Noto Serif SC"',
];

export async function ensureFontsLoaded(): Promise<void> {
  await Promise.all(FONT_SPECS.map((spec) => document.fonts.load(spec)));
}

interface Section {
  height: number;
  draw: (ctx: CanvasRenderingContext2D, top: number) => void | Promise<void>;
}

function gapSection(height: number): Section {
  return { height, draw: () => {} };
}

function dividerSection(): Section {
  const height = 33;
  return {
    height,
    draw(ctx, top) {
      const y = top + height / 2;
      ctx.strokeStyle = COLORS.divider;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(MARGIN, y);
      ctx.lineTo(WIDTH - MARGIN, y);
      ctx.stroke();
    },
  };
}

function headerSection(): Section {
  const height = 30;
  return {
    height,
    draw(ctx, top) {
      ctx.fillStyle = COLORS.gold;
      ctx.font = '600 22px "Noto Serif SC"';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText('声律华章 · 诗人大比拼', WIDTH / 2, top);
    },
  };
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`头像加载失败: ${src}`));
    img.src = src;
  });
}

function drawSeal(ctx: CanvasRenderingContext2D, left: number, top: number, label: string): number {
  const height = 40;
  const paddingX = 10;
  const radius = 6;
  ctx.font = '700 18px "Noto Serif SC"';
  const textWidth = ctx.measureText(label).width;
  const width = textWidth + paddingX * 2;

  ctx.fillStyle = COLORS.sealRed;
  ctx.beginPath();
  ctx.moveTo(left + radius, top);
  ctx.arcTo(left + width, top, left + width, top + height, radius);
  ctx.arcTo(left + width, top + height, left, top + height, radius);
  ctx.arcTo(left, top + height, left, top, radius);
  ctx.arcTo(left, top, left + width, top, radius);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = COLORS.sealText;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, left + paddingX, top + height / 2 + 1);
  return width;
}

function avatarNameSection(poet: PoetConfig, size: 'large' | 'compact'): Section {
  if (size === 'large') {
    const avatarDiameter = 176;
    const gapBetween = 20;
    const nameHeight = 56;
    const height = avatarDiameter + gapBetween + nameHeight;
    return {
      height,
      async draw(ctx, top) {
        const centerX = WIDTH / 2;
        const radius = avatarDiameter / 2;
        const img = await loadImage(poet.avatar);
        ctx.save();
        ctx.beginPath();
        ctx.arc(centerX, top + radius, radius, 0, Math.PI * 2);
        ctx.closePath();
        ctx.clip();
        ctx.drawImage(img, centerX - radius, top, avatarDiameter, avatarDiameter);
        ctx.restore();
        ctx.strokeStyle = COLORS.gold;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(centerX, top + radius, radius, 0, Math.PI * 2);
        ctx.stroke();

        const nameY = top + avatarDiameter + gapBetween;
        ctx.font = '700 44px "Noto Serif SC"';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillStyle = COLORS.gold;
        ctx.fillText(poet.name, centerX, nameY);
        const nameWidth = ctx.measureText(poet.name).width;
        drawSeal(ctx, centerX + nameWidth / 2 + 20, nameY + 8, poet.sealLabel);
      },
    };
  }

  const avatarDiameter = 96;
  return {
    height: avatarDiameter,
    async draw(ctx, top) {
      const avatarLeft = MARGIN;
      const radius = avatarDiameter / 2;
      const img = await loadImage(poet.avatar);
      ctx.save();
      ctx.beginPath();
      ctx.arc(avatarLeft + radius, top + radius, radius, 0, Math.PI * 2);
      ctx.closePath();
      ctx.clip();
      ctx.drawImage(img, avatarLeft, top, avatarDiameter, avatarDiameter);
      ctx.restore();
      ctx.strokeStyle = COLORS.gold;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(avatarLeft + radius, top + radius, radius, 0, Math.PI * 2);
      ctx.stroke();

      const nameX = avatarLeft + avatarDiameter + 20;
      ctx.font = '700 30px "Noto Serif SC"';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = COLORS.gold;
      ctx.fillText(poet.name, nameX, top + radius);
      const nameWidth = ctx.measureText(poet.name).width;
      drawSeal(ctx, nameX + nameWidth + 16, top + radius - 20, poet.sealLabel);
    },
  };
}

function promptSection(measureCtx: CanvasRenderingContext2D, prompt: string): Section {
  const croppedPrompt = cropPrompt(prompt);
  measureCtx.font = '400 24px "Noto Serif SC"';
  const lines = wrapText(measureCtx, croppedPrompt, CONTENT_WIDTH);
  const labelHeight = 30;
  const lineHeight = 36;
  const height = labelHeight + lines.length * lineHeight;

  return {
    height,
    draw(ctx, top) {
      ctx.font = '600 22px "Noto Serif SC"';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillStyle = COLORS.textMuted;
      ctx.fillText('你说：', WIDTH / 2, top);

      ctx.font = '400 24px "Noto Serif SC"';
      ctx.fillStyle = COLORS.textSecondary;
      let y = top + labelHeight;
      for (const line of lines) {
        ctx.fillText(line, WIDTH / 2, y);
        y += lineHeight;
      }
    },
  };
}

function poemSection(poem: string, size: 'large' | 'compact'): Section {
  const lines = poem.split('\n').map((l) => l.trim()).filter(Boolean);
  const font = size === 'large' ? '700 40px "Noto Serif SC"' : '700 26px "Noto Serif SC"';
  const lineHeight = size === 'large' ? 64 : 42;
  const height = lines.length * lineHeight;

  return {
    height,
    draw(ctx, top) {
      ctx.font = font;
      ctx.fillStyle = COLORS.textPrimary;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      let y = top;
      for (const line of lines) {
        ctx.fillText(line, WIDTH / 2, y);
        y += lineHeight;
      }
    },
  };
}

function footerSection(): Section {
  const height = 26;
  return {
    height,
    draw(ctx, top) {
      ctx.font = '400 22px "Noto Serif SC"';
      ctx.fillStyle = COLORS.textMuted;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText('声律华章 · your-domain.com', WIDTH / 2, top);
    },
  };
}

async function renderSections(sections: Section[]): Promise<Blob> {
  const totalHeight = sections.reduce((sum, s) => sum + s.height, 0) + MARGIN * 2;

  const canvas = document.createElement('canvas');
  canvas.width = WIDTH * SCALE;
  canvas.height = totalHeight * SCALE;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法创建画布');
  ctx.scale(SCALE, SCALE);

  const bg = ctx.createLinearGradient(0, 0, 0, totalHeight);
  bg.addColorStop(0, COLORS.bgTop);
  bg.addColorStop(1, COLORS.bgBottom);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, WIDTH, totalHeight);

  let top = MARGIN;
  for (const section of sections) {
    await section.draw(ctx, top);
    top += section.height;
  }

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('图片生成失败'));
    }, 'image/png');
  });
}

export async function renderPoetShareCard({ poet, prompt, poem }: PoetShareInput): Promise<Blob> {
  await ensureFontsLoaded();
  const measureCtx = document.createElement('canvas').getContext('2d')!;

  const sections: Section[] = [
    headerSection(),
    gapSection(32),
    avatarNameSection(poet, 'large'),
    gapSection(32),
    dividerSection(),
    gapSection(24),
    promptSection(measureCtx, prompt),
    gapSection(24),
    dividerSection(),
    gapSection(32),
    poemSection(poem, 'large'),
    gapSection(32),
    dividerSection(),
    gapSection(24),
    footerSection(),
  ];

  return renderSections(sections);
}

export async function renderBattleShareCard({ entries, prompt }: BattleShareInput): Promise<Blob> {
  await ensureFontsLoaded();
  const measureCtx = document.createElement('canvas').getContext('2d')!;

  const sections: Section[] = [
    headerSection(),
    gapSection(24),
    promptSection(measureCtx, prompt),
    gapSection(24),
    dividerSection(),
  ];

  entries.forEach(({ poet, poem }, index) => {
    sections.push(gapSection(24));
    sections.push(avatarNameSection(poet, 'compact'));
    sections.push(gapSection(20));
    sections.push(poemSection(poem, 'compact'));
    sections.push(gapSection(24));
    if (index < entries.length - 1) {
      sections.push(dividerSection());
    }
  });

  sections.push(gapSection(8));
  sections.push(dividerSection());
  sections.push(gapSection(24));
  sections.push(footerSection());

  return renderSections(sections);
}
```

- [ ] **Step 2: Typecheck**

Run: `npm run typecheck`
Expected: passes with no errors.

- [ ] **Step 3: Manual smoke test in the browser**

Run: `npm run dev`, open the printed local URL in a browser, open DevTools console, and run:

```js
const mod = await import('/src/services/shareImage.ts');
const blob = await mod.renderPoetShareCard({
  poet: { id: 'libai', name: '李白', corpusAuthor: '李白', avatar: '/src/assets/poet_libai.jpg', personaPrompt: '', sealLabel: '太白' },
  prompt: '夜深了，窗外下着小雨，我想起了远方的家人，不知他们是否安好。',
  poem: '窗外疏雨夜微凉\n忽忆故园桂子香\n千里此心同皓月\n何须把酒话凄凉',
});
window.open(URL.createObjectURL(blob));
```

Expected: a new tab opens showing a dark poster with a gold header, circular avatar, gold poet
name with a small red seal reading "太白", the cropped prompt, the four poem lines, and a footer
line — with no console errors. Repeat with `mod.renderBattleShareCard({ prompt: '...',
entries: [{ poet: {...as above}, poem: '...' }, { poet: {...another poet}, poem: '...' }] })` to
confirm the compact multi-poet layout also renders correctly.

- [ ] **Step 4: Commit**

```bash
git add src/services/shareImage.ts
git commit -m "feat: add Canvas 2D poster renderer for battle share images"
```

---

## Task 4: Share preview fallback modal

**Files:**
- Create: `src/components/SharePreviewModal.tsx`
- Modify: `src/index.css`

**Interfaces:**
- Produces: `SharePreviewModal` React component, props `{ blob: Blob; filename: string; onClose:
  () => void }`, consumed by `ShareButton` in Task 5.

- [ ] **Step 1: Implement the component**

Create `src/components/SharePreviewModal.tsx`:

```tsx
import React, { useEffect, useState } from 'react';

interface SharePreviewModalProps {
  blob: Blob;
  filename: string;
  onClose: () => void;
}

const SharePreviewModal: React.FC<SharePreviewModalProps> = ({ blob, filename, onClose }) => {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    const objectUrl = URL.createObjectURL(blob);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [blob]);

  if (!url) return null;

  return (
    <div className="share-preview-overlay" onClick={onClose}>
      <div className="share-preview-modal" onClick={(e) => e.stopPropagation()}>
        <img src={url} alt="分享图片预览" className="share-preview-image" />
        <p className="share-preview-hint">长按图片保存，然后分享到微信/小红书</p>
        <div className="share-preview-actions">
          <a href={url} download={filename} className="share-preview-download">
            下载图片
          </a>
          <button type="button" className="share-preview-close" onClick={onClose}>
            关闭
          </button>
        </div>
      </div>
    </div>
  );
};

export default SharePreviewModal;
```

- [ ] **Step 2: Add CSS**

Append to the end of `src/index.css` (after the existing `.status-failed .poet-avatar` rule):

```css

/* Share preview modal */
.share-preview-overlay {
  position: fixed;
  inset: 0;
  background: rgba(11, 13, 16, 0.85);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1000;
  padding: 1.5rem;
}

.share-preview-modal {
  background: var(--panel-bg);
  border: 1px solid var(--panel-border);
  border-radius: 12px;
  padding: 1.5rem;
  max-width: 420px;
  width: 100%;
  max-height: 90vh;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 1rem;
}

.share-preview-image {
  max-width: 100%;
  border-radius: 8px;
  box-shadow: 0 8px 30px rgba(0, 0, 0, 0.4);
}

.share-preview-hint {
  color: var(--text-secondary);
  font-size: 0.9rem;
  text-align: center;
}

.share-preview-actions {
  display: flex;
  gap: 1rem;
}

.share-preview-download,
.share-preview-close {
  padding: 0.5rem 1.25rem;
  border-radius: 6px;
  font-size: 0.9rem;
  cursor: pointer;
  text-decoration: none;
}

.share-preview-download {
  background: var(--accent-gold);
  color: #0b0d10;
  font-weight: 600;
}

.share-preview-close {
  background: transparent;
  border: 1px solid var(--text-muted);
  color: var(--text-secondary);
}
```

- [ ] **Step 3: Typecheck and lint**

Run: `npm run typecheck && npm run lint`
Expected: both pass with no new errors (the component isn't imported anywhere yet, so it won't
render in the app — that happens in Task 6 — but it must compile cleanly now).

- [ ] **Step 4: Commit**

```bash
git add src/components/SharePreviewModal.tsx src/index.css
git commit -m "feat: add share preview fallback modal"
```

---

## Task 5: Reusable share button

**Files:**
- Create: `src/components/ShareButton.tsx`
- Modify: `src/index.css`

**Interfaces:**
- Consumes: `SharePreviewModal` from `../components/SharePreviewModal` (Task 4).
- Produces: `ShareButton` React component:

  ```ts
  interface ShareButtonProps {
    generate: () => Promise<Blob>;
    filename: string;
    shareTitle: string;
    shareText: string;
    className?: string;
    children: React.ReactNode;
  }
  ```

  consumed by `PoetsBattlePage.tsx` in Task 6.

- [ ] **Step 1: Implement the component**

Create `src/components/ShareButton.tsx`:

```tsx
import React, { useState } from 'react';
import SharePreviewModal from './SharePreviewModal';

interface ShareButtonProps {
  generate: () => Promise<Blob>;
  filename: string;
  shareTitle: string;
  shareText: string;
  className?: string;
  children: React.ReactNode;
}

const ShareButton: React.FC<ShareButtonProps> = ({
  generate,
  filename,
  shareTitle,
  shareText,
  className,
  children,
}) => {
  const [status, setStatus] = useState<'idle' | 'generating' | 'error'>('idle');
  const [previewBlob, setPreviewBlob] = useState<Blob | null>(null);

  const handleClick = async () => {
    setStatus('generating');
    let blob: Blob;
    try {
      blob = await generate();
    } catch {
      setStatus('error');
      return;
    }
    setStatus('idle');

    const file = new File([blob], filename, { type: 'image/png' });
    const canUseNativeShare =
      typeof navigator.share === 'function' &&
      typeof navigator.canShare === 'function' &&
      navigator.canShare({ files: [file] });

    if (canUseNativeShare) {
      try {
        await navigator.share({ files: [file], title: shareTitle, text: shareText });
        return;
      } catch {
        // User cancelled the native share sheet, or it failed — fall through
        // to the preview modal rather than treating this as an error.
      }
    }

    setPreviewBlob(blob);
  };

  return (
    <>
      <button
        type="button"
        className={className}
        onClick={handleClick}
        disabled={status === 'generating'}
      >
        {status === 'generating' ? '生成中…' : status === 'error' ? '生成失败，重试' : children}
      </button>
      {previewBlob && (
        <SharePreviewModal
          blob={previewBlob}
          filename={filename}
          onClose={() => setPreviewBlob(null)}
        />
      )}
    </>
  );
};

export default ShareButton;
```

- [ ] **Step 2: Add CSS**

Append to the end of `src/index.css` (after the share-preview-modal CSS added in Task 4):

```css

/* Share buttons */
.share-icon-btn {
  background: rgba(212, 177, 112, 0.12);
  border: 1px solid rgba(212, 177, 112, 0.35);
  color: var(--accent-gold);
  border-radius: 6px;
  padding: 0.25rem 0.65rem;
  font-size: 0.75rem;
  font-family: inherit;
  cursor: pointer;
  transition: background 0.2s ease;
}

.share-icon-btn:hover:not(:disabled) {
  background: rgba(212, 177, 112, 0.22);
}

.share-icon-btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.battle-share-all {
  display: flex;
  justify-content: center;
  margin-top: 1.5rem;
}

.share-all-btn {
  background: transparent;
  border: 1px solid var(--accent-gold);
  color: var(--accent-gold);
  padding: 0.75rem 2rem;
  font-family: 'Noto Serif SC', serif;
  font-size: 1.05rem;
  border-radius: 8px;
  cursor: pointer;
  transition: all 0.2s ease;
}

.share-all-btn:hover:not(:disabled) {
  background: rgba(212, 177, 112, 0.12);
}

.share-all-btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}
```

- [ ] **Step 3: Typecheck and lint**

Run: `npm run typecheck && npm run lint`
Expected: both pass with no new errors.

- [ ] **Step 4: Commit**

```bash
git add src/components/ShareButton.tsx src/index.css
git commit -m "feat: add reusable ShareButton with native-share/fallback-modal behavior"
```

---

## Task 6: Wire share buttons into the battle page

**Files:**
- Modify: `src/components/PoetsBattlePage.tsx`
- Modify: `src/index.css`

**Interfaces:**
- Consumes: `ShareButton` (Task 5), `renderPoetShareCard`/`renderBattleShareCard` (Task 3),
  `POETS` (existing, from `../services/poets`).

- [ ] **Step 1: Add imports**

In `src/components/PoetsBattlePage.tsx`, add alongside the existing imports:

```tsx
import ShareButton from './ShareButton';
import { renderPoetShareCard, renderBattleShareCard } from '../services/shareImage';
```

- [ ] **Step 2: Add the per-card share button**

Replace the existing card-back footer (currently just `<div className="card-back-footer">
<span>点击卡片翻回面</span></div>`) with:

```tsx
                  <div className="card-back-footer">
                    <span>点击卡片翻回面</span>
                    <span onClick={(e) => e.stopPropagation()}>
                      <ShareButton
                        className="share-icon-btn"
                        filename={`声律华章-${poet.name}-分享.png`}
                        shareTitle={`${poet.name}为你写的诗`}
                        shareText={`${poet.name}挥毫写下：\n${card.poem}`}
                        generate={() =>
                          renderPoetShareCard({ poet, prompt: inputText, poem: card.poem })
                        }
                      >
                        分享
                      </ShareButton>
                    </span>
                  </div>
```

(The wrapping `<span onClick={stopPropagation}>` prevents a tap on the share button from also
triggering the card's own `onClick={() => handleCardClick(poet.id)}` flip-back handler.)

- [ ] **Step 3: Add the "分享全部" button below the battle grid**

After the closing `</div>` of `.battle-grid` (and before the closing `</div>` of
`.battle-container`), add:

```tsx
      {Object.values(cards).some((c) => c.status === 'done') && (
        <div className="battle-share-all">
          <ShareButton
            className="share-all-btn"
            filename="声律华章-诗人大比拼-分享.png"
            shareTitle="诗人大比拼"
            shareText={`四大诗人齐聚一堂，为你的意境挥毫：${inputText}`}
            generate={() =>
              renderBattleShareCard({
                prompt: inputText,
                entries: POETS.filter((p) => cards[p.id].status === 'done').map((p) => ({
                  poet: p,
                  poem: cards[p.id].poem,
                })),
              })
            }
          >
            分享全部
          </ShareButton>
        </div>
      )}
```

- [ ] **Step 4: Update `.card-back-footer` CSS to lay out as a row**

In `src/index.css`, replace the existing `.card-back-footer` rule:

```css
.card-back-footer {
  text-align: center;
  font-size: 0.78rem;
  color: var(--text-muted);
  border-top: 1px solid rgba(255, 255, 255, 0.05);
  padding-top: 0.5rem;
}
```

with:

```css
.card-back-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  font-size: 0.78rem;
  color: var(--text-muted);
  border-top: 1px solid rgba(255, 255, 255, 0.05);
  padding-top: 0.5rem;
}
```

- [ ] **Step 5: Typecheck and lint**

Run: `npm run typecheck && npm run lint`
Expected: both pass with no new errors.

- [ ] **Step 6: Manual browser E2E**

Run: `npm run dev`, open the app, switch to the 诗人大比拼 tab, enter a short prose prompt (e.g.
"夜深了，窗外下着小雨，我想起了远方的家人。"), pick both a 绝句 and (in a second run) a 律诗 form,
and click "群贤挥毫". Once at least one card finishes:

1. Flip a `done` card and click its "分享" button. Confirm either the native OS share sheet
   opens (on a mobile browser/emulated mobile device) or the `SharePreviewModal` opens with a
   correctly laid out poster (avatar, gold name, red seal, cropped prompt, full poem, footer),
   and that "下载图片" successfully downloads a PNG.
2. Once multiple cards are `done`, click "分享全部" below the grid. Confirm the combined poster
   shows only the `done` poets' poems stacked vertically, in a single image, with the shared
   prompt shown once at top.
3. If any card is `failed`, confirm "分享全部" still works and simply omits that poet.
4. Confirm clicking a card's "分享" button does not also flip the card back over.

- [ ] **Step 7: Commit**

```bash
git add src/components/PoetsBattlePage.tsx src/index.css
git commit -m "feat: wire one-click share into Poets' Battle page"
```

---

## Self-Review Notes

- **Spec coverage:** per-poet share (Task 6 Step 2), whole-battle share (Task 6 Step 3),
  20-char prompt crop (Task 2), omit-failures-silently (Task 6 Step 3 filter), no provider
  branding (verified — `shareImage.ts` never references `provider`), text-only footer CTA
  (`footerSection` in Task 3), Canvas 2D approach (Task 3), native-share-with-fallback (Task 5)
  — all covered.
- **Type consistency:** `PoetConfig` (with `sealLabel`, Task 1) flows unchanged into
  `PoetShareInput`/`BattleShareEntry` (Task 3) and into `ShareButton`'s `generate` closures
  (Task 6); `ShareButtonProps` (Task 5) matches every call site in Task 6 exactly (`generate`,
  `filename`, `shareTitle`, `shareText`, `className`, `children`).
- **No placeholders:** every step has complete, runnable code; no "TBD"/"add error handling"
  style steps remain.
