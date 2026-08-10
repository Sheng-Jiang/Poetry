# CloudBase + 混元 Web Deployment Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deploy the existing web SPA as a second "CloudBase flavor" that calls 腾讯混元 through the CloudBase Web SDK instead of Gemini, so 混元's 格律 quality can be measured against Gemini using the rhythm engine as the objective judge.

**Architecture:** A build-time provider switch (`vite --mode cloudbase` → `VITE_AI_PROVIDER=hunyuan`) selects between two AI service modules behind a single dispatcher (`src/services/aiProvider.ts`). The 混元 module calls the model **directly from the browser** via `@cloudbase/js-sdk` (anonymous auth + publishable key — no backend proxy, no secret). The only server piece is one tiny CloudBase 云函数 `hitl-log` that writes generation records to a locked-down 云数据库 collection. RAG is deliberately deferred (`retrieveSimilar` returns `[]`; the agentic loop already degrades gracefully). The deterministic engine, agentic loop, prompts, and all UI are shared unchanged.

**Tech Stack:** Vite modes, `@cloudbase/js-sdk` (AI module, ≥ v2.17), CloudBase 静态网站托管, CloudBase 云函数 (`@cloudbase/node-sdk`), CloudBase CLI (`tcb`), 混元 model `hunyuan-turbos-latest` via provider `hunyuan-exp`.

## Global Constraints

- The default Firebase/Gemini flavor (`npm run dev` / `npm run build`) must keep working unchanged — same behavior, same CI deploy. `VITE_AI_PROVIDER` is unset there.
- Strict TS bundler config: `verbatimModuleSyntax` (use `import type` for types), `noUnusedLocals`, `noUnusedParameters` (leading-`_` params are exempt), `erasableSyntaxOnly`.
- UI strings and code comments in Chinese (matching the codebase).
- Never read or edit `packages/core/src/pingshui.ts`. This plan does not touch the engine at all.
- Run `npm run check` (lint + typecheck + engine tests) before declaring any task done.
- Commit after every task; work happens on a feature branch (worktree created at execution time per superpowers:using-git-worktrees).

## Testing model for this plan

The repo's only automated test harness is the engine test (`npm run test` → `packages/core/src/testEngine.ts`); there is **no unit-test infra for `src/services/`** (browser SDK wrappers, `import.meta.env`). Do not add a test framework for this experiment (YAGNI). Each task's test cycle is therefore: **`npm run check` + building BOTH flavors (`npm run build` and `npm run build:cloudbase`) + explicit manual verification steps with expected output.** The structural guard that both provider modules implement the same surface is the `AiProvider` interface check inside `aiProvider.ts` — a compile error there is a failing test.

## Task overview & dependencies

| Task | What | Depends on |
|---|---|---|
| 1 | Operator console setup (manual, Sheng) | — (can run in parallel with 2–4) |
| 2 | Extract model-agnostic prompts to `prompts.ts` | — |
| 3 | `hunyuanService.ts` + `aiProvider.ts` dispatcher | 2 |
| 4 | Reroute call sites, hide Gemini-key UI, env + build scripts | 3 |
| 5 | `hitl-log` 云函数 + provider stamping on both stacks | 3 (deploy step also needs 1) |
| 6 | Deploy, E2E checklist, docs, comparison protocol | 1, 4, 5 |

---

### Task 1: Operator console setup (MANUAL — requires Sheng's 腾讯云 account; no code)

This task cannot be done by an agent. It produces three values that Tasks 4–6 consume: the **环境 ID** (`TCB_ENV_ID`), the **publishable key** (`TCB_ACCESS_KEY`), and the **静态托管默认域名**. Everything here happens in a browser at https://tcb.cloud.tencent.com/ (云开发控制台) unless noted.

**Interfaces:**
- Produces: `TCB_ENV_ID` (string, e.g. `poetry-web-3g5xxxx`), `TCB_ACCESS_KEY` (publishable key string), hosting domain (e.g. `poetry-web-3g5xxxx.tcloudbaseapp.com`).

- [ ] **Step 1: Install CLI and log in (terminal, interactive)**

```bash
npm install -g @cloudbase/cli
tcb login   # opens a browser for 腾讯云 auth
```

- [ ] **Step 2: Create (or reuse) a CloudBase environment**

Console → 创建环境. 按量付费 is fine; the free-trial environment (3,000 资源点/月) also works for this experiment. Region: any mainland region (广州/上海). Record the **环境 ID**.

- [ ] **Step 3: Enable AI 能力**

Console → 该环境 → **AI+ / 大模型**. Activate CloudBase AI (混元). New accounts get a free token quota (1M tokens); otherwise buy the smallest token resource package. Confirm provider `hunyuan-exp` / model `hunyuan-turbos-latest` is listed as callable.

- [ ] **Step 4: Enable 匿名登录**

Console → 身份认证（登录授权）→ 登录方式 → 开启 **匿名登录**.

- [ ] **Step 5: Create a publishable key (访问凭证)**

Console → 环境配置 → 安全配置/访问凭证 → create a **publishable key** (the client-safe key the Web SDK passes as `accessKey`). Record it.

- [ ] **Step 6: Configure WEB 安全域名**

Console → 安全配置 → WEB 安全域名. Add:
- `localhost:5173` (Vite dev)
- the 静态托管 default domain (from Step 7 — come back after Step 7 if needed)

- [ ] **Step 7: Enable 静态网站托管**

Console → 静态网站托管 → 开通. Record the default domain (`<envId>.tcloudbaseapp.com`).

- [ ] **Step 8: Create the `poems` collection, locked to server-only**

Console → 数据库 → 创建集合 `poems`. 权限设置 → 自定义安全规则:

```json
{
  "read": false,
  "write": false
}
```

(云函数 uses the Admin SDK and bypasses rules — this mirrors the Firebase design where `firestore.rules` denies all client access.)

- [ ] **Step 9: Hand off the three values**

Provide `TCB_ENV_ID`, `TCB_ACCESS_KEY`, and the hosting domain to whoever executes Tasks 4–6 (they go into `.env.cloudbase` and `cloudbaserc.json`).

---

### Task 2: Extract model-agnostic prompts to `src/services/prompts.ts`

The prompt builders are shared by both providers; today they live inside `geminiService.ts`. Move them out so `hunyuanService.ts` never imports Gemini code.

**Files:**
- Create: `src/services/prompts.ts`
- Modify: `src/services/geminiService.ts` (remove moved code; lines 49–60 `detectMood`, 84–131 `buildReferenceBlock`/`buildGeneratePrompt`, 133–166 `buildCorrectionPrompt`)
- Modify: `src/services/agenticLoop.ts:1-9` (import prompts from `./prompts`)

**Interfaces:**
- Consumes: `PoemForm`, `PoemReference`, `FORM_LABELS` from `@poetry/core`.
- Produces (Tasks 3–4 rely on these exact signatures):
  - `buildGeneratePrompt(text: string, form: PoemForm, references?: PoemReference[]): string`
  - `buildCorrectionPrompt(originalPoem: string, errors: string[], form: PoemForm, round: number): string`
  - `buildMoodPrompt(text: string): string`
  - `parseMoodReply(raw: string): string`

- [ ] **Step 1: Create `src/services/prompts.ts`**

Move `buildReferenceBlock`, `buildGeneratePrompt`, `buildCorrectionPrompt` **verbatim** from `geminiService.ts` (keep every Chinese prompt string byte-identical — the `### 格律诗作` contract with `extractPoem()` lives in these strings). Then add the mood prompt, extracted from the current `detectMood` body:

```ts
import type { PoemForm, PoemReference } from '@poetry/core';
import { FORM_LABELS } from '@poetry/core';

// 所有提示词与模型无关（Gemini / 混元共用）。
// 注意：### 格律诗作 这个 markdown 标题是与 poemParser.extractPoem() 的契约，改动必须两边同步。

function buildReferenceBlock(references: PoemReference[]): string {
  /* …moved verbatim from geminiService.ts lines 84–93… */
}

export function buildGeneratePrompt(
  text: string,
  form: PoemForm,
  references: PoemReference[] = []
): string {
  /* …moved verbatim from geminiService.ts lines 99–131… */
}

export function buildCorrectionPrompt(
  originalPoem: string,
  errors: string[],
  form: PoemForm,
  round: number
): string {
  /* …moved verbatim from geminiService.ts lines 136–166… */
}

/** 意境/情感识别提示词（原 geminiService.detectMood 内联字符串）。 */
export function buildMoodPrompt(text: string): string {
  return `请分析以下这段话表达了什么样的意境、情感或画面。请用非常精炼的中文短句（不超过 15 个字）概括，不要有任何其他解释或前缀。例如："雨夜的思乡之愁"、"对大自然美景的赞美"、"惆怅的离别之情"。
输入文本：
"${text}"`;
}

/** 清理模型返回的意境短句（去引号/括号）。 */
export function parseMoodReply(raw: string): string {
  return raw.trim().replace(/^["'【「]|["'】」]$/g, '');
}
```

(Where this plan says "moved verbatim", copy the exact code from the current file — it is already in the repo; do not retype from memory.)

- [ ] **Step 2: Update `geminiService.ts`**

Delete the three moved functions. Rewrite `detectMood` to use the shared pieces; drop the now-unused `FORM_LABELS` import (keep `PoemReference` — `retrieveSimilar` still uses it):

```ts
import { buildMoodPrompt, parseMoodReply } from './prompts';

export async function detectMood(apiKey: string, text: string): Promise<string> {
  const raw = await complete(apiKey, buildMoodPrompt(text), 'mood');
  return parseMoodReply(raw);
}
```

- [ ] **Step 3: Update `agenticLoop.ts` imports**

```ts
import { checkPoem, extractPoem } from '@poetry/core';
import { buildGeneratePrompt, buildCorrectionPrompt } from './prompts';
import { generateStream, generateContent, retrieveSimilar } from './geminiService';
```

- [ ] **Step 4: Verify (this is the test cycle for a pure move)**

Run: `npm run check && npm run build`
Expected: lint, typecheck, engine tests, and the production build all pass. `noUnusedLocals` will fail the build if any orphaned import was left behind — treat that as the failing test and fix.

- [ ] **Step 5: Commit**

```bash
git add src/services/prompts.ts src/services/geminiService.ts src/services/agenticLoop.ts
git commit -m "refactor: extract model-agnostic prompts into prompts.ts"
```

---

### Task 3: `hunyuanService.ts` + `aiProvider.ts` dispatcher

Both files land in one task so the dispatcher's structural type-check (`Promise<AiProvider>`) compiles from the first commit.

**Files:**
- Create: `src/services/aiProvider.ts`
- Create: `src/services/hunyuanService.ts`
- Modify: `package.json` (dependency `@cloudbase/js-sdk`)

**Interfaces:**
- Consumes: `buildMoodPrompt`, `parseMoodReply` from `./prompts` (Task 2); the existing exports of `./geminiService`.
- Produces (Task 4 relies on these): from `aiProvider.ts` — `IS_HUNYUAN: boolean`, `GenerationLogPayload` (type), and async functions `generateStream`, `generateContent`, `detectMood`, `retrieveSimilar`, `logGeneration` with signatures identical to today's `geminiService` exports. From `hunyuanService.ts` — the same five functions (Task 5's cloud function receives `logGeneration`'s `callFunction` payload).

- [ ] **Step 1: Install the CloudBase Web SDK**

```bash
npm install @cloudbase/js-sdk@latest
```

Expected: installs v2.17+ (the AI module `app.ai()` requires ≥ 2.17).

- [ ] **Step 2: Write the failing structural test — `src/services/aiProvider.ts`**

```ts
import type { PoemForm, AgenticIteration, PoemReference } from '@poetry/core';

/** 生成完成后各 provider 上报的 HITL 记录（与 Firebase /api/log 的载荷一致）。 */
export interface GenerationLogPayload {
  inputText: string;
  form: PoemForm;
  finalPoem: string;
  fullMarkdown: string;
  iterations: AgenticIteration[];
  totalRounds: number;
  isFullyValid: boolean;
}

/** 每个 AI provider 模块必须导出的运行时接口（结构化校验发生在 load() 的返回类型上）。 */
interface AiProvider {
  generateStream(
    apiKey: string,
    prompt: string,
    onChunk: (accumulated: string) => void
  ): Promise<string>;
  generateContent(apiKey: string, prompt: string): Promise<string>;
  detectMood(apiKey: string, text: string): Promise<string>;
  retrieveSimilar(text: string, topK?: number): Promise<PoemReference[]>;
  logGeneration(payload: GenerationLogPayload): Promise<void>;
}

/** 构建期 provider 开关：`vite --mode cloudbase` 通过 .env.cloudbase 注入 VITE_AI_PROVIDER=hunyuan。 */
export const IS_HUNYUAN = import.meta.env.VITE_AI_PROVIDER === 'hunyuan';

// 动态 import：两种 SDK 各自成 chunk，浏览器只会加载当前 provider 的那一个。
function load(): Promise<AiProvider> {
  return IS_HUNYUAN ? import('./hunyuanService') : import('./geminiService');
}

export async function generateStream(
  apiKey: string,
  prompt: string,
  onChunk: (accumulated: string) => void
): Promise<string> {
  return (await load()).generateStream(apiKey, prompt, onChunk);
}

export async function generateContent(apiKey: string, prompt: string): Promise<string> {
  return (await load()).generateContent(apiKey, prompt);
}

export async function detectMood(apiKey: string, text: string): Promise<string> {
  return (await load()).detectMood(apiKey, text);
}

export async function retrieveSimilar(
  text: string,
  topK?: number
): Promise<PoemReference[]> {
  return (await load()).retrieveSimilar(text, topK);
}

export async function logGeneration(payload: GenerationLogPayload): Promise<void> {
  return (await load()).logGeneration(payload);
}
```

- [ ] **Step 3: Run typecheck to verify it fails**

Run: `npm run typecheck`
Expected: FAIL — `Cannot find module './hunyuanService'`. (This is the failing half of the structural test.)

- [ ] **Step 4: Write `src/services/hunyuanService.ts`**

```ts
import cloudbase from '@cloudbase/js-sdk';
import type { PoemReference } from '@poetry/core';
import { buildMoodPrompt, parseMoodReply } from './prompts';
import type { GenerationLogPayload } from './aiProvider';

// CloudBase AI 大模型直连（混元）：匿名登录 + publishable key，密钥不存在于任何地方，
// 用量走环境的 token 资源包。文档：https://docs.cloudbase.net/ai/model/web-access
const MODEL = 'hunyuan-turbos-latest';
const PROVIDER = 'hunyuan-exp';

type App = ReturnType<typeof cloudbase.init>;

let appPromise: Promise<App> | null = null;

/** 惰性初始化 + 匿名登录，全模块共享；失败时清空以便下次调用重试。 */
function getApp(): Promise<App> {
  if (!appPromise) {
    appPromise = (async () => {
      const app = cloudbase.init({
        env: import.meta.env.VITE_TCB_ENV_ID,
        accessKey: import.meta.env.VITE_TCB_ACCESS_KEY,
      });
      await app.auth().signInAnonymously();
      return app;
    })().catch((err: unknown) => {
      appPromise = null;
      const detail = err instanceof Error ? err.message : String(err);
      throw new Error(`CloudBase 初始化失败: ${detail}`);
    });
  }
  return appPromise;
}

async function getModel() {
  return (await getApp()).ai().createModel(PROVIDER);
}

/** 流式生成。apiKey 参数为兼容 provider 接口保留，混元路径不使用。 */
export async function generateStream(
  _apiKey: string,
  prompt: string,
  onChunk: (accumulated: string) => void
): Promise<string> {
  const model = await getModel();
  const res = await model.streamText({
    model: MODEL,
    messages: [{ role: 'user', content: prompt }],
  });
  let accumulated = '';
  for await (const text of res.textStream) {
    accumulated += text;
    onChunk(accumulated);
  }
  return accumulated;
}

/** 单次补全（修正轮 + 意境识别）。 */
export async function generateContent(_apiKey: string, prompt: string): Promise<string> {
  const model = await getModel();
  const res = await model.generateText({
    model: MODEL,
    messages: [{ role: 'user', content: prompt }],
  });
  return res.text ?? '';
}

export async function detectMood(apiKey: string, text: string): Promise<string> {
  return parseMoodReply(await generateContent(apiKey, buildMoodPrompt(text)));
}

/** CloudBase 侧暂无向量检索（RAG 延后），返回空数组让生成走无参照路径。 */
export async function retrieveSimilar(
  _text: string,
  _topK?: number
): Promise<PoemReference[]> {
  return [];
}

/** HITL 日志：经 hitl-log 云函数写入云数据库 poems 集合。尽力而为，绝不抛错。 */
export async function logGeneration(payload: GenerationLogPayload): Promise<void> {
  try {
    const app = await getApp();
    await app.callFunction({
      name: 'hitl-log',
      data: { ...payload, provider: 'hunyuan', model: MODEL },
    });
  } catch {
    /* 日志失败不影响主流程 */
  }
}
```

**SDK-version caveat (check only if Step 5 fails):** the auth call shape has changed across js-sdk versions. If `app.auth().signInAnonymously` doesn't exist in the installed version's types, the older equivalent is `await app.auth({ persistence: 'local' }).anonymousAuthProvider().signIn()`. If `app.ai()` is missing, the installed SDK predates the AI module — check the installed version against https://docs.cloudbase.net/ai/model/web-access and pin the version the doc shows. Do not proceed with `as any` casts.

- [ ] **Step 5: Run typecheck to verify it passes**

Run: `npm run check`
Expected: PASS. The `load(): Promise<AiProvider>` return type now structurally verifies **both** module namespaces — any future signature drift between the two services becomes a compile error here.

- [ ] **Step 6: Commit**

```bash
git add package.json package-lock.json src/services/aiProvider.ts src/services/hunyuanService.ts
git commit -m "feat: add hunyuan provider (CloudBase js-sdk) behind aiProvider dispatcher"
```

---

### Task 4: Reroute call sites, hide the Gemini-key UI on the 混元 flavor, add env + build scripts

**Files:**
- Modify: `src/services/agenticLoop.ts:1-9`
- Modify: `src/components/GenerationPanel.tsx:4`
- Modify: `src/components/SmartComposer.tsx:117-145` (and its imports)
- Create: `.env.cloudbase`
- Modify: `.gitignore` (un-ignore `.env.cloudbase`)
- Modify: `package.json` (scripts `dev:cloudbase`, `build:cloudbase`)

**Interfaces:**
- Consumes: `generateStream`, `generateContent`, `retrieveSimilar`, `detectMood`, `logGeneration`, `IS_HUNYUAN` from `./aiProvider` (Task 3); `buildGeneratePrompt`, `buildCorrectionPrompt` from `./prompts` (Task 2).
- Produces: `npm run build:cloudbase` / `npm run dev:cloudbase` commands that Task 6 deploys.

- [ ] **Step 1: Point `agenticLoop.ts` at the dispatcher**

```ts
import { checkPoem, extractPoem } from '@poetry/core';
import { buildGeneratePrompt, buildCorrectionPrompt } from './prompts';
import { generateStream, generateContent, retrieveSimilar } from './aiProvider';
```

Also update the doc comment at the top of `runAgenticLoop` ("Generates a poem via Gemini" → "Generates a poem via the configured AI provider (Gemini / 混元)").

- [ ] **Step 2: Point `GenerationPanel.tsx` at the dispatcher**

Line 4 becomes:

```ts
import { detectMood, logGeneration } from '../services/aiProvider';
```

- [ ] **Step 3: Hide the Gemini-key UI on the 混元 flavor**

In `SmartComposer.tsx`, add to imports:

```ts
import { IS_HUNYUAN } from '../services/aiProvider';
```

Wrap the personal-key block (currently lines 117–145: the `link-button` toggle **and** the `showKey && …` panel) in a fragment guard:

```tsx
{!IS_HUNYUAN && (
  <>
    {/* Optional: let power users supply their own key (bypasses the shared quota) */}
    <button className="link-button" onClick={() => setShowKey((v) => !v)}>
      {apiKey.trim()
        ? '✓ 正在使用自定义 API Key（点此修改）'
        : '高级：使用自己的 Gemini API Key（可选）'}
    </button>
    {showKey && (
      /* …existing apikey-row div, unchanged… */
    )}
  </>
)}
```

(The `apiKey` prop keeps flowing everywhere — the 混元 service ignores it by design, so `App.tsx` needs no changes.)

- [ ] **Step 4: Create `.env.cloudbase` and un-ignore it**

`.env.cloudbase` (values from Task 1; if Task 1 isn't done yet, commit with the placeholder text below — the default build doesn't read this file):

```
# CloudBase 部署形态的构建配置（vite --mode cloudbase 时加载）。
# 环境 ID 与 publishable key 本就会打进前端 bundle，属于可公开配置，因此纳入版本管理。
VITE_AI_PROVIDER=hunyuan
VITE_TCB_ENV_ID=REPLACE_WITH_ENV_ID
VITE_TCB_ACCESS_KEY=REPLACE_WITH_PUBLISHABLE_KEY
```

In `.gitignore`, directly under the existing `.env.*` line, add:

```
!.env.cloudbase
```

- [ ] **Step 5: Add flavor scripts to `package.json`**

In `"scripts"`, after `"build"`:

```json
"dev:cloudbase": "vite --mode cloudbase",
"build:cloudbase": "tsc -b && vite build --mode cloudbase",
```

- [ ] **Step 6: Verify both flavors build**

Run: `npm run check && npm run build && npm run build:cloudbase`
Expected: all PASS. Both builds emit `hunyuanService` and `geminiService` as separate lazy chunks in `dist/assets/` — that's fine; at runtime each flavor fetches only its own (the `IS_HUNYUAN` constant decides).

Run: `git status --porcelain | grep .env.cloudbase`
Expected: the file shows as tracked/added (confirms the gitignore negation works).

- [ ] **Step 7: Verify the default flavor still behaves (manual, 2 min)**

Run: `npm run dev`, open http://localhost:5173, paste `白日依山尽，黄河入海流。欲穷千里目，更上一层楼。`
Expected: live 校验 report renders exactly as before (engine path untouched); the 高级 API-Key link is still visible under the form buttons when prose is entered.

- [ ] **Step 8: Commit**

```bash
git add src/services/agenticLoop.ts src/components/GenerationPanel.tsx src/components/SmartComposer.tsx .env.cloudbase .gitignore package.json
git commit -m "feat: wire cloudbase flavor (VITE_AI_PROVIDER) through UI and build scripts"
```

---

### Task 5: `hitl-log` 云函数 + provider stamping on both stacks

**Files:**
- Create: `cloudbase/functions/hitl-log/index.js`
- Create: `cloudbase/functions/hitl-log/package.json`
- Create: `cloudbaserc.json`
- Modify: `src/services/geminiService.ts` (`logGeneration`, currently near the bottom of the file)
- Modify: `functions/src/index.ts:177-197` (`handleLog`)

**Interfaces:**
- Consumes: the `callFunction({ name: 'hitl-log', data })` payload already emitted by `hunyuanService.logGeneration` (Task 3): `GenerationLogPayload & { provider: string; model: string }`.
- Produces: documents in the CloudBase `poems` collection and (Firebase side) `provider`/`model` fields on Firestore `poems` docs, so the Task 6 comparison can tell the stacks apart.

- [ ] **Step 1: Write the cloud function**

`cloudbase/functions/hitl-log/package.json`:

```json
{
  "name": "hitl-log",
  "version": "1.0.0",
  "main": "index.js",
  "dependencies": {
    "@cloudbase/node-sdk": "latest"
  }
}
```

`cloudbase/functions/hitl-log/index.js` (plain CommonJS — no build step; field truncation mirrors `functions/src/index.ts` `handleLog`):

```js
const tcb = require('@cloudbase/node-sdk');

const app = tcb.init({ env: tcb.SYMBOL_CURRENT_ENV });
const db = app.database();

// HITL 日志：客户端经 callFunction 上报，Admin SDK 绕过安全规则写入 poems 集合。
// 字段截断与 Firebase 侧 functions/src/index.ts 的 handleLog 保持一致。
exports.main = async (event) => {
  const b = event || {};
  const { uid } = app.auth().getUserInfo();
  await db.collection('poems').add({
    clientId: uid || '',
    provider: typeof b.provider === 'string' ? b.provider : '',
    model: typeof b.model === 'string' ? b.model : '',
    inputText: typeof b.inputText === 'string' ? b.inputText.slice(0, 4000) : '',
    form: typeof b.form === 'string' ? b.form : '',
    finalPoem: typeof b.finalPoem === 'string' ? b.finalPoem.slice(0, 2000) : '',
    fullMarkdown:
      typeof b.fullMarkdown === 'string' ? b.fullMarkdown.slice(0, 16000) : '',
    iterations: Array.isArray(b.iterations) ? b.iterations.slice(0, 10) : [],
    totalRounds: typeof b.totalRounds === 'number' ? b.totalRounds : 0,
    isFullyValid: b.isFullyValid === true,
    createdAt: db.serverDate(),
  });
  return { ok: true };
};
```

- [ ] **Step 2: Declare it in `cloudbaserc.json` (repo root)**

```json
{
  "version": "2.0",
  "envId": "REPLACE_WITH_ENV_ID",
  "functionRoot": "cloudbase/functions",
  "functions": [
    {
      "name": "hitl-log",
      "runtime": "Nodejs18.15",
      "memorySize": 128,
      "timeout": 10,
      "handler": "index.main",
      "installDependency": true
    }
  ]
}
```

(Fill `envId` from Task 1. If deploy rejects the runtime name, list supported runtimes with `tcb fn list -e <envId>` / console and fall back to `Nodejs16.13`.)

- [ ] **Step 3: Stamp provider/model on the Gemini path too**

In `src/services/geminiService.ts`, inside `logGeneration`, change the fetch body line to:

```ts
body: JSON.stringify({ ...payload, provider: 'gemini', model: MODEL }),
```

In `functions/src/index.ts` `handleLog`, add two fields to the `db.collection('poems').add({...})` object, right after `clientId`:

```ts
provider: typeof b.provider === 'string' ? b.provider : 'gemini',
model: typeof b.model === 'string' ? b.model : '',
```

- [ ] **Step 4: Verify both codebases compile**

Run: `npm run check && npm --prefix functions run build`
Expected: PASS for both (the Firebase functions build is plain `tsc`).

- [ ] **Step 5: Deploy and smoke-test the function (needs Task 1)**

```bash
tcb fn deploy hitl-log -e <envId> --force
tcb fn invoke hitl-log -e <envId> --params '{"inputText":"部署冒烟测试","provider":"hunyuan","model":"hunyuan-turbos-latest","totalRounds":1,"isFullyValid":false}'
```

Expected: invoke returns `{"ok":true}`; console → 数据库 → `poems` shows one document with `inputText: "部署冒烟测试"`. Delete the test doc afterwards. (If the CLI arg syntax differs in the installed version, `tcb fn invoke -h` shows the current form.)

- [ ] **Step 6: Commit**

```bash
git add cloudbase/ cloudbaserc.json src/services/geminiService.ts functions/src/index.ts
git commit -m "feat: hitl-log CloudBase function + provider/model stamping on HITL records"
```

---

### Task 6: Deploy, E2E verification, docs, comparison protocol

**Files:**
- Create: `DEPLOY-CLOUDBASE.md`
- Modify: `CLAUDE.md` (short subsection under "Architecture")
- Modify: `.env.cloudbase`, `cloudbaserc.json` (replace placeholders with Task 1 values, if not already done)

**Interfaces:**
- Consumes: Task 1's env values, Task 4's `build:cloudbase`, Task 5's deployed function.
- Produces: the live CloudBase deployment + the written comparison protocol.

- [ ] **Step 1: Fill real values and build**

Replace `REPLACE_WITH_ENV_ID` / `REPLACE_WITH_PUBLISHABLE_KEY` in `.env.cloudbase` and `cloudbaserc.json` with Task 1's values, then:

```bash
npm run build:cloudbase
```

Expected: `dist/` produced with the 混元 flavor baked in.

- [ ] **Step 2: Deploy static hosting**

```bash
tcb hosting deploy dist / -e <envId>
```

Expected: upload succeeds; `tcb hosting detail -e <envId>` (or the console) shows the default domain. (Older CLI versions use `tcb hosting deploy dist -e <envId>`; `-h` disambiguates.)

- [ ] **Step 3: Local dev sanity check first (faster feedback than prod)**

Run: `npm run dev:cloudbase`, open http://localhost:5173 (must be in WEB 安全域名 per Task 1 Step 6).
Checklist:
1. Paste prose (e.g. `夜深了，窗外下着小雨，我想起了远方的家人。`) → intent banner offers forms; **no** "高级：使用自己的 Gemini API Key" link (IS_HUNYUAN hides it).
2. Pick 五绝 → GenerationPanel streams markdown incrementally (proves `streamText` + `textStream` work).
3. Loop completes → poem renders with engine check; iterations report shows rounds.
4. DevTools Network tab: no requests to `/api/*` or `generativelanguage.googleapis.com`; requests go to CloudBase endpoints.
5. Console → 数据库 → `poems`: a new doc with `provider: "hunyuan"`.

If step 2 errors, the usual suspects (in order): 安全域名 missing `localhost:5173`; 匿名登录 not enabled; AI 能力 not activated / token package exhausted; wrong `accessKey`. Fix in console (Task 1) and retry — do not change code for these.

- [ ] **Step 4: Repeat the checklist on the deployed domain**

Open `https://<envId>.tcloudbaseapp.com`, run checklist items 1–5 again.
Expected: identical behavior.

- [ ] **Step 5: Write `DEPLOY-CLOUDBASE.md`**

Contents (write it fully, in the same style as `DEPLOY.md`):
1. **What this flavor is** — same SPA, 混元 via CloudBase js-sdk, no proxy, RAG disabled; Firebase/Gemini remains the default flavor.
2. **One-time console setup** — condensed version of Task 1's steps 1–8.
3. **Deploy commands** — `npm run build:cloudbase`, `tcb hosting deploy dist / -e <envId>`, `tcb fn deploy hitl-log -e <envId> --force`.
4. **Troubleshooting** — the four usual suspects from Step 3 above, plus "runtime name rejected → Nodejs16.13".
5. **混元 vs Gemini 对比评测协议** — run each fixed input below on BOTH deployments with the same 诗体 (五绝), and record from the UI's iteration report (or the two `poems` collections): 首轮错误数 / totalRounds / 最终 isFullyValid. Include this input set and an empty results table:
   - 夜深了，窗外下着小雨，我想起了远方的家人。
   - 春天的公园里花开满地，孩子们在草地上奔跑嬉戏。
   - 加班到深夜，走出办公楼，城市的霓虹依旧闪烁，心里却空落落的。
   - 站在山顶看日出，云海翻腾，心胸豁然开朗。
   - 老朋友要出国了，我们在机场道别，不知何时再见。
   - 秋天的傍晚，落叶铺满小路，一个人散步，想起许多往事。
   - 江边的渔船在夕阳下缓缓归来，渔火点点。
   - 冬夜围炉煮茶，与家人闲话家常，温暖而满足。

- [ ] **Step 6: Update `CLAUDE.md`**

Add a short subsection after "### 4. The backend proxy" titled `### 5. The CloudBase flavor (混元)`, stating: build-time provider switch via `vite --mode cloudbase` / `VITE_AI_PROVIDER=hunyuan`; dispatcher `src/services/aiProvider.ts`; 混元 called browser-side via `@cloudbase/js-sdk` (`hunyuan-exp` / `hunyuan-turbos-latest`, anonymous auth + publishable key, no proxy); HITL via `hitl-log` 云函数 → CloudBase `poems` collection; RAG intentionally returns `[]` on this flavor; deploy guide in `DEPLOY-CLOUDBASE.md`. Also add `dev:cloudbase` / `build:cloudbase` to the Commands section.

- [ ] **Step 7: Final check and commit**

Run: `npm run check && npm run build && npm run build:cloudbase`
Expected: PASS.

```bash
git add DEPLOY-CLOUDBASE.md CLAUDE.md .env.cloudbase cloudbaserc.json
git commit -m "docs: CloudBase deployment guide + hunyuan/gemini comparison protocol"
```

- [ ] **Step 8: Run the comparison protocol (operator + agent together)**

Execute the 8-input protocol from `DEPLOY-CLOUDBASE.md` on both deployments, fill the results table in the doc, and commit the numbers. This is the actual deliverable of the whole experiment — the plan is not "done" until the table has data.

---

## Explicitly out of scope (YAGNI for this experiment)

- RAG on CloudBase (知识库 or VectorDB) — `retrieveSimilar` returns `[]`; revisit after the quality comparison says 混元 is worth investing in.
- Rate limiting / call budget on CloudBase — the token resource package is prepaid and caps spend by itself.
- CI/CD for the CloudBase flavor — manual `tcb` deploys are fine for an experiment.
- 小程序 integration — Phase 2 of the miniprogram plan picks this up; `hunyuanService.ts` is written to be portable there.
- A runtime provider toggle in the UI — the flavor is fixed at build time.
