# Mini Program Port — Phase 1 (packages/core + checker-only Taro app) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Extract the platform-agnostic rhythm engine into an `npm` workspace (`packages/core`) consumed by the existing web app unchanged, then stand up a WeChat 小程序 (Taro + React) that imports it and ships the deterministic 格律检测 checker — no AI generation yet.

**Architecture:** `packages/core` becomes the single source of truth for `rhythmEngine.ts`, `pingshui.ts`, `poemParser.ts`, `intentDetector.ts` and their types. The existing web app (`src/`) is refactored to import from `@poetry/core` via a path alias instead of relative `./utils/*` paths — behavior must not change. A new `miniprogram/` Taro app imports the same `@poetry/core` package and implements a checker-only UI: input box → live intent detection → per-character 格律 report.

**Tech Stack:** npm workspaces, TypeScript (bundler moduleResolution + path aliases, no build step for `packages/core`), Vite (web, existing), Taro 3.x with React + TypeScript (mini program), WeChat DevTools (manual verification — this plan cannot run it headlessly).

**Full design:** see `docs/superpowers/specs/2026-07-05-tencent-miniprogram-port-design.md`. This plan implements only that design's Phase 1 milestone (risk #5): "the `packages/core` extraction plus one working end-to-end page (rhythm checker only, no AI) before building out the generation UI." AI generation, RAG, CloudBase functions, compliance, and CI are separate future plans, not part of this one.

## Global Constraints

- `packages/core/src/pingshui.ts` (~160k lines, generated data) must be moved with `git mv`, never read or rewritten wholesale — CLAUDE.md flags it as expensive to load and never hand-edited.
- Every task that touches `rhythmEngine.ts`, `poemParser.ts`, or `pingshui.ts` must leave `npm run test` passing with the exact same pass/fail output as before the task (this is the project's own regression gate — CLAUDE.md: "Add cases there when you touch the engine").
- `npm run check` (lint + typecheck + test) must pass at the end of every task that touches `src/` or `packages/core/`.
- TypeScript style in `packages/core` mirrors the existing `tsconfig.app.json` conventions: `verbatimModuleSyntax` (use `import type` for type-only imports), `noUnusedLocals`/`noUnusedParameters`, `erasableSyntaxOnly`, `moduleResolution: bundler`.
- Do not modify `functions/`, `firestore.rules`, `firestore.indexes.json`, or any CloudBase/CI file in this plan — out of scope for Phase 1.
- UI strings stay in Chinese, matching the rest of the codebase.

---

### Task 1: Extract `rhythmEngine.ts` + `pingshui.ts` into `packages/core`

**Files:**
- Create: `packages/core/package.json`, `packages/core/tsconfig.json`, `packages/core/src/index.ts`
- Move: `src/utils/rhythmEngine.ts` → `packages/core/src/rhythmEngine.ts`
- Move: `src/data/pingshui.ts` → `packages/core/src/pingshui.ts`
- Move: `src/utils/testEngine.ts` → `packages/core/src/testEngine.ts`
- Modify: `package.json` (root), `tsconfig.app.json`, `vite.config.ts`, `src/App.tsx`, `src/types/index.ts`, `.claude/settings.json`

**Interfaces:**
- Produces: `@poetry/core` resolvable module exporting everything currently exported by `rhythmEngine.ts` (`checkPoem`, `getExpectedTones`, `parsePoemText`, `CharDetails`, `LineDetails`, `CheckResult`) and by `pingshui.ts` (`PINGSHUI_DICT`, `RhymeEntry`). Later tasks import from this same path.

- [ ] **Step 1: Create the workspace scaffold**

Create `packages/core/package.json`:

```json
{
  "name": "@poetry/core",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "main": "./src/index.ts",
  "types": "./src/index.ts"
}
```

Create `packages/core/tsconfig.json`:

```json
{
  "compilerOptions": {
    "target": "es2023",
    "lib": ["ES2023"],
    "module": "esnext",
    "skipLibCheck": true,
    "moduleResolution": "bundler",
    "allowImportingTsExtensions": true,
    "verbatimModuleSyntax": true,
    "moduleDetection": "force",
    "noEmit": true,
    "noUnusedLocals": true,
    "noUnusedParameters": true,
    "erasableSyntaxOnly": true,
    "noFallthroughCasesInSwitch": true
  },
  "include": ["src"]
}
```

- [ ] **Step 2: Move the files with `git mv` (preserves history, avoids reading the 160k-line data file)**

Run:
```bash
mkdir -p packages/core/src
git mv src/data/pingshui.ts packages/core/src/pingshui.ts
git mv src/utils/rhythmEngine.ts packages/core/src/rhythmEngine.ts
git mv src/utils/testEngine.ts packages/core/src/testEngine.ts
```

- [ ] **Step 3: Fix the internal import inside the moved engine file**

In `packages/core/src/rhythmEngine.ts`, change line 1:

```ts
import { PINGSHUI_DICT } from '../data/pingshui';
```
to:
```ts
import { PINGSHUI_DICT } from './pingshui';
```

- [ ] **Step 4: Create the package barrel**

Create `packages/core/src/index.ts`:

```ts
export * from './rhythmEngine';
export * from './pingshui';
```

- [ ] **Step 5: Register the workspace and the path alias**

In root `package.json`, add a `workspaces` key (alongside the existing top-level keys, e.g. right after `"private": true,`):

```json
"workspaces": ["packages/*"],
```

And change the `test` script from:
```json
"test": "tsx src/utils/testEngine.ts",
```
to:
```json
"test": "tsx packages/core/src/testEngine.ts",
```

In `tsconfig.app.json`, add a `paths` entry inside `compilerOptions` (after `"moduleResolution": "bundler",`):

```json
"paths": {
  "@poetry/core": ["./packages/core/src/index.ts"]
},
```

In `vite.config.ts`, add a resolver alias:

```ts
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'node:path'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@poetry/core': path.resolve(__dirname, 'packages/core/src/index.ts'),
    },
  },
})
```

- [ ] **Step 6: Update the one web-app consumer of `rhythmEngine` (`App.tsx`)**

In `src/App.tsx`, change:
```ts
import { checkPoem } from './utils/rhythmEngine';
```
to:
```ts
import { checkPoem } from '@poetry/core';
```

- [ ] **Step 7: Repoint `src/types/index.ts`'s re-export at the new location**

`src/types/index.ts` currently has, as its first line:
```ts
export type { CharDetails, LineDetails, CheckResult } from '../utils/rhythmEngine';
```
Change it to:
```ts
export type { CharDetails, LineDetails, CheckResult } from '@poetry/core';
```
(This is a temporary bridge — Task 2 deletes this file entirely once its remaining contents also move.)

- [ ] **Step 8: Update the PostToolUse auto-test hook's file patterns**

In `.claude/settings.json`, the hook command matches on `*src/utils/rhythmEngine.ts|*src/utils/poemParser.ts|*src/data/pingshui.ts`. Update the two paths that moved in this task:

Change:
```
case "$f" in *src/utils/rhythmEngine.ts|*src/utils/poemParser.ts|*src/data/pingshui.ts) echo "[auto-test] engine file changed: $f"; npm run test ;; *) : ;; esac;
```
to:
```
case "$f" in *packages/core/src/rhythmEngine.ts|*src/utils/poemParser.ts|*packages/core/src/pingshui.ts) echo "[auto-test] engine file changed: $f"; npm run test ;; *) : ;; esac;
```
(`poemParser.ts`'s path is left as-is here — it moves in Task 2, which updates this same line again.)

- [ ] **Step 9: Install and verify**

```bash
npm install
npm run test
```
Expected: identical output to before this task — `🎉 所有单元测试顺利通过！引擎算法 100% 符合格律规范。`, no `❌` lines.

```bash
npm run typecheck
npm run lint
npm run build
```
Expected: all four commands exit 0, no new errors.

- [ ] **Step 10: Commit**

```bash
git add -A
git commit -m "$(cat <<'EOF'
Extract rhythmEngine + pingshui into packages/core workspace

First step of the Tencent 小程序 port (docs/superpowers/specs/2026-07-05-tencent-miniprogram-port-design.md):
pulls the platform-agnostic engine out of src/ so both the web app and
the upcoming Taro app can import it as @poetry/core.

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 2: Extract `poemParser.ts` + `intentDetector.ts` + remaining shared types into `packages/core`

**Files:**
- Move: `src/utils/poemParser.ts` → `packages/core/src/poemParser.ts`
- Move: `src/utils/intentDetector.ts` → `packages/core/src/intentDetector.ts`
- Create: `packages/core/src/types.ts`
- Delete: `src/types/index.ts`
- Modify: `packages/core/src/index.ts`, `src/App.tsx`, `src/components/ResultsPanel.tsx`, `src/components/PoemRenderer.tsx`, `src/components/SmartComposer.tsx`, `src/components/GenerationPanel.tsx`, `src/services/agenticLoop.ts`, `src/services/geminiService.ts`, `.claude/settings.json`

**Interfaces:**
- Consumes: `@poetry/core` module set up in Task 1.
- Produces: `@poetry/core` now additionally exports `detectIntent`, `countChinese`, `Intent`, `FORM_BY_COUNT`, `PoemFormInfo`, `PROSE_CHAR_LIMIT` (from `intentDetector.ts`); `extractPoem`, `TEMPLATES` (from `poemParser.ts`); `Template`, `PoemForm`, `FORM_LABELS`, `PoemReference`, `AgenticIteration`, `AgenticLoopResult`, `AgenticLoopProgress` (from `types.ts`). This is the full, stable `@poetry/core` surface Phase 2 (AI/generation) and the Taro app build against.

- [ ] **Step 1: Move the files**

```bash
git mv src/utils/poemParser.ts packages/core/src/poemParser.ts
git mv src/utils/intentDetector.ts packages/core/src/intentDetector.ts
```

- [ ] **Step 2: Create `packages/core/src/types.ts`**

Copy the contents of (soon to be deleted) `src/types/index.ts`, **dropping its first line** (the `CharDetails`/`LineDetails`/`CheckResult` re-export — those are already exported directly from `rhythmEngine.ts` via the barrel, so re-exporting them here again would collide with `index.ts`'s `export * from './rhythmEngine'`):

```ts
export interface Template {
  name: string;
  desc: string;
  content: string;
}

export type PoemForm = '5-jueju' | '7-jueju' | '5-lushi' | '7-lushi';

export const FORM_LABELS: Record<PoemForm, string> = {
  '5-jueju': '五言绝句 (共4句，每句5字)',
  '7-jueju': '七言绝句 (共4句，每句7字)',
  '5-lushi': '五言律诗 (共8句，每句5字，第3-4句、第5-6句对仗)',
  '7-lushi': '七言律诗 (共8句，每句7字，第3-4句、第5-6句对仗)'
};

// A classical line retrieved from the vector store for RAG grounding / 知音.
export interface PoemReference {
  text: string;
  title: string;
  author: string;
  dynasty: string;
  source: string;
  distance?: number;
}

// Agentic loop types
export interface AgenticIteration {
  round: number;
  poem: string;
  errors: string[];
  isValid: boolean;
}

export interface AgenticLoopResult {
  finalPoem: string;
  fullMarkdown: string;
  iterations: AgenticIteration[];
  totalRounds: number;
  isFullyValid: boolean;
  references: PoemReference[];
}

export interface AgenticLoopProgress {
  currentRound: number;
  maxRounds: number;
  status: 'retrieving' | 'generating' | 'verifying' | 'fixing' | 'done' | 'failed';
  message: string;
  iterations: AgenticIteration[];
  streamedMarkdown: string;
}
```

- [ ] **Step 3: Fix the two moved files' internal imports**

In `packages/core/src/poemParser.ts`, change:
```ts
import type { Template } from '../types';
```
to:
```ts
import type { Template } from './types';
```

In `packages/core/src/intentDetector.ts`, change:
```ts
import type { PoemForm } from '../types';
```
to:
```ts
import type { PoemForm } from './types';
```

- [ ] **Step 4: Update the package barrel**

`packages/core/src/index.ts` becomes:

```ts
export * from './rhythmEngine';
export * from './pingshui';
export * from './types';
export * from './intentDetector';
export * from './poemParser';
```

- [ ] **Step 5: Delete the now-empty bridge file**

```bash
rm src/types/index.ts
rmdir src/types 2>/dev/null || true
```

- [ ] **Step 6: Update `src/App.tsx`**

Change:
```ts
import { checkPoem } from '@poetry/core';
import { detectIntent } from './utils/intentDetector';
import { TEMPLATES } from './utils/poemParser';
import Header from './components/Header';
import SmartComposer from './components/SmartComposer';
import ResultsPanel from './components/ResultsPanel';
import GenerationPanel from './components/GenerationPanel';
import type { CheckResult, PoemForm } from './types';
```
to:
```ts
import { checkPoem, detectIntent, TEMPLATES } from '@poetry/core';
import Header from './components/Header';
import SmartComposer from './components/SmartComposer';
import ResultsPanel from './components/ResultsPanel';
import GenerationPanel from './components/GenerationPanel';
import type { CheckResult, PoemForm } from '@poetry/core';
```

- [ ] **Step 7: Update `src/components/ResultsPanel.tsx`**

Change:
```ts
import type { CheckResult } from '../types';
```
to:
```ts
import type { CheckResult } from '@poetry/core';
```

- [ ] **Step 8: Update `src/components/PoemRenderer.tsx`**

Change:
```ts
import type { CheckResult } from '../types';
```
to:
```ts
import type { CheckResult } from '@poetry/core';
```

- [ ] **Step 9: Update `src/components/SmartComposer.tsx`**

Change:
```ts
import type { Template, PoemForm } from '../types';
import type { Intent } from '../utils/intentDetector';
import { PROSE_CHAR_LIMIT } from '../utils/intentDetector';
```
to:
```ts
import type { Template, PoemForm, Intent } from '@poetry/core';
import { PROSE_CHAR_LIMIT } from '@poetry/core';
```

- [ ] **Step 10: Update `src/components/GenerationPanel.tsx`**

Change:
```ts
import { extractPoem } from '../utils/poemParser';
import { FORM_LABELS } from '../types';
import type { PoemForm, AgenticLoopProgress, PoemReference } from '../types';
```
to:
```ts
import { extractPoem, FORM_LABELS } from '@poetry/core';
import type { PoemForm, AgenticLoopProgress, PoemReference } from '@poetry/core';
```

- [ ] **Step 11: Update `src/services/agenticLoop.ts`**

Change:
```ts
import { checkPoem } from '../utils/rhythmEngine';
import { extractPoem } from '../utils/poemParser';
import {
  buildGeneratePrompt,
  buildCorrectionPrompt,
  generateStream,
  generateContent,
  retrieveSimilar,
} from './geminiService';
import type { PoemForm, AgenticLoopProgress, AgenticLoopResult, AgenticIteration } from '../types';
```
to:
```ts
import { checkPoem, extractPoem } from '@poetry/core';
import {
  buildGeneratePrompt,
  buildCorrectionPrompt,
  generateStream,
  generateContent,
  retrieveSimilar,
} from './geminiService';
import type { PoemForm, AgenticLoopProgress, AgenticLoopResult, AgenticIteration } from '@poetry/core';
```

- [ ] **Step 12: Update `src/services/geminiService.ts`**

Change:
```ts
import type { PoemForm, AgenticIteration, PoemReference } from '../types';
import { FORM_LABELS } from '../types';
```
to:
```ts
import type { PoemForm, AgenticIteration, PoemReference } from '@poetry/core';
import { FORM_LABELS } from '@poetry/core';
```

- [ ] **Step 13: Update the PostToolUse hook's remaining path**

In `.claude/settings.json`, change:
```
case "$f" in *packages/core/src/rhythmEngine.ts|*src/utils/poemParser.ts|*packages/core/src/pingshui.ts) echo "[auto-test] engine file changed: $f"; npm run test ;; *) : ;; esac;
```
to:
```
case "$f" in *packages/core/src/rhythmEngine.ts|*packages/core/src/poemParser.ts|*packages/core/src/pingshui.ts) echo "[auto-test] engine file changed: $f"; npm run test ;; *) : ;; esac;
```

- [ ] **Step 14: Verify**

```bash
npm run check
```
Expected: lint, typecheck, and test all pass with no errors (test output identical to Task 1's baseline).

```bash
npm run build
npm run dev
```
Open the dev server in a browser, paste the 登鹳雀楼 template (already the default textarea content), and confirm the 校验报告 shows `● 格律合格` with 韵部 `十一尤` — i.e. the web app behaves identically to before this refactor. Stop the dev server (Ctrl-C) when done.

- [ ] **Step 15: Commit**

```bash
git add -A
git commit -m "$(cat <<'EOF'
Finish packages/core extraction: parser, intent detector, shared types

Completes the @poetry/core surface (checkPoem, detectIntent, extractPoem,
TEMPLATES, and all shared types) that both the web app and the upcoming
Taro mini program build against. src/types/index.ts is retired — its
content now lives in packages/core/src/types.ts.

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 3: Scaffold the Taro mini program and wire it to `@poetry/core`

**Files:**
- Create: `miniprogram/` (generated by the Taro CLI, then modified)
- Modify: `miniprogram/config/index.ts`, `miniprogram/tsconfig.json`

**Interfaces:**
- Consumes: `@poetry/core` (all exports from Task 1 + Task 2).
- Produces: a running Taro dev build (`npm run dev:weapp` inside `miniprogram/`) loadable in WeChat DevTools, with one page proving `checkPoem` from `@poetry/core` runs inside the mini program sandbox.

**Note on this task:** Taro's CLI (`@tarojs/cli`) init flow is interactive and its exact prompt wording can vary by installed version. The steps below name the *option* to pick at each prompt; if your installed CLI phrases a prompt differently, choose the option that matches the same intent (React, TypeScript, Vite, no CSS preprocessor).

- [ ] **Step 1: Run the Taro CLI scaffold from the repo root**

```bash
npx @tarojs/cli@latest init miniprogram
```

At the prompts, choose:
- 请选择编译工具 (compiler): **Vite** — keeps the mini program's bundler consistent with the web app's, and makes the `@poetry/core` alias config below match `vite.config.ts`'s style.
- 请选择框架 (framework): **React**
- 是否需要 TypeScript: **是 / Yes**
- 请选择 CSS 预处理器: **无 / None** — the existing app uses plain CSS, no need to introduce Sass/Less here.
- 是否需要额外的模板: skip / 不需要 (default)

This creates `miniprogram/` with its own `package.json`, `tsconfig.json`, `config/index.ts`, `src/app.config.ts`, `src/app.tsx`, and a default `src/pages/index/index.tsx`.

- [ ] **Step 2: Add the `@poetry/core` path alias for TypeScript**

Open `miniprogram/tsconfig.json` and add a `paths` entry inside `compilerOptions` (create the `compilerOptions` block's `paths` key if the generated file doesn't have one; if it already has a `baseUrl`, add alongside existing `paths` entries rather than replacing them):

```json
"paths": {
  "@poetry/core": ["../packages/core/src/index.ts"]
}
```

- [ ] **Step 3: Add the `@poetry/core` alias for Taro's Vite bundler**

Open `miniprogram/config/index.ts`. Add a `path` import at the top if not already present:

```ts
import path from 'node:path'
```

Then, inside the object passed to `defineConfig`, add (or extend if a `mini` key already exists) a `mini.vite.resolve.alias` entry:

```ts
mini: {
  vite: {
    resolve: {
      alias: {
        '@poetry/core': path.resolve(__dirname, '..', '..', 'packages', 'core', 'src', 'index.ts'),
      },
    },
  },
},
```

- [ ] **Step 4: Prove the import works — replace the default index page's body**

Open `miniprogram/src/pages/index/index.tsx`. Replace its contents with a minimal smoke test:

```tsx
import { View, Text } from '@tarojs/components'
import { checkPoem } from '@poetry/core'
import './index.css'

export default function Index() {
  const result = checkPoem('白日依山尽，黄河入海流。\n欲穷千里目，更上一层楼。')
  return (
    <View className='index'>
      <Text>{result.isValid ? `格律合格：${result.title}` : '未合格'}</Text>
    </View>
  )
}
```

- [ ] **Step 5: Install dependencies and build**

```bash
cd miniprogram
npm install
npm run dev:weapp
```
Expected: the build completes without module-resolution errors for `@poetry/core`, and Taro starts watching (leave it running or stop with Ctrl-C once the initial build succeeds — there's no headless way to confirm the simulator output from this shell).

- [ ] **Step 6: Manual verification (you, in WeChat DevTools — cannot be automated from this shell)**

Open WeChat DevTools → import project → select `miniprogram/dist` (the `dev:weapp` build output directory) → confirm the simulator renders the text `格律合格：五言绝句 (仄起首句不入韵)`. This confirms `@poetry/core`'s pure TypeScript logic runs correctly inside the mini program's JS runtime (which is not a browser — no DOM, no `window`), not just in Vite/Node.

- [ ] **Step 7: Commit**

```bash
cd ..
git add -A
git commit -m "$(cat <<'EOF'
Scaffold Taro mini program, wire @poetry/core alias

Proves the shared rhythm engine runs inside the WeChat mini program JS
runtime. UI is still just a smoke-test page — Task 4/5 build the real
checker UI.

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 4: Build the composer input + live intent banner (Taro)

**Files:**
- Create: `miniprogram/src/components/SmartComposer/index.tsx`, `miniprogram/src/components/SmartComposer/index.css`
- Modify: `miniprogram/src/pages/index/index.tsx`, `miniprogram/src/pages/index/index.css`

**Interfaces:**
- Consumes: `detectIntent`, `Intent`, `PROSE_CHAR_LIMIT` from `@poetry/core` (Task 2).
- Produces: `SmartComposer` component with props `{ inputText: string; intent: Intent; onTextChange: (text: string) => void }`. `index.tsx` owns `inputText` state and passes `detectIntent(inputText)` down — the same state shape `App.tsx` uses, so Task 5 can add `checkResult` alongside it without restructuring.

- [ ] **Step 1: Create the `SmartComposer` component**

Create `miniprogram/src/components/SmartComposer/index.tsx`:

```tsx
import { View, Textarea, Text } from '@tarojs/components'
import type { Intent } from '@poetry/core'
import { PROSE_CHAR_LIMIT } from '@poetry/core'
import './index.css'

interface SmartComposerProps {
  inputText: string
  intent: Intent
  onTextChange: (text: string) => void
}

export default function SmartComposer({ inputText, intent, onTextChange }: SmartComposerProps) {
  return (
    <View className='composer-card'>
      <View className='card-title'>
        <Text>智能诗笺</Text>
      </View>

      <Textarea
        className='composer-textarea'
        placeholder='输入一首诗，如「白日依山尽，黄河入海流……」'
        value={inputText}
        onInput={(e) => onTextChange(e.detail.value)}
      />

      <View className={`intent-banner intent-${intent.kind}`}>
        {intent.kind === 'empty' && (
          <Text className='intent-msg'>✍️ 输入一首诗，我来为你逐字校验格律。</Text>
        )}
        {intent.kind === 'prose' && (
          <Text className='intent-msg'>
            检测到 {intent.charCount} 字自由文本——本页暂只支持整首诗的格律校验（20/28/40/56 字）。
          </Text>
        )}
        {intent.kind === 'poem' && (
          <Text className='intent-msg'>
            ✓ 这看起来是一首 {intent.formInfo.label}（{intent.charCount} 字）——已在下方为你逐字校验格律。
          </Text>
        )}
        {intent.kind === 'too-long' && (
          <Text className='intent-msg intent-warn'>
            ⚠️ 文字偏长（{intent.charCount} 字，上限 {PROSE_CHAR_LIMIT} 字）。
          </Text>
        )}
      </View>
    </View>
  )
}
```

Create `miniprogram/src/components/SmartComposer/index.css`:

```css
.composer-card {
  display: flex;
  flex-direction: column;
  gap: 20px;
  padding: 24px;
  background: rgba(255, 255, 255, 0.06);
  border-radius: 16px;
}

.card-title {
  font-size: 32px;
  font-weight: 600;
}

.composer-textarea {
  width: 100%;
  min-height: 200px;
  font-size: 28px;
  line-height: 1.6;
}

.intent-banner {
  font-size: 24px;
  color: #a0a0b0;
}

.intent-warn {
  color: #fbbf24;
}
```

- [ ] **Step 2: Wire it into the index page, replacing the Task 3 smoke test**

Replace `miniprogram/src/pages/index/index.tsx` with:

```tsx
import { useState } from 'react'
import { View } from '@tarojs/components'
import { detectIntent } from '@poetry/core'
import SmartComposer from '../../components/SmartComposer'
import './index.css'

const DEFAULT_POEM = '白日依山尽，黄河入海流。\n欲穷千里目，更上一层楼。'

export default function Index() {
  const [inputText, setInputText] = useState(DEFAULT_POEM)
  const intent = detectIntent(inputText)

  return (
    <View className='app-container'>
      <SmartComposer inputText={inputText} intent={intent} onTextChange={setInputText} />
    </View>
  )
}
```

Update `miniprogram/src/pages/index/index.css` to a minimal page container:

```css
.app-container {
  display: flex;
  flex-direction: column;
  gap: 24px;
  padding: 24px;
}
```

- [ ] **Step 3: Build and verify**

```bash
cd miniprogram
npm run dev:weapp
```
Expected: build succeeds with no errors.

- [ ] **Step 4: Manual verification (WeChat DevTools)**

Reload the simulator. Confirm:
- The textarea shows the default 登鹳雀楼 text.
- The banner below it reads `✓ 这看起来是一首 五言绝句（20 字）——已在下方为你逐字校验格律。`
- Clearing the textarea shows the empty-state message; typing a short phrase like `你好` shows the prose message; typing something over 200 characters shows the too-long warning.

- [ ] **Step 5: Commit**

```bash
cd ..
git add -A
git commit -m "$(cat <<'EOF'
Add SmartComposer input + live intent banner to the mini program

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 5: Build the results report (rhyme info + per-character grid + errors) and wire end-to-end

**Files:**
- Create: `miniprogram/src/components/ResultsPanel/index.tsx`, `miniprogram/src/components/ResultsPanel/index.css`, `miniprogram/src/components/PoemRenderer/index.tsx`, `miniprogram/src/components/PoemRenderer/index.css`
- Modify: `miniprogram/src/pages/index/index.tsx`

**Interfaces:**
- Consumes: `checkPoem`, `CheckResult` from `@poetry/core`; `intent` from Task 4's `SmartComposer`.
- Produces: this is the last component of Phase 1 — no further tasks consume `ResultsPanel`/`PoemRenderer`.

`CharDetails.status` is one of `'ok' | 'error' | 'warning' | 'saved'` (from `packages/core/src/rhythmEngine.ts`). Mobile has no hover, so instead of `PoemRenderer.tsx`'s web CSS `:hover` tooltip, tapping a character toggles its detail inline below the line.

- [ ] **Step 1: Create `PoemRenderer`**

Create `miniprogram/src/components/PoemRenderer/index.tsx`:

```tsx
import { useState } from 'react'
import { View, Text } from '@tarojs/components'
import type { CheckResult, CharDetails } from '@poetry/core'
import './index.css'

interface PoemRendererProps {
  result: CheckResult
}

export default function PoemRenderer({ result }: PoemRendererProps) {
  const [selected, setSelected] = useState<CharDetails | null>(null)

  return (
    <View className='poem-rendering'>
      {result.lines.map((line, rIdx) => (
        <View key={rIdx} className='poem-line'>
          {line.chars.map((charCell, cIdx) => (
            <View
              key={cIdx}
              className={`char-box status-${charCell.status}`}
              onClick={() => setSelected(charCell)}
            >
              <Text className='char-literal'>{charCell.char}</Text>
              <Text className={`char-indicator ind-${charCell.pingshuiTones.includes('平') ? 'ping' : 'ze'}`}>
                {charCell.pingshuiTones.length > 0 ? charCell.pingshuiTones.join('/') : '通'}
              </Text>
            </View>
          ))}
          <Text className='line-punctuation'>{rIdx % 2 === 0 ? '，' : '。'}</Text>
        </View>
      ))}

      {selected && (
        <View className='char-detail'>
          <Text className='char-detail-title'>字：{selected.char}</Text>
          <Text>期望声律：{selected.expected}</Text>
          <Text>平水韵声：{selected.pingshuiTones.join('/') || '未收录 (通)'}</Text>
          <Text>古音属性：{selected.actualTones.join('/') || '无'}</Text>
          {selected.message && <Text className='char-detail-message'>{selected.message}</Text>}
        </View>
      )}
    </View>
  )
}
```

Create `miniprogram/src/components/PoemRenderer/index.css`:

```css
.poem-rendering {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.poem-line {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
}

.char-box {
  display: flex;
  flex-direction: column;
  align-items: center;
  width: 64px;
  height: 64px;
  justify-content: center;
  border-radius: 8px;
  margin-right: 6px;
  background: rgba(255, 255, 255, 0.08);
}

.status-ok {
  background: rgba(255, 255, 255, 0.08);
}

.status-saved {
  background: rgba(192, 132, 252, 0.18);
}

.status-error {
  background: rgba(248, 113, 113, 0.18);
}

.status-warning {
  background: rgba(251, 191, 36, 0.18);
}

.char-literal {
  font-size: 32px;
}

.char-indicator {
  font-size: 18px;
  color: #a0a0b0;
}

.line-punctuation {
  font-size: 32px;
  color: #a0a0b0;
  margin-left: 4px;
}

.char-detail {
  padding: 16px;
  background: rgba(255, 255, 255, 0.06);
  border-radius: 12px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.char-detail-title {
  font-weight: 600;
  color: #fbbf24;
}

.char-detail-message {
  color: #ffedd5;
  border-top: 1px solid rgba(255, 255, 255, 0.1);
  padding-top: 6px;
}
```

- [ ] **Step 2: Create `ResultsPanel`**

Create `miniprogram/src/components/ResultsPanel/index.tsx`:

```tsx
import { View, Text } from '@tarojs/components'
import type { CheckResult } from '@poetry/core'
import PoemRenderer from '../PoemRenderer'
import './index.css'

interface ResultsPanelProps {
  result: CheckResult
}

export default function ResultsPanel({ result }: ResultsPanelProps) {
  return (
    <View className='results-card'>
      <View className='card-title'>
        <Text>校验报告</Text>
        <Text className={result.isValid ? 'badge-valid' : 'badge-invalid'}>
          {result.isValid ? '● 格律合格' : '▲ 尚存出律'}
        </Text>
      </View>

      <View className='rhyme-info-panel'>
        <Text>识别款式：{result.title}</Text>
        <Text>所押韵部：{result.rhymeGroup}</Text>
      </View>

      <PoemRenderer result={result} />

      {result.errors.length > 0 ? (
        <View className='error-list'>
          {result.errors.map((err, i) => (
            <Text key={i} className='error-item'>⚠️ {err}</Text>
          ))}
        </View>
      ) : (
        <Text className='all-clear'>🎉 妙哉！整首诗声律工整，押韵和谐，符合近体诗格律规范。</Text>
      )}
    </View>
  )
}
```

Create `miniprogram/src/components/ResultsPanel/index.css`:

```css
.results-card {
  display: flex;
  flex-direction: column;
  gap: 20px;
  padding: 24px;
  background: rgba(255, 255, 255, 0.06);
  border-radius: 16px;
}

.card-title {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 32px;
  font-weight: 600;
}

.badge-valid {
  color: #4ade80;
  font-size: 24px;
}

.badge-invalid {
  color: #fbbf24;
  font-size: 24px;
}

.rhyme-info-panel {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 24px;
  color: #a0a0b0;
}

.error-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.error-item {
  font-size: 24px;
  color: #fbbf24;
}

.all-clear {
  text-align: center;
  color: #4ade80;
  font-size: 24px;
  padding: 16px 0;
}
```

- [ ] **Step 3: Wire `checkPoem` + `ResultsPanel` into the index page**

Replace `miniprogram/src/pages/index/index.tsx` with:

```tsx
import { useState, useEffect } from 'react'
import { View } from '@tarojs/components'
import { checkPoem, detectIntent } from '@poetry/core'
import type { CheckResult } from '@poetry/core'
import SmartComposer from '../../components/SmartComposer'
import ResultsPanel from '../../components/ResultsPanel'
import './index.css'

const DEFAULT_POEM = '白日依山尽，黄河入海流。\n欲穷千里目，更上一层楼。'

export default function Index() {
  const [inputText, setInputText] = useState(DEFAULT_POEM)
  const [checkResult, setCheckResult] = useState<CheckResult | null>(null)
  const intent = detectIntent(inputText)

  useEffect(() => {
    setCheckResult(intent.kind === 'poem' ? checkPoem(inputText) : null)
  }, [inputText, intent.kind])

  return (
    <View className='app-container'>
      <SmartComposer inputText={inputText} intent={intent} onTextChange={setInputText} />
      {checkResult && <ResultsPanel result={checkResult} />}
    </View>
  )
}
```

- [ ] **Step 4: Build**

```bash
cd miniprogram
npm run dev:weapp
```
Expected: build succeeds with no errors.

- [ ] **Step 5: Manual verification (WeChat DevTools) — the Phase 1 acceptance test**

Reload the simulator and check both of the design's example cases:

1. Default text (登鹳雀楼) → banner shows 五言绝句 recognized, `ResultsPanel` shows `● 格律合格`, 韵部 `十一尤`, no error list, the "妙哉" message shown. Tap a few characters in the grid and confirm the detail panel below updates with that character's 平水韵声/古音属性.
2. Replace the textarea content with this deliberately-broken example (exactly 20 Chinese characters total, so `detectIntent` still classifies it as a 五言绝句 and hands it to `checkPoem` — unlike `testEngine.ts`'s own bad-case fixture, which is 24 characters and would be classified as prose, never reaching the checker):
   `大漠孤烟直，长河落日。\n今天中午吃啥，明天喝稀饭。`
   (line lengths 5/4/6/5 — uneven, so `checkPoem` hits its own "各句字数不一致" guard.)
   → banner still shows `✓ 这看起来是一首 五言绝句（20 字）` (intent detection is count-only, per `intentDetector.ts`), but `ResultsPanel` shows `▲ 尚存出律` and one error: `各句字数不一致。第 1 句为 5 字，第 2 句为 4 字。` This confirms errors surface correctly even when `checkPoem`'s early-exit validation path fires (not just the deep per-character path exercised by case 1).

- [ ] **Step 6: Commit**

```bash
cd ..
git add -A
git commit -m "$(cat <<'EOF'
Wire checkPoem + results report into the mini program

Completes the Phase 1 milestone: a working, testable WeChat mini program
that checks 格律 end-to-end using the shared @poetry/core engine, with
no AI/backend dependency. AI generation, RAG, CloudBase functions, and
compliance work are separate follow-up plans.

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
EOF
)"
```

---

## What's deliberately not in this plan

Per the design doc, these are separate future plans, not gaps here:
- 混元/CloudBase AI+ integration, `agenticLoop.ts`'s model-client refactor, and the generation UI (design doc "Backend & LLM" section).
- RAG/知识库 grounding (design doc "RAG / retrieval" section) — including the open spike on whether it returns raw retrievable chunks.
- `budget-guard`/`hitl-logger` cloud functions, CloudBase database schema, and the WeChat content-security/AI-labeling compliance work (design doc "Data model, identity, compliance" section).
- CI/CD changes and `miniprogram-ci` automated publishing (design doc "Deployment & CI" section).
