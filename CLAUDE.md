# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

声律华章 — a web app that validates classical Chinese poetry (近体诗) against
*Pingshui Yun* (《平水韵》) rhyme/tone rules, and uses Gemini to convert modern prose into
格律-compliant poems. The rhythm engine runs entirely in the browser; Gemini calls go
through a thin backend proxy (Phase A) so the API key lives server-side and every
generation is logged for the HITL data flywheel. UI strings, comments, and docs are in Chinese.

## Repo layout

```
code/
  web/src/          Web SPA source (Google Cloud / Firebase deployment)
  web-api/          Firebase backend — the /api/* proxy
  miniprogram/      WeChat Mini Program (Taro) — 诗人大比拼
  miniprogram-api/  Tencent CloudBase backend — the five battle-* functions
packages/core/      @poetry/core — the rhythm engine, shared by both deployments
docs/               all documentation — start at docs/README.md
archive/            superseded material, kept for history only — do not act on it
assets/             marketing artifacts for the published mini program
```

Two deliberate exceptions to the `code/` grouping, both load-bearing:

- **`index.html`, `vite.config.ts` and `dist/` stay at the repo root.** Vite's
  root never moved, which is what keeps `firebase.json`'s `hosting.public`
  pointing at a plain top-level `dist/` and avoids any `outDir` redirection.
- **`packages/` stays at the root.** It is the conventional monorepo location,
  and nothing resolves `@poetry/core` through `node_modules` anyway — every
  consumer uses an explicit alias (Vite `resolve.alias`, tsconfig `paths`, Taro
  alias), so the workspace symlink is vestigial. Verified 2026-08-10 by deleting
  it and rebuilding successfully. Leaving it in place is why this reorg needed
  no `npm install` and no change to `workspaces`, the test script, the Vite
  alias, tsconfig `paths`, or the PostToolUse hook.

Docs live under `docs/` (index: `docs/README.md`). Two things to know:
`docs/design/` and `docs/plans/` are **historical records** — paths inside them
reflect the repo as it was when written and were deliberately not rewritten in
the 2026-08-10 reorg. And new specs belong in `docs/design/`, new plans in
`docs/plans/` — the superpowers skill defaults to `docs/superpowers/…`, which is
the old location.

## Commands

```bash
npm run dev        # Vite dev server with HMR
npm run build      # tsc -b (typecheck) then vite build → dist/
npm run lint       # oxlint (config in .oxlintrc.json)
npm run typecheck  # tsc -b
npm run test       # rhythm-engine test harness (packages/core/src/testEngine.ts via tsx)
npm run check      # lint + typecheck + test — run this before declaring done
npm run preview    # serve the production build locally

npm run build:kb     # regenerate the retrieval corpus md files (code/miniprogram-api/kb/, committed)
npm run build:index  # build battle-retrieve's vector index from those md files (gitignored, ~3.8 MiB)
```

`npm run test` runs `packages/core/src/testEngine.ts` and
`code/miniprogram-api/scripts/testCorpusParse.ts` (both plain console asserts that `throw` on
failure) through `tsx`. Add cases to the former when you touch the engine, to the latter when you
touch the `## 标题 · 作者（朝代）` corpus format.

## Automation (keep it green)

- **Git hooks** in `.githooks/` (wired by the `prepare` script on `npm install`,
  `core.hooksPath=.githooks`): `pre-commit` = lint + typecheck, `pre-push` = engine tests.
- **PostToolUse hook** in `.claude/settings.json`: auto-runs `npm run test` whenever
  `rhythmEngine.ts`, `poemParser.ts`, or `pingshui.ts` is edited — engine regressions surface
  immediately during a session.
- **CI/CD** `.github/workflows/deploy.yml`: two jobs. `check` (lint/typecheck/test + build
  root & `functions/`) runs on **PRs and main**; `deploy` (Hosting + Functions + Firestore,
  `poetry-500709`) runs only on **main**, `needs: check`. Uses `npm install` (not `npm ci`) —
  the macOS-generated lockfiles omit Linux-only optional deps. Needs repo secret
  `FIREBASE_SERVICE_ACCOUNT`; the backend `GEMINI_KEY` is a Secret Manager secret set via
  `firebase functions:secrets:set GEMINI_KEY` (not in CI). `DEPLOY.md` has the full guide.

## Architecture

Two independent subsystems meet in `App.tsx`:

### 1. The deterministic rhythm engine (`packages/core/src/rhythmEngine.ts`)
The heart of the app. `checkPoem(text)` is a pure function returning a `CheckResult` with
per-character analysis. Key behaviors to understand before editing:
- Supports only 4-line (绝句) or 8-line (律诗), 5- or 7-character lines. Other shapes return
  an error result early.
- `BASE_PATTERNS` defines the 4 canonical 5-char tone templates; `getExpectedTones()` derives
  7-char patterns (prepend 2 opposite tones) and extends 4→8 lines for 律诗.
- The pattern type (1–4) is **auto-detected** by scoring the first line's tones against each
  template — the poem's intended form is inferred, not user-specified.
- Tones come from `PINGSHUI_DICT` (`packages/core/src/pingshui.ts`, ~160k lines, generated data — do
  not hand-edit). Each char maps to entries `{ t: 平/仄, o: 平/上/去/入, r: rhyme group }`.
  A char with multiple readings (多音字) is considered valid if *any* reading matches.
- Implements the real prosody rules: 孤平, 三平尾/三仄尾, 一三五不论/二四六分明 flexibility,
  拗救 (孤平自救 + 对句相救), 押韵 (rhyme group intersection across rhyming lines), and
  粘对 (失粘/失对). Each rule pushes Chinese strings into `errors[]` and sets per-char
  `status` (`ok`/`error`/`warning`/`saved`).
- `isValid` is computed by keyword-matching `errors[]` for hard-failure terms
  (错误/大忌/不符/落韵/失对/失粘). Warnings alone do not invalidate. If you add a new error
  message, make its severity match these keywords intentionally.

### 2. The agentic AI loop (`code/web/src/services/`)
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

### 3. The intent-driven UI (`code/web/src/components/`)
The app is a single vertical flow centered on one smart input box.
- `intentDetector.ts` (in `packages/core`) — `detectIntent(text)` classifies the input purely by Chinese-character
  count: an exact 20/28/40/56 → a recognized poem form (`FORM_BY_COUNT`); anything else under
  `PROSE_CHAR_LIMIT` → prose to generate from; over the limit → ask to trim. This count→form
  mapping is unique, which is what makes the box's suggestions confident.
- `App.tsx` owns `inputText`, the live `checkResult`, and a `genRequest`. When intent is
  `poem` it runs `checkPoem` live and shows `ResultsPanel`; when the user picks a form it sets
  `genRequest` and shows `GenerationPanel`.
- `SmartComposer.tsx` — the input box + live intent banner + form-chooser / rewrite link /
  API-key prompt / collapsible `TEMPLATES`.
- `GenerationPanel.tsx` — mounts per `genRequest` (via `key`), auto-runs `runAgenticLoop` once
  (StrictMode-guarded with a ref), streams markdown through `MarkdownRenderer`, and can push
  the finished poem back into the composer for live re-checking.
- `ResultsPanel.tsx` is now just the check report (form, rhyme, `PoemRenderer`, errors).

### 4. The backend proxy (`functions/`, Phase A + B)
A single 2nd-gen Cloud Function `api` (region `asia-east1`), fronted by a Firebase Hosting
rewrite (`/api/**` → `api`) so the SPA calls it **same-origin** (no CORS).
- Routes by last path segment: `/api/generate` (SSE stream), `/api/complete` (corrections),
  `/api/mood`, `/api/retrieve` (RAG), `/api/log`. `generate`/`complete`/`mood` relay a
  client-built `{ prompt }` to Gemini — **prompts are still built client-side** in
  `geminiService.ts`; the function is a dumb relay. The agentic loop and `checkPoem` stay in
  the browser.
- **Half the web 诗人大比拼 runs on Tencent Hunyuan, not Gemini.** `assignProviders()`
  (`code/web/src/services/poetsBattle.ts`) shuffles the four poets into a 2-2 Gemini/混元 split and
  posts `{ prompt, provider }`; the function branches on `provider === 'hunyuan'` into
  `code/web-api/src/hunyuan.ts`. That file uses **TokenHub's international gateway**
  (`tokenhub-intl.tencentmaas.com`) with the `HUNYUAN_KEY` secret — a different host *and* key from
  the mini program's `TOKENHUB_API_KEY` (see flavor 6), so service IDs are not portable between the
  two. Worth knowing when debugging: because the split is **random**, a wholly broken Hunyuan path
  presents as "two of four poets failed", not as "Hunyuan is down".
- That path bit us on 2026-09-29: `hunyuan.ts` had `MODEL = 'hy3-preview'`, which Tencent retired,
  so every Hunyuan call returned `402 / permission_error 401010 服务 ID 关联的模型已下线`. It now
  uses `hy3` plus `thinking: { type: 'disabled' }` — `hy3` defaults to deep thinking (~47s vs ~2s,
  and ~40× the tokens with it on), and `enable_thinking: false` is silently *ignored* by `hy3`.
  Turning thinking off matters more here than in the mini program: `/api/**` is proxied through the
  Hosting rewrite, which **hard-caps requests at 60s** (same cap as the `/api/ingest` note below),
  so thinking on alone sits at that ceiling and a correction round on top exceeds it.
- **RAG (Phase B):** `/api/retrieve` embeds the query with `gemini-embedding-001` (768-dim,
  to stay under Firestore's 2048 vector-index cap) and runs `findNearest` (COSINE) over the
  `poem_lines` collection. The vector index is declared in `firestore.indexes.json`. The
  collection is populated **once** by the embedding job (唐诗三百首 + 宋词三百首,
  traditional→simplified via opencc-js): the logic lives in `code/web-api/src/ingest.ts` and runs
  server-side via the token-protected `POST /api/ingest` (preferred — Gemini is reachable from
  the function; call the **direct Cloud Run URL**, not the Hosting domain, which caps at 60s).
  A local fallback runner `code/web-api/scripts/embedCorpus.ts` (`npm run embed`) exists for when
  the operator's machine can reach Gemini directly. `agenticLoop` calls
  `retrieveSimilar()` (best-effort, falls back to ungrounded on failure) and injects the
  retrieved lines into `buildGeneratePrompt`; the lines are also shown in `GenerationPanel`.
- Gemini key from the `GEMINI_KEY` Secret Manager secret (never shipped to the client).
- Per-client/day Gemini call budget (`DAILY_CALL_LIMIT`, Firestore transaction).
- `/api/log` writes the HITL record (input → `iterations[]` chain → final) to the Firestore
  `poems` collection. `firestore.rules` denies all client access — only the Admin SDK writes.
- Client dual-path: `geminiService.ts` uses the proxy by default, but if the user supplies a
  personal key (`localStorage('gemini_api_key')` / `VITE_GEMINI_API_KEY`) it calls Gemini
  directly. `npm run dev` has no proxy, so local AI testing needs either a personal key or the
  Firebase emulators.

### 5. The CloudBase web flavor (混元, experiment) — **RETIRED 2026-08-10**

> **No longer deployed, and the code has been deleted.** There are now exactly **two
> deployments: Google Cloud (web) and the mini program.** Removed on 2026-08-10: `hunyuanService.ts`, the dispatcher's hunyuan
> branch, `.env.cloudbase`, `dev:cloudbase`/`build:cloudbase`, and the `rag-retrieve` +
> `hitl-log` cloud functions are all gone. The 混元-vs-Gemini comparison this flavor existed
> for is over. The section below is retained as a record of how it worked.
>
> **Do not conclude that CloudBase is unused.** The mini program's entire backend lives there —
> the five `battle-*` functions and the `battle_poems`/`battle_rate_limits` collections. The
> 知识库 `poetry-corpus` also still lives there and is **still being read in production**: the
> repo stopped using it on 2026-09-29 (retrieval moved to a self-hosted index), but the published
> v1.02 runs the older `battle-retrieve` against the personal env and still depends on it. It can
> be deleted once the rebuilt mini program is published. Deleting it before then degrades that
> release silently, because retrieval is fail-open.
> See `docs/DATA-INVENTORY.md` §2.

A second build flavor of the same SPA, deployed to Tencent CloudBase to compare 混元 against
Gemini (the engine's error counts are the objective metric — see `DEPLOY-CLOUDBASE.md`).
- **Build-time switch:** `vite --mode cloudbase` loads `.env.cloudbase`
  (`VITE_AI_PROVIDER=hunyuan` + env ID + publishable key — public-by-design, committed).
  `code/web/src/services/aiProvider.ts` is the dispatcher: it dynamically imports `hunyuanService.ts`
  or `geminiService.ts`; its `AiProvider` interface makes signature drift a compile error.
  Model-agnostic prompts live in `code/web/src/services/prompts.ts` (the `### 格律诗作` heading is the
  contract with `extractPoem()` — shared by both providers).
- **混元 is called browser-side** via `@cloudbase/js-sdk` (provider `cloudbase` /
  `hy3-preview`, publishable key + a fixed registered app user via `signInWithPassword` —
  the gateway denies anonymous users the `ai` resource by default, and token packages are
  billed per provider bucket; see `DEPLOY-CLOUDBASE.md` for both gotchas): no proxy, no
  real secret, no rate limiter (the prepaid token package caps spend). RAG on this flavor
  goes through the `rag-retrieve` cloud function (CloudBase 知识库 `poetry-corpus`,
  admin-API-key relay — the `knowledge` resource denies ALL client callers; corpus files
  come from `npm run build:kb`, chunk-heading format is the parse contract). See
  DEPLOY-CLOUDBASE.md 知识库 RAG. `@cloudbase/js-sdk` and `@cloudbase/ai` are pinned in
  lockstep (the latter exists only so the AI surface type-checks; upgrading one without
  the other silently degrades those types to `any` under `skipLibCheck`).
- **HITL:** `code/miniprogram-api/functions/hitl-log/` (plain CJS, declared in `cloudbaserc.json`)
  writes to the CloudBase `poems` collection (client rules deny all). Both flavors stamp
  `provider`/`model` on log records so the comparison can read either store.
- Deploy guide, console setup, troubleshooting, and the 8-input comparison protocol:
  `DEPLOY-CLOUDBASE.md`. Deploys are manual (`tcb` CLI) — CI only covers the Firebase flavor.

### 6. The WeChat Mini Program flavor (`code/miniprogram/`, 诗人大比拼 port)

A third flavor: a Taro + React WeChat Mini Program porting **诗人大比拼 (Poets' Battle)** —
4 historical poets each write a poem from the same prompt, driven by 4 different LLMs in
parallel, verified/corrected by the same local rhythm engine (`@poetry/core`, aliased in
`code/miniprogram/config/index.ts`). It's the app's default (only) page — no toggle nav.
Full setup/deploy steps: `docs/deployment/SETUP.md`; publish/release checklist
(registered as 为你赋诗一首, AppID `wx07f6812199ba3045`): `docs/release/PUBLISH.md`.
- **Client auth mirrors flavor 5:** `@cloudbase/js-sdk` + `@cloudbase/adapter-wx_mp`
  (registered via `cloudbase.useAdapters(adapter)` — **plural**; the singular `useAdapter`
  doesn't exist and throws at module load, blanking the whole page before any render), one
  fixed registered app user via `signInWithPassword`. Because every install shares that one
  login, `context.OPENID` never identifies a real user in the cloud functions — the client
  generates and persists its own `clientId` (`battleService.ts`) and passes it explicitly for
  rate-limiting/HITL attribution instead.
- **`cloudbase.init()` needs an explicit `timeout`** (`battleService.ts` sets 120000ms). The
  SDK silently defaults to **15s**, far shorter than LLM generation latency — omitting this
  makes the client report failure on calls the server is still successfully completing.
- **LLM routing:** all 4 models go through one unified gateway, Tencent Cloud **TokenHub**
  (`https://tokenhub.tencentmaas.com/v1`, OpenAI-compatible), one `TOKENHUB_API_KEY` shared
  across all of them (console: `console.cloud.tencent.com/tokenhub/apikey`; enabled-model list:
  `console.cloud.tencent.com/tokenhub/inference`). Service IDs are account-specific — re-check
  the console if generation starts returning `不支持的模型`/401s, they're not the model's
  well-known public name.

  ⚠️ **This is TokenHub's non-international gateway, and it is NOT the one the web flavor uses.**
  Flavor 4's 诗人大比拼 reaches TokenHub through `tokenhub-intl.tencentmaas.com` with a *different*
  key (`HUNYUAN_KEY`, a Firebase Secret Manager secret). Both hosts resolve and both return 401
  unauthenticated, so they look interchangeable — they are not: the miniprogram's key against the
  intl host (and vice versa) returns `401002 API Key 不存在`. Service IDs are per-gateway, so a
  model ID is never portable between the two deployments just because the public name matches.
  Confirmed 2026-09-29.

  | Poet slot | Supplier | TokenHub model ID | Notes |
  |---|---|---|---|
  | 混元 | Tencent Hunyuan | `hy3` | send `thinking: { type: 'disabled' }` |
  | 通义 | Alibaba Qwen | `qwen3.5-plus` | send `enable_thinking: false` |
  | DeepSeek | DeepSeek | `deepseek-v4-pro-202606` | send `thinking: { type: 'disabled' }` |
  | 智谱 | Zhipu GLM | `glm-5.2` | send `thinking: { type: 'disabled' }` |

  **Every one of the four defaults to a reasoning mode, and the off-switch is per-model.** Measured
  2026-09-29 against this gateway, same 七绝 prompt (wall / reasoning chars / tokens) — leaving a
  model's reasoning mode on costs roughly an order of magnitude in latency *and* ~40× the tokens:

  | model | default | switch off |
  |---|---|---|
  | `hy3` | 47.0s / 5008 / 4347 | 2.2s / 0 / 108 |
  | `deepseek-v4-pro-202606` | 37.7s / 1824 / 1652 | 2.9s / 0 / 64 |

  Only `qwen3.5-plus` takes `enable_thinking`; the other three take `thinking: { type: 'disabled' }`.
  **The two spellings are not interchangeable and failing over is asymmetric:** `hy3` merely *ignores*
  `enable_thinking` (so it stays slow), whereas `deepseek` given `enable_thinking: false` reasons
  *harder* — 188.6s / 11109 chars in the same test. So when adding a model here, measure both
  spellings rather than assuming either one generalises.

  `MODEL_ROUTES` in `code/miniprogram-api/functions/battle-generate/index.js` and `battle-complete/index.js`
  (kept identical on purpose — dumb relays, same shape as flavor 4's `/api/generate`+`/api/complete`)
  is the source of truth; `code/miniprogram/src/services/poets.ts`'s `ModelId`/`MODELS` must match it
  exactly since the client passes these IDs straight through.
- **Retry/timeout, twice:** `fetchWithRetry` must build a *fresh* `AbortSignal.timeout()` per
  attempt (a single signal shared across retries expires on the first slow attempt and fails
  every retry near-instantly). Even so, `AbortSignal.timeout()` was observed not reliably
  aborting `fetch()` inside this CloudBase SCF sandbox — a `Promise.race`-based manual timeout
  is the actual guarantee that the function returns before the platform's own hard kill.
- **Tourist AppID (no real WeChat Mini Program account) blocks two different things** for
  local DevTools testing: `wx.cloud` requires binding a real cloud environment (why this flavor
  uses the client JS SDK instead), and WeChat's request-domain whitelist can never be configured
  without a real account — locally, toggle DevTools' 详情 → 本地设置 →
  "不校验合法域名…" or every CloudBase call 404s/hangs opaquely. A real AppID + registering
  the CloudBase endpoints in the MP console is required before this reaches real devices.
  请求合法域名 needs **TWO** hosts — the SDK does not use one:
  `https://<envId>.api.tcloudbasegateway.com` (**鉴权 `/auth/v1/signin`**) and
  `https://<envId>.<region>.tcb-api.tencentcloudapi.com` (other APIs); socket 合法域名
  `wss://tcb-ws.tencentcloudapi.com`. (TokenHub is only called server-side by the cloud
  functions — its domain does **not** belong in the client whitelist.)
  Missing the `tcloudbasegateway` host makes `signInWithPassword` fail as
  `[CloudBase Auth] 操作失败` / `category=UNKNOWN` — a generic SDK catch-all that names the
  wrong culprit (it hardcodes "检查认证配置"), while the real cause
  (`{"errMsg":"request:fail url not in domain list"}`) is visible **only** by patching
  `wx.request`. **Never confirm these hosts by grepping the bundle** — both strings live in the
  SDK, so a grep confirms whichever you searched for; read the runtime URL instead. Note the
  SDK also mints a client-side 32-hex `requestId` on blocked requests, so a `requestId` does
  **not** prove the request ever reached a server.
- Cloud functions (`code/miniprogram-api/functions/battle-generate|complete|retrieve|log/`) declared in
  `cloudbaserc.json`, deployed the same way as flavor 5: `tcb fn deploy <name> -e $ENV --force`.
  `battle-generate`/`battle-complete` both `require('@cloudbase/node-sdk')` — keep it declared
  in their `package.json` `dependencies`, not just installed locally; a missing declaration
  passes local checks but throws `Cannot find module` on every cold start once deployed.
- **Two Firestore-equivalent collections must exist** in the env or the functions fail/degrade
  *silently*: `battle_poems` (HITL log — a missing collection makes every `battle-log` call
  return `Db or Table not exist`, and the client ignores it) and `battle_rate_limits`
  (`checkBudget()` in `battle-generate` is deliberately **fail-open** — every catch path
  returns `true`, so a missing collection disables the 150/day budget entirely and nothing is
  logged). Creation commands are in `docs/deployment/SETUP.md` §2; both were missing until
  2026-07-17.
- **`battle-retrieve` loads a gitignored build artifact — regenerate it before every deploy.**
  Since 2026-09-29 it no longer calls any API for retrieval: it reads
  `functions/battle-retrieve/corpus/{corpus.json,vectors.bin}` (3.82 MiB, 978 × 1024) at cold
  start and does cosine scoring in-process, embedding only the *query* via TokenHub. Those two
  files come from `npm run build:index` and are gitignored, so **deploying without regenerating
  ships a function that fails open to `{results:[]}` on every call** — indistinguishable from
  "retrieval just isn't very good" rather than from an error. (The old env-id gotcha here —
  `TCB_ENV` vs `SCF_NAMESPACE` — died with the KB code path; the function reads no env id now.)
- **`useShareAppMessage`/`useShareTimeline` need their config flags set explicitly.** Taro's
  auto-injection of `enableShareAppMessage`/`enableShareTimeline` into the page config from
  hook usage (`@tarojs/plugin-framework-react`'s `addConfig`/`modifyConfig`) is only wired
  into the webpack5 runner — it has no caller anywhere in `@tarojs/vite-runner`, which this
  project uses. Without the flags, WeChat's "⋯" menu shows 转发/分享 as permanently greyed
  out ("当前页面未设置分享") even though the `useShareAppMessage`/`useShareTimeline` hooks
  are correctly registered and compile into the bundle. Fix: set both explicitly in
  `pages/index/index.config.ts` via `definePageConfig({ enableShareAppMessage: true,
  enableShareTimeline: true })` — confirm by grepping the built
  `dist/pages/index/index.js` for `enableShareAppMessage=!0`/`enableShareTimeline=!0`
  (the compiled page.json omits these keys by design — Taro treats them as "unofficial"
  configs injected as component static properties instead, so checking `index.json` proves
  nothing). Found 2026-07-21 when a published build showed forwarding disabled on a real
  device — republishing alone would **not** have fixed it, since the flag was never being
  set by any build regardless of what was deployed.
- **The mini program's retrieval is now self-hosted, and *why* is the load-bearing part.**
  Until 2026-09-29 `battle-retrieve` searched the CloudBase 知识库, whose search API has **no
  metadata filter** — author lives only in the chunk's `## 标题 · 作者（朝代）` heading text — so
  it had to recall globally and filter afterwards, making **recall size load-bearing**: at
  `limit=30` all of 苏轼/李清照/白居易 returned empty, and the fix was `limit: 100`, the API's
  **hard cap** (larger returns HTTP 200 + `code=FAILED_OPERATION`, "limit value must between 1
  and 100"). That arrangement meant **per-poet recall tracked that poet's share of the corpus**;
  ~5% was the empirical floor for "never returns empty", and at 0.57% 白居易 recalled nothing on
  a third of queries — generating ungrounded, **silently**, because both the function and
  `retrieveSimilar()` are fail-open. That silent-degradation shape is the whole reason the
  approach was replaced rather than tuned: the corpus can now be filtered by author *before*
  scoring, so share-of-corpus no longer decides whether a poet gets references at all. The web
  flavor never had this problem — `/api/retrieve` pre-filters
  (`where('author','==',…)` + `findNearest`). If a poet starts coming back empty again, the
  first thing to check is whether the index was regenerated (see the deploy bullet above).
  **Corpus coverage is the other half of this:** `ingest.ts` (Firebase side) pulled 全宋词
  filtered to 苏轼/李清照 and `buildKbFiles.ts` did not, so those two poets were nearly
  unreachable (2 and 1 hits per 100 recalled). `buildKbFiles.ts` therefore **balances** rather
  than merely adding: `POET_TARGET = 120` per battle poet (~12% each), pulling 全宋词 for
  苏轼/李清照 and 全唐诗 for 李白/白居易, **capping** 苏轼 back down from 366, preferring poems
  in the four app-supported forms, and even-stride sampling for reproducibility. Output is 4 md
  files / 978 poems (`code/miniprogram-api/kb/`, **committed** — the gitignore entry for
  `cloudbase/kb/` is a stale path from before the reorg). Note 唐诗三百首 upstream contains 14
  self-duplicates (乐府 variant titles, conflicting attributions) which the script drops,
  keeping the first occurrence. Balancing still matters after the rewrite — it no longer decides
  whether a poet is reachable, but it does decide how big that poet's candidate pool is, and a
  small pool means the same few poems come back every time. Full numbers:
  `DATA-INVENTORY.md` §2.1.
- **Battle history ("我的诗")** is scoped by the same client-generated `clientId` as everything
  else in this flavor — no real per-user auth. A client-generated `battleId` (fresh per battle
  submission, `battleService.ts`'s `generateBattleId()`) threads through all 4 poets' `battle-log`
  calls so `code/miniprogram-api/functions/battle-history` can group them back into one battle for the
  list/detail pages. `battle-log` also caps each `clientId` at its most recent 30 battles,
  trimming the oldest on every write (`trimOldBattles`, fail-open like `checkBudget`). Both
  `trimOldBattles` and `battle-history`'s list query order via `.orderBy('createdAt', 'desc')`
  before `.limit(200)` — deliberately, since limiting before sorting risks silently sampling the
  wrong 200 docs for an account with more history than that. Records logged before this feature
  shipped have no `battleId` and are simply invisible to history — no backfill was done.

## Conventions & gotchas

- The Gemini API key normally lives **server-side** in the `GEMINI_KEY` secret; the client
  calls the `/api/*` proxy. A user-supplied key (`localStorage('gemini_api_key')` →
  `import.meta.env.VITE_GEMINI_API_KEY`, `.env` gitignored) is an **optional** power-user
  override that switches `geminiService.ts` to call Gemini directly.
- Types live in `packages/core/src/types.ts` plus the engine's own exported types in
  `packages/core/src/rhythmEngine.ts` (`CheckResult`/`CharDetails`/`LineDetails`), all
  re-exported together via `packages/core/src/index.ts` as the `@poetry/core` package — keep the
  engine as the source of truth for these result types.
- `packages/core/src/pingshui.ts` is large generated data; loading/editing it is expensive — avoid
  reading it wholesale and never reformat it.
- Strict TS bundler config (`tsconfig.app.json`): `verbatimModuleSyntax` (use
  `import type` for types), `noUnusedLocals`/`noUnusedParameters`, `erasableSyntaxOnly`.
