# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

声律华章 — a client-only web app that validates classical Chinese poetry (近体诗) against
*Pingshui Yun* (《平水韵》) rhyme/tone rules, and uses Gemini to convert modern prose into
格律-compliant poems. Currently **Milestone 1**: all logic runs in the browser with zero
server compute. UI strings, comments, and docs are in Chinese.

## Commands

```bash
npm run dev        # Vite dev server with HMR
npm run build      # tsc -b (typecheck) then vite build → dist/
npm run lint       # oxlint (config in .oxlintrc.json)
npm run preview    # serve the production build locally
```

There is no `npm test` script. The validation engine has a standalone test harness at
`src/utils/testEngine.ts` (plain console asserts that `throw` on failure). Run it directly:

```bash
npx tsx src/utils/testEngine.ts
```

Deploy is Firebase Hosting (project `poetry-500709`, public dir `dist`):

```bash
npm run build && firebase deploy --only hosting
```

See `DEPLOY.md` for full deploy details (Firebase / Vercel / GitHub Pages).

## Architecture

Two independent subsystems meet in `App.tsx`:

### 1. The deterministic rhythm engine (`src/utils/rhythmEngine.ts`)
The heart of the app. `checkPoem(text)` is a pure function returning a `CheckResult` with
per-character analysis. Key behaviors to understand before editing:
- Supports only 4-line (绝句) or 8-line (律诗), 5- or 7-character lines. Other shapes return
  an error result early.
- `BASE_PATTERNS` defines the 4 canonical 5-char tone templates; `getExpectedTones()` derives
  7-char patterns (prepend 2 opposite tones) and extends 4→8 lines for 律诗.
- The pattern type (1–4) is **auto-detected** by scoring the first line's tones against each
  template — the poem's intended form is inferred, not user-specified.
- Tones come from `PINGSHUI_DICT` (`src/data/pingshui.ts`, ~160k lines, generated data — do
  not hand-edit). Each char maps to entries `{ t: 平/仄, o: 平/上/去/入, r: rhyme group }`.
  A char with multiple readings (多音字) is considered valid if *any* reading matches.
- Implements the real prosody rules: 孤平, 三平尾/三仄尾, 一三五不论/二四六分明 flexibility,
  拗救 (孤平自救 + 对句相救), 押韵 (rhyme group intersection across rhyming lines), and
  粘对 (失粘/失对). Each rule pushes Chinese strings into `errors[]` and sets per-char
  `status` (`ok`/`error`/`warning`/`saved`).
- `isValid` is computed by keyword-matching `errors[]` for hard-failure terms
  (错误/大忌/不符/落韵/失对/失粘). Warnings alone do not invalidate. If you add a new error
  message, make its severity match these keywords intentionally.

### 2. The agentic AI loop (`src/services/`)
Converts prose → compliant poem by closing the loop with the local engine (this is "Option 1"
chosen from `Architecture Debate.md`):
- `geminiService.ts` — thin `@google/genai` wrapper (model `gemini-2.5-flash`). Builds the
  generation prompt (`buildGeneratePrompt`) and, crucially, `buildCorrectionPrompt` which
  feeds the local engine's `errors[]` back to Gemini. Also `detectMood`.
- `agenticLoop.ts` — `runAgenticLoop()`: generate (streamed) → `extractPoem()` →
  `checkPoem()` → if invalid, send errors back for correction → repeat up to `MAX_RETRIES`
  (2, i.e. 3 rounds total). Reports each step via an `onProgress` callback; returns the best
  attempt (fewest errors) if never fully valid.
- The contract between LLM and code is the markdown section `### 格律诗作`: prompts must emit
  it and `extractPoem()` (in `poemParser.ts`) parses it. Changing one requires changing both.

### UI flow (`src/components/`)
`App.tsx` holds `poetryText` and re-runs `checkPoem` on every change (useEffect).
`EditorPanel` (input + example `TEMPLATES`) and `ResultsPanel` (→ `PoemRenderer`,
`AIAssistantCard`). `AIAssistantCard` drives the agentic loop and renders streamed markdown
via `MarkdownRenderer`. Prose vs. poetry is heuristically detected by `detectProse()` to
offer the AI converter.

## Conventions & gotchas

- The Gemini API key is **user-supplied at runtime**, read from `localStorage('gemini_api_key')`
  with fallback to `import.meta.env.VITE_GEMINI_API_KEY` (`.env`, gitignored). No server proxy.
- Types live in `src/types/index.ts`, which re-exports the engine's result types — keep the
  engine as the source of truth for `CheckResult`/`CharDetails`/`LineDetails`.
- `src/data/pingshui.ts` is large generated data; loading/editing it is expensive — avoid
  reading it wholesale and never reformat it.
- Strict TS bundler config (`tsconfig.app.json`): `verbatimModuleSyntax` (use
  `import type` for types), `noUnusedLocals`/`noUnusedParameters`, `erasableSyntaxOnly`.
