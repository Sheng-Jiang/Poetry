# 诗人大比拼 WeChat 小程序 Port — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Port 诗人大比拼 from the Firebase web SPA to a WeChat 小程序, backed by 4 Chinese LLMs (Hunyuan/Qwen/DeepSeek/GLM) via CloudBase cloud function relays. Work happens on a dedicated `wechat-battle` branch; the Firebase deployment is untouched.

**Architecture:** See `docs/superpowers/specs/2026-07-11-wechat-battle-port-design.md` for the full design.

**Tech Stack:** Taro 4.x (React + TypeScript), CloudBase cloud functions (Node.js 18), `@poetry/core` (existing shared package), OpenAI-compatible REST API for all 4 LLMs.

## Global Constraints

- **No changes to files in `src/`, `functions/`, `public/`, `.github/`, `firebase.json`, `firestore.*`** — these belong to the Firebase deployment.
- All work on the `wechat-battle` branch, created from `main`.
- `@poetry/core` is consumed as-is from `packages/core/` — no modifications.
- `npm run test` (rhythm engine tests) must pass at every task boundary.
- `npm run check` (lint + typecheck + test) must pass for the `main`-branch files.
- UI strings in Chinese, matching codebase convention.
- TypeScript style: `verbatimModuleSyntax` (`import type` for type-only), `noUnusedLocals`/`noUnusedParameters`.
- Commit after every task. Commit messages follow the existing convention with `Co-Authored-By` trailer.

---

### Task 1: Create the `wechat-battle` branch and cloud function scaffold

**Files:**
- Create: `cloudbase/functions/battle-generate/index.js`, `cloudbase/functions/battle-generate/package.json`
- Create: `cloudbase/functions/battle-complete/index.js`, `cloudbase/functions/battle-complete/package.json`
- Modify: `cloudbaserc.json`

**Interfaces:**
- Produces: Two cloud functions (`battle-generate`, `battle-complete`) that accept `{ prompt, model }` and call the appropriate LLM endpoint. Both use OpenAI-compatible chat completions format. `battle-generate` is the primary generation function; `battle-complete` handles correction rounds. Both enforce per-OPENID daily rate limiting via CloudBase database.

- [ ] **Step 1: Create the branch**

```bash
git checkout main && git pull && git checkout -b wechat-battle
```

- [ ] **Step 2: Create `cloudbase/functions/battle-generate/package.json`**

```json
{
  "name": "battle-generate",
  "version": "1.0.0",
  "main": "index.js"
}
```

- [ ] **Step 3: Create `cloudbase/functions/battle-generate/index.js`**

The function:
1. Receives `{ prompt, model }` from the mini program via `wx.cloud.callFunction`.
2. Checks per-OPENID daily budget (150 calls/day) in CloudBase database `battle_rate_limits` collection.
3. Routes to the correct LLM endpoint based on `model`:
   - `hunyuan-turbos-latest` → `HUNYUAN_BASE_URL` (env var, default `https://api.hunyuan.cloud.tencent.com/v1`)
   - `qwen-plus`, `deepseek-chat`, `glm-4-flash` → `MAAS_BASE_URL` (env var, default `https://api.lkeap.cloud.tencent.com/v1`)
4. Calls `/chat/completions` with `stream: false`, `messages: [{ role: 'user', content: prompt }]`.
5. Returns `{ text: response.choices[0].message.content }`.
6. On error, returns `{ error: message }`.

API keys from environment variables: `HUNYUAN_API_KEY`, `MAAS_API_KEY`.

```js
const tcb = require('@cloudbase/node-sdk');
const app = tcb.init({ env: tcb.SYMBOL_CURRENT_ENV });
const db = app.database();

const DAILY_LIMIT = 150;

const MODEL_ROUTES = {
  'hunyuan-turbos-latest': { envKey: 'HUNYUAN_API_KEY', baseUrl: process.env.HUNYUAN_BASE_URL || 'https://api.hunyuan.cloud.tencent.com/v1' },
  'qwen-plus':             { envKey: 'MAAS_API_KEY',    baseUrl: process.env.MAAS_BASE_URL || 'https://api.lkeap.cloud.tencent.com/v1' },
  'deepseek-chat':         { envKey: 'MAAS_API_KEY',    baseUrl: process.env.MAAS_BASE_URL || 'https://api.lkeap.cloud.tencent.com/v1' },
  'glm-4-flash':           { envKey: 'MAAS_API_KEY',    baseUrl: process.env.MAAS_BASE_URL || 'https://api.lkeap.cloud.tencent.com/v1' },
};

async function checkBudget(openId) {
  const day = new Date().toISOString().slice(0, 10);
  const docId = `${openId}_${day}`;
  const ref = db.collection('battle_rate_limits').doc(docId);
  const { data } = await ref.get();
  const count = data.length > 0 ? (data[0].count || 0) : 0;
  if (count >= DAILY_LIMIT) return false;
  if (data.length > 0) {
    await ref.update({ count: db.command.inc(1), updatedAt: new Date() });
  } else {
    await db.collection('battle_rate_limits').add({ _id: docId, count: 1, day, updatedAt: new Date() });
  }
  return true;
}

exports.main = async (event, context) => {
  const { prompt, model } = event;
  if (!prompt || typeof prompt !== 'string') return { error: '缺少 prompt' };

  const route = MODEL_ROUTES[model];
  if (!route) return { error: `不支持的模型: ${model}` };

  const openId = context.OPENID || 'anonymous';
  if (!(await checkBudget(openId))) {
    return { error: '今日生成次数已达上限，请明日再来。' };
  }

  const apiKey = process.env[route.envKey];
  if (!apiKey) return { error: `模型 ${model} 的 API Key 未配置` };

  try {
    const res = await fetch(`${route.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` },
      body: JSON.stringify({ model, messages: [{ role: 'user', content: prompt }], stream: false }),
      signal: AbortSignal.timeout(90000),
    });
    if (!res.ok) {
      const errText = await res.text();
      return { error: `LLM API 错误: HTTP ${res.status} - ${errText}` };
    }
    const data = await res.json();
    return { text: data.choices?.[0]?.message?.content ?? '' };
  } catch (err) {
    return { error: `生成失败: ${err.message || err}` };
  }
};
```

- [ ] **Step 4: Create `battle-complete` (identical structure, separate function)**

`cloudbase/functions/battle-complete/package.json` — same as `battle-generate`.
`cloudbase/functions/battle-complete/index.js` — same logic as `battle-generate` (copy the file). Keeping them separate allows independent timeout and memory config.

- [ ] **Step 5: Register both functions in `cloudbaserc.json`**

Append to the `functions` array (after the existing `rag-retrieve` entry):

```json
{
  "name": "battle-generate",
  "runtime": "Nodejs18.15",
  "memorySize": 256,
  "timeout": 120,
  "handler": "index.main",
  "installDependency": true,
  "envVariables": {
    "HUNYUAN_API_KEY": "{{env.HUNYUAN_API_KEY}}",
    "HUNYUAN_BASE_URL": "{{env.HUNYUAN_BASE_URL}}",
    "MAAS_API_KEY": "{{env.MAAS_API_KEY}}",
    "MAAS_BASE_URL": "{{env.MAAS_BASE_URL}}"
  }
},
{
  "name": "battle-complete",
  "runtime": "Nodejs18.15",
  "memorySize": 256,
  "timeout": 120,
  "handler": "index.main",
  "installDependency": true,
  "envVariables": {
    "HUNYUAN_API_KEY": "{{env.HUNYUAN_API_KEY}}",
    "HUNYUAN_BASE_URL": "{{env.HUNYUAN_BASE_URL}}",
    "MAAS_API_KEY": "{{env.MAAS_API_KEY}}",
    "MAAS_BASE_URL": "{{env.MAAS_BASE_URL}}"
  }
}
```

- [ ] **Step 6: Verify existing tests are unaffected**

```bash
npm run test
```
Expected: `🎉 所有单元测试顺利通过！引擎算法 100% 符合格律规范。`

- [ ] **Step 7: Commit**

```bash
git add -A
git commit -m "feat(cloudbase): battle-generate + battle-complete cloud functions (4-model LLM relay)

Cloud function relay for 诗人大比拼 WeChat port. Routes to Hunyuan/Qwen/DeepSeek/GLM
via OpenAI-compatible API. Per-OPENID daily rate limiting.

Spec: docs/superpowers/specs/2026-07-11-wechat-battle-port-design.md"
```

---

### Task 2: RAG retrieval and HITL logging cloud functions

**Files:**
- Create: `cloudbase/functions/battle-retrieve/index.js`, `cloudbase/functions/battle-retrieve/package.json`
- Create: `cloudbase/functions/battle-log/index.js`, `cloudbase/functions/battle-log/package.json`
- Modify: `cloudbaserc.json`

**Interfaces:**
- Consumes: Existing knowledge base `poetrycorpus_c2de` on the CloudBase environment.
- Produces: `battle-retrieve` returns `{ results: PoemReference[] }` (same shape as web's `/api/retrieve`). `battle-log` writes to `battle_poems` collection and returns `{ ok: true }`.

- [ ] **Step 1: Create `cloudbase/functions/battle-retrieve/index.js`**

The function:
1. Receives `{ text, author?, topK? }` from the mini program.
2. Calls the CloudBase knowledge base search API: `POST https://{env}.api.tcloudbasegateway.com/v1/knowledge/search` with management API key.
3. Parses chunk headings (`## 标题 · 作者（朝代）`) into `PoemReference` objects.
4. If `author` is provided, post-filters results to matching author.
5. Returns `{ results: [...] }`.

```js
const KB_HEADING_RE = /^##\s*(.+?)\s*·\s*(.+?)（(.+?)）/;

exports.main = async (event) => {
  const { text, author, topK = 5 } = event;
  if (!text || typeof text !== 'string') return { results: [] };

  const envId = process.env.TCB_ENV || process.env.CBR_ENV_ID;
  const apiKey = process.env.KB_API_KEY;
  const kbName = process.env.KB_NAME;
  if (!apiKey || !kbName || !envId) return { results: [] };

  try {
    const res = await fetch(
      `https://${envId}.api.tcloudbasegateway.com/v1/knowledge/search`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` },
        body: JSON.stringify({ collectionView: kbName, search: { content: text.slice(0, 500), limit: topK * 2 } }),
        signal: AbortSignal.timeout(10000),
      }
    );
    const body = await res.json();
    const docs = body?.data?.documents ?? [];

    let results = docs.map((doc) => {
      const chunkText = doc?.data?.text ?? '';
      const match = chunkText.match(KB_HEADING_RE);
      return {
        text: chunkText.replace(/^##\s*.+\n+/, '').trim(),
        title: match?.[1] ?? '',
        author: match?.[2] ?? '',
        dynasty: match?.[3] ?? '',
        source: doc?.documentSet?.fileTitle ?? '',
      };
    }).filter((r) => r.text && r.title);

    if (author && typeof author === 'string') {
      results = results.filter((r) => r.author === author.trim());
    }

    return { results: results.slice(0, topK) };
  } catch {
    return { results: [] };
  }
};
```

- [ ] **Step 2: Create `cloudbase/functions/battle-log/index.js`**

The function:
1. Receives the generation record from the mini program.
2. Writes to CloudBase database `battle_poems` collection with `OPENID`.
3. Returns `{ ok: true }`.

```js
const tcb = require('@cloudbase/node-sdk');
const app = tcb.init({ env: tcb.SYMBOL_CURRENT_ENV });
const db = app.database();

exports.main = async (event, context) => {
  const openId = context.OPENID || 'anonymous';
  const { inputText, provider, model, form, finalPoem, fullMarkdown, iterations, totalRounds, isFullyValid, poet } = event;

  try {
    await db.collection('battle_poems').add({
      openId,
      provider: typeof provider === 'string' ? provider.slice(0, 64) : '',
      model: typeof model === 'string' ? model.slice(0, 64) : '',
      inputText: typeof inputText === 'string' ? inputText.slice(0, 4000) : '',
      form: typeof form === 'string' ? form : '',
      finalPoem: typeof finalPoem === 'string' ? finalPoem.slice(0, 2000) : '',
      fullMarkdown: typeof fullMarkdown === 'string' ? fullMarkdown.slice(0, 16000) : '',
      iterations: Array.isArray(iterations) ? iterations.slice(0, 10) : [],
      totalRounds: typeof totalRounds === 'number' ? totalRounds : 0,
      isFullyValid: isFullyValid === true,
      poet: typeof poet === 'string' ? poet.slice(0, 64) : '',
      createdAt: new Date(),
    });
    return { ok: true };
  } catch (err) {
    return { error: `日志记录失败: ${err.message || err}` };
  }
};
```

- [ ] **Step 3: Create `package.json` for both functions**

Both `battle-retrieve/package.json` and `battle-log/package.json`:

```json
{
  "name": "<function-name>",
  "version": "1.0.0",
  "main": "index.js",
  "dependencies": {
    "@cloudbase/node-sdk": "^2.0.0"
  }
}
```

(`battle-retrieve` doesn't need `@cloudbase/node-sdk` since it uses raw `fetch`, but include it for consistency. `battle-log` needs it for `db`.)

- [ ] **Step 4: Register in `cloudbaserc.json`**

Append to the `functions` array:

```json
{
  "name": "battle-retrieve",
  "runtime": "Nodejs18.15",
  "memorySize": 128,
  "timeout": 15,
  "handler": "index.main",
  "installDependency": false,
  "envVariables": {
    "KB_API_KEY": "{{env.KB_API_KEY}}",
    "KB_NAME": "{{env.KB_NAME}}"
  }
},
{
  "name": "battle-log",
  "runtime": "Nodejs18.15",
  "memorySize": 128,
  "timeout": 10,
  "handler": "index.main",
  "installDependency": true
}
```

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat(cloudbase): battle-retrieve + battle-log cloud functions

RAG retrieval relay (reuses poetrycorpus_c2de knowledge base) and HITL
logging for 诗人大比拼 WeChat port."
```

---

### Task 3: Poet configuration and prompt service for mini program

**Files:**
- Create: `miniprogram/src/services/poets.ts`
- Create: `miniprogram/src/services/prompts.ts`
- Copy: poet avatar images to `miniprogram/src/assets/`

**Interfaces:**
- Produces: `PoetConfig` type, `POETS` array (same as web), `MODELS` array, `assignModels()` function. `buildGeneratePrompt()` and `buildCorrectionPrompt()` (verbatim from web).

- [ ] **Step 1: Copy avatar images**

```bash
cp src/assets/poet_libai.jpg miniprogram/src/assets/
cp src/assets/poet_baijuyi.jpg miniprogram/src/assets/
cp src/assets/poet_liqingzhao.jpg miniprogram/src/assets/
cp src/assets/poet_sushi.jpg miniprogram/src/assets/
```

- [ ] **Step 2: Create `miniprogram/src/services/poets.ts`**

Port of `src/services/poets.ts` with the addition of `MODELS` and `assignModels()`:

```ts
export interface PoetConfig {
  id: 'libai' | 'baijuyi' | 'liqingzhao' | 'sushi';
  name: string;
  corpusAuthor: string;
  avatar: string;
  personaPrompt: string;
  sealLabel: string;
}

export const POETS: PoetConfig[] = [
  {
    id: 'libai',
    name: '李白',
    corpusAuthor: '李白',
    avatar: require('../assets/poet_libai.jpg'),
    personaPrompt: '盛唐浪漫主义诗人「诗仙」李白。文风狂放豪迈、想象奇特、飘逸洒脱。喜爱以"明月"、"美酒"、"剑客"、"仙境"、"狂风"等为核心意象，抒发狂傲不羁与孤独浪漫的情怀。请以仙气飘逸的口吻与气象进行创作，风格务必豪放不羁。',
    sealLabel: '太白'
  },
  {
    id: 'baijuyi',
    name: '白居易',
    corpusAuthor: '白居易',
    avatar: require('../assets/poet_baijuyi.jpg'),
    personaPrompt: '中唐现实主义诗人「诗魔」白居易。文风平易近人、通俗易懂、质朴自然，注重叙事与感伤，常以日常生活、闲适心境、琵琶、雨夜、落叶等为主题。请以温柔深情、真挚朴素的笔触创作，避免繁复生僻字词，字里行间洋溢闲适或淡淡的忧伤。',
    sealLabel: '香山'
  },
  {
    id: 'liqingzhao',
    name: '李清照',
    corpusAuthor: '李清照',
    avatar: require('../assets/poet_liqingzhao.jpg'),
    personaPrompt: '宋代婉约派词宗「一代才女」李清照。作品前期清新秀丽，后期感伤凄凉，文风细腻柔婉、情深意切。喜爱使用"黄花"、"梧桐"、"细雨"、"残茶"、"秋风"、"离愁"等闺阁与离别意象。请以细腻柔婉、含蓄哀伤的口吻与笔法进行创作，字句清丽，愁绪满怀。',
    sealLabel: '易安'
  },
  {
    id: 'sushi',
    name: '苏轼',
    corpusAuthor: '苏轼',
    avatar: require('../assets/poet_sushi.jpg'),
    personaPrompt: '北宋豪放派文豪「苏东坡」苏轼。作品旷达乐观、雄浑豪放，又兼具细腻清雅。常以"大江"、"明月"、"清风"、"竹杖芒鞋"、"烹茶"、"归田"等为核心意象，展现饱经沧桑后的超脱、释然与乐观。请以开阔大气、豁达超然的胸襟与笔力进行创作，既有豪迈气概，又富有人生哲理。',
    sealLabel: '东坡'
  }
];

export type ModelId = 'hunyuan-turbos-latest' | 'qwen-plus' | 'deepseek-chat' | 'glm-4-flash';

export const MODELS: { id: ModelId; label: string }[] = [
  { id: 'hunyuan-turbos-latest', label: '混元' },
  { id: 'qwen-plus', label: '通义' },
  { id: 'deepseek-chat', label: 'DeepSeek' },
  { id: 'glm-4-flash', label: '智谱' },
];

/** Randomly assigns 4 models to 4 poets (1:1 mapping, reshuffled each play). */
export function assignModels(): Record<PoetConfig['id'], ModelId> {
  const poetIds: PoetConfig['id'][] = ['libai', 'baijuyi', 'liqingzhao', 'sushi'];
  const modelIds = MODELS.map((m) => m.id);

  // Fisher-Yates shuffle on model IDs
  for (let i = modelIds.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [modelIds[i], modelIds[j]] = [modelIds[j], modelIds[i]];
  }

  return {
    [poetIds[0]]: modelIds[0],
    [poetIds[1]]: modelIds[1],
    [poetIds[2]]: modelIds[2],
    [poetIds[3]]: modelIds[3],
  } as Record<PoetConfig['id'], ModelId>;
}
```

- [ ] **Step 3: Create `miniprogram/src/services/prompts.ts`**

Copy `src/services/prompts.ts` verbatim. It imports only from `@poetry/core` (types and `FORM_LABELS`), which is already wired in the miniprogram Taro config.

- [ ] **Step 4: Commit**

```bash
git add -A
git commit -m "feat(miniprogram): poet config + prompts for 诗人大比拼

4-model assignment (Hunyuan/Qwen/DeepSeek/GLM → 4 poets), persona
prompts, and avatar assets. Prompts verbatim from web (model-agnostic)."
```

---

### Task 4: Battle service (client-side agentic loop via cloud functions)

**Files:**
- Create: `miniprogram/src/services/battleService.ts`

**Interfaces:**
- Consumes: `@poetry/core` (`checkPoem`, `extractPoem`, `PoemForm`, `PoemReference`), `poets.ts` (`POETS`, `PoetConfig`, `ModelId`, `MODELS`), `prompts.ts` (`buildGeneratePrompt`, `buildCorrectionPrompt`).
- Produces: `PoetState`, `PoetResult` types (same shape as web's `poetsBattle.ts`), `runPoetGeneration(inputText, poetId, model, form, onProgress)` function.

- [ ] **Step 1: Create `miniprogram/src/services/battleService.ts`**

Port of `src/services/poetsBattle.ts`:
- Replace `fetch('/api/generate')` with `Taro.cloud.callFunction({ name: 'battle-generate', data: { prompt, model } })`
- Replace `fetch('/api/complete')` with `Taro.cloud.callFunction({ name: 'battle-complete', data: { prompt, model } })`
- Replace `fetch('/api/retrieve')` with `Taro.cloud.callFunction({ name: 'battle-retrieve', data: { text, author, topK } })`
- Replace `fetch('/api/log')` with `Taro.cloud.callFunction({ name: 'battle-log', data: { ... } })`
- Remove streaming logic (v1 uses non-streaming calls)
- Keep the agentic correction loop (generate → `checkPoem` → `buildCorrectionPrompt` → `battle-complete` → verify, up to 2 retries)
- `PoetState.provider` field becomes `model: ModelId | null`

The key function signature:
```ts
export async function runPoetGeneration(
  inputText: string,
  poetId: PoetConfig['id'],
  model: ModelId,
  form: PoemForm,
  onProgress: (state: PoetState) => void
): Promise<PoetResult>
```

- [ ] **Step 2: Commit**

```bash
git add -A
git commit -m "feat(miniprogram): battleService — agentic loop via cloud functions

Client-side generate→verify→fix loop calling battle-generate/complete
cloud functions. Same correction logic as web, adapted for wx.cloud."
```

---

### Task 5: Battle page UI (Taro)

**Files:**
- Create: `miniprogram/src/pages/battle/index.tsx`
- Create: `miniprogram/src/pages/battle/index.config.ts`
- Create: `miniprogram/src/pages/battle/index.css`
- Create: `miniprogram/src/components/BattleCard.tsx`
- Modify: `miniprogram/src/app.config.ts`

**Interfaces:**
- Consumes: `battleService.ts`, `poets.ts` (`POETS`, `MODELS`, `assignModels`), `@poetry/core` (`FORM_LABELS`).
- Produces: Full battle page with input, 4-card grid, flip animation, model badges.

- [ ] **Step 1: Create `miniprogram/src/components/BattleCard.tsx`**

Taro component ported from the card rendering inside `PoetsBattlePage.tsx`:
- `<View>` instead of `<div>`, `<Image>` instead of `<img>`, `<Text>` instead of `<span>`
- CSS class-based flip animation (`transform: rotateY(180deg)`)
- Model badge shows the model label (混元/通义/DeepSeek/智谱) instead of provider
- Progress bar and status message
- `onClick` → `onTap` for card flip

- [ ] **Step 2: Create `miniprogram/src/pages/battle/index.tsx`**

Port of `PoetsBattlePage.tsx`:
- `<Textarea>` for input (200 char limit)
- `<Picker>` for poem form selection (五绝/七绝/五律/七律)
- "群贤挥毫" button triggers `handleStartBattle`
- `Promise.all` runs 4 poets in parallel via `runPoetGeneration`
- Card grid using `BattleCard` component
- State management with `useState` for `cards` record
- "内容由AI生成" label on generated poems (compliance)

- [ ] **Step 3: Create `miniprogram/src/pages/battle/index.config.ts`**

```ts
export default definePageConfig({
  navigationBarTitleText: '诗人大比拼',
  enableShareAppMessage: true,
})
```

- [ ] **Step 4: Create `miniprogram/src/pages/battle/index.css`**

Port the `.battle-*` CSS classes from `src/index.css`, adapted for WXSS:
- Replace `rem` units with `rpx` where appropriate
- CSS 3D transform for card flip
- Progress bar animation
- Model badge colors (4 distinct colors for 4 models)
- Shake animation keyframes

- [ ] **Step 5: Update `miniprogram/src/app.config.ts`**

Add the battle page as a subpackage to handle `@poetry/core`'s size:

```ts
export default defineAppConfig({
  pages: ['pages/index/index'],
  subpackages: [
    {
      root: 'pages/battle',
      pages: ['index'],
    },
  ],
  window: {
    backgroundTextStyle: 'light',
    navigationBarBackgroundColor: '#161a22',
    navigationBarTitleText: '声律华章',
    navigationBarTextStyle: 'white',
  },
})
```

- [ ] **Step 6: Initialize Taro cloud in `miniprogram/src/app.ts`**

Add `Taro.cloud.init()` in the app lifecycle if not already present:

```ts
import Taro from '@tarojs/taro'

Taro.cloud.init({
  env: 'poetry-d1gtn4dqt7cf6c57b', // or read from env config
})
```

- [ ] **Step 7: Verify Taro build**

```bash
cd miniprogram && npm run build:weapp
```

Expected: build completes without errors, output in `miniprogram/dist`.

- [ ] **Step 8: Commit**

```bash
git add -A
git commit -m "feat(miniprogram): 诗人大比拼 battle page UI

Full battle page with 4-poet card grid, flip animation, model badges,
input form, and agentic generation flow. Taro/React components."
```

---

### Task 6: WeChat sharing support

**Files:**
- Create: `miniprogram/src/services/shareService.ts`
- Modify: `miniprogram/src/pages/battle/index.tsx` (add share hooks)

**Interfaces:**
- Produces: `onShareAppMessage` hook for friend sharing, canvas-based share card generation for saving to album.

- [ ] **Step 1: Create `miniprogram/src/services/shareService.ts`**

WeChat-native sharing using:
- `Taro.useShareAppMessage` for friend sharing (returns title + path + imageUrl)
- `Taro.createCanvasContext` / `Canvas 2D` for rendering share cards (adapted from `shareImage.ts`)
- `Taro.canvasToTempFilePath` + `Taro.saveImageToPhotosAlbum` for saving

Key differences from web's `shareImage.ts`:
- Uses WeChat Canvas API (`wx.createOffscreenCanvas`) instead of DOM `<canvas>`
- Uses `wx.getImageInfo` to load avatar images instead of `new Image()`
- `canvas.toTempFilePath()` instead of `canvas.toBlob()`
- No `document.fonts.load()` — WeChat handles font loading differently

- [ ] **Step 2: Wire sharing into battle page**

In `miniprogram/src/pages/battle/index.tsx`:
- Add `useShareAppMessage` hook for forward sharing
- Add "分享" button on each poet card (calls `shareService`)
- Add "分享全部" button at bottom

- [ ] **Step 3: Commit**

```bash
git add -A
git commit -m "feat(miniprogram): WeChat sharing for 诗人大比拼

Friend forwarding via onShareAppMessage + canvas share card
generation for album save."
```

---

### Task 7: Setup documentation and environment configuration

**Files:**
- Create: `miniprogram/SETUP.md`
- Modify: `.env.cloudbase` (add new env var templates as comments)
- Modify: `miniprogram/project.config.json` (update appid placeholder)

**Interfaces:**
- Produces: Step-by-step setup guide for developers deploying the WeChat battle feature.

- [ ] **Step 1: Create `miniprogram/SETUP.md`**

Document:
1. Prerequisites (WeChat AppID, Tencent Cloud account, CloudBase CLI)
2. Environment variables needed (model API keys)
3. Cloud function deployment steps
4. Knowledge base setup (reuses existing `poetrycorpus_c2de`)
5. WeChat Developer Tools setup
6. Troubleshooting guide

- [ ] **Step 2: Update `miniprogram/project.config.json`**

Add comment about AppID:

```json
{
  "miniprogramRoot": "./dist",
  "projectname": "poetry-battle",
  "description": "声律华章·诗人大比拼",
  "appid": "touristappid",
  "setting": { "urlCheck": true, "es6": false, "enhance": false },
  "compileType": "miniprogram"
}
```

- [ ] **Step 3: Commit**

```bash
git add -A
git commit -m "docs: setup guide for 诗人大比拼 WeChat port

Environment configuration, cloud function deployment, and
troubleshooting documentation."
```

---

### Task 8: End-to-end verification and cleanup

**Files:**
- No new files. Verification only.

- [ ] **Step 1: Run all existing tests**

```bash
npm run test
npm run check
```

Expected: all pass, no regressions.

- [ ] **Step 2: Verify Taro build**

```bash
cd miniprogram && npm run build:weapp
```

Expected: clean build.

- [ ] **Step 3: Verify branch isolation**

```bash
git diff main --stat -- src/ functions/ public/ firebase.json firestore.rules firestore.indexes.json
```

Expected: no changes to Firebase deployment files.

- [ ] **Step 4: Update progress tracking**

Update `.superpowers/sdd/progress.md` with final status.

- [ ] **Step 5: Final commit (if any cleanup needed)**

```bash
git add -A
git commit -m "chore: end-to-end verification for wechat-battle branch"
```
