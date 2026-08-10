# 诗人大比拼 WeChat 小程序 Port — Design

Date: 2026-07-11
Status: Pending approval

## Goal

Port the **诗人大比拼** (Poets' Battle) feature — and only this feature — from the
Firebase-hosted web SPA to a **WeChat 小程序 (Mini Program)** backed entirely by Tencent
Cloud. The 4 poets now compete using 4 Chinese LLMs (Hunyuan, Qwen, DeepSeek, GLM) instead
of the web version's 2-way Gemini/混元 split. The existing Firebase deployment is untouched.

This is a **standalone, free-to-use mini program** from day one. 格律写诗 (the
SmartComposer / checker flow) is explicitly deferred to a later port.

## Non-goals

- Modifying any file in the existing Firebase deployment (`src/`, `functions/`, `public/`,
  `.github/`, `firebase.json`, `firestore.*`).
- Porting 格律写诗 / the SmartComposer / ResultsPanel / GenerationPanel / `agenticLoop.ts`
  flows — deferred.
- User accounts beyond WeChat's implicit `OPENID`. No "我的作品" history UI.
- Monetization infrastructure. The app is free.
- Using Gemini for this port. All LLM calls go to Chinese models on Tencent Cloud.

## Platform choice: 小程序 (not 小游戏)

| Factor | 小程序 | 小游戏 |
|---|---|---|
| **UI model** | WXML/WXSS (HTML-like, native components) | Canvas-only, everything hand-drawn |
| **Text rendering** | Native `<rich-text>`, CSS typography — ideal for poetry | Must paint every glyph; no CSS fonts |
| **LLM / HTTP** | `wx.request`, `wx.cloud.callFunction` — standard | Same, but all UI custom |
| **Sharing** | `onShareAppMessage` built-in | Designed for game mechanics |
| **Review** | Standard 1-3 day review | Game-category review, stricter, needs game ICP |
| **Existing code** | `miniprogram/` already uses Taro→weapp | Would rewrite everything to canvas |
| **Free app** | Straightforward | Designed around in-app purchases |

**Verdict:** 小程序 is the clear winner. The app is text-heavy, form-driven, and
content-oriented — exactly what 小程序 excels at. 小游戏 adds massive overhead (canvas
rendering, custom text layout) with zero benefit.

## LLM access strategy

### Available paths (from bidcopilot's `DEPLOY-TENCENT.md`)

| Path | Description | Endpoint |
|---|---|---|
| **(a) CloudBase AI SDK** | `@cloudbase/js-sdk` AI gateway, client-side | `{env}.api.tcloudbasegateway.com/v1/ai/cloudbase` |
| **(b) Open API — Singapore** | OpenAI-compatible, `tokenhub-intl.tencentmaas.com` | International |
| **(c) Open API — China** | Official Hunyuan product, `api.hunyuan.cloud.tencent.com/v1` | Domestic |

### Decision: (c) domestic Open API via CloudBase cloud function relay

1. **小程序 cannot call arbitrary HTTPS endpoints directly** — only whitelisted domains.
   A cloud function relay sidesteps this: the mini program calls `wx.cloud.callFunction()`,
   which is always allowed; the function (server-side) calls the LLM API unrestricted.
2. **API keys stay server-side** — the mini program bundle never contains secrets.
3. **Lowest latency** for China users (vs Singapore in path (b)).
4. **Path (a) CloudBase AI SDK** couples to the `cloudbase` provider/model bucket, which
   already caused token quota pain (`DEPLOY-CLOUDBASE.md` §排障). The standard
   OpenAI-compatible API gives full model flexibility.
5. **Multi-model support** — all 4 target models (Hunyuan, Qwen, DeepSeek, GLM) are
   available as OpenAI-compatible endpoints on Tencent Cloud's model marketplace.

### 4-model design

Each battle play randomly assigns 4 models to 4 poets (1:1), shuffled each time:

| Model | Access via |
|---|---|
| `hunyuan-turbos-latest` | `api.hunyuan.cloud.tencent.com/v1` (domestic Hunyuan API) |
| `qwen-plus` | Tencent MaaS marketplace (OpenAI-compatible) |
| `deepseek-chat` | Tencent MaaS marketplace (OpenAI-compatible) |
| `glm-4-flash` | Tencent MaaS marketplace (OpenAI-compatible) |

The cloud function accepts a `model` parameter and routes to the appropriate base URL + API
key from environment variables. All use the same OpenAI-compatible chat completions format.

## Architecture

```
Poetry/ (one repo, npm workspaces, wechat-battle branch)
├─ packages/core/          EXISTING — shared, platform-agnostic (unchanged)
│   ├─ rhythmEngine.ts     checkPoem(), extractPoem()
│   ├─ poemParser.ts       extractPoem()
│   ├─ pingshui.ts         (~2MB dictionary, never hand-edited)
│   └─ types.ts            PoemForm, PoemReference, etc.
│
├─ src/                    EXISTING web app — UNTOUCHED on this branch
├─ functions/              EXISTING Firebase backend — UNTOUCHED on this branch
│
├─ miniprogram/            EXISTING Taro scaffold (Phase 1 checker) — EXTENDED
│   ├─ src/pages/battle/   NEW battle page
│   ├─ src/services/       NEW battleService, prompts, poets, shareService
│   └─ src/components/     NEW BattleCard
│
└─ cloudbase/functions/    EXISTING CloudBase functions — EXTENDED
    ├─ hitl-log/           EXISTING
    ├─ rag-retrieve/       EXISTING
    ├─ battle-generate/    NEW — streaming LLM relay (4 models)
    ├─ battle-complete/    NEW — non-streaming LLM relay (corrections)
    ├─ battle-retrieve/    NEW — RAG relay for battle (author-filtered)
    └─ battle-log/         NEW — HITL logging for battle records
```

### Backend (cloud functions)

All 4 new cloud functions are **plain 云函数** (not 云托管), deployed via `tcb fn deploy`:

- **`battle-generate`**: accepts `{ prompt, model }`, calls the appropriate LLM endpoint,
  returns the complete response (non-streaming for v1 simplicity — see Streaming below).
- **`battle-complete`**: accepts `{ prompt, model }`, non-streaming completion for
  correction rounds. Same model routing as `battle-generate`.
- **`battle-retrieve`**: accepts `{ text, author?, topK? }`, calls the existing knowledge
  base (`poetrycorpus_c2de`) via `/v1/knowledge/search` with management API key. Returns
  `PoemReference[]`.
- **`battle-log`**: accepts generation record, writes to CloudBase database `battle_poems`
  collection with WeChat `OPENID`.

Rate limiting: per-`OPENID` daily counter in CloudBase database, checked by
`battle-generate` before calling the LLM.

### Client (Taro mini program)

- **`battleService.ts`**: port of `src/services/poetsBattle.ts`. Calls cloud functions
  instead of `/api/*`. Runs `checkPoem()` / `extractPoem()` client-side from `@poetry/core`.
  The agentic correction loop (generate → verify → fix, up to 2 retries) runs client-side,
  driving the cloud functions.
- **`prompts.ts`**: direct copy of `src/services/prompts.ts` — prompts are model-agnostic
  (already work with both Gemini and Hunyuan on the web).
- **`poets.ts`**: same 4 poet configs (李白, 白居易, 李清照, 苏轼) with persona prompts.
- **`pages/battle/index.tsx`**: the battle page UI, ported from `PoetsBattlePage.tsx`.

### Streaming decision (v1)

WeChat `wx.cloud.callFunction()` does not support SSE/streaming. For v1, each generation
uses a **single non-streaming call** with a loading animation. The cloud function sets a
generous timeout (120s). This is the simplest approach and matches how correction rounds
already work (non-streaming `handleComplete`). Streaming can be added later via WebSocket
or polling.

## Package size

`pingshui.ts` (~2MB) exceeds the mini program 2MB main package limit. Solution: **Taro
subpackage** — the battle page + `@poetry/core` go into a subpackage (4MB limit each).
The main package stays under 2MB with just the app shell. This is the same approach used
by the existing Phase 1 checker miniprogram.

## Feature mapping (web → WeChat)

| Web Feature | WeChat Port | Notes |
|---|---|---|
| Input textarea + form selector | `<textarea>` + `<picker>` | Native components |
| 4-poet card grid + flip | CSS 3D transform cards | WeChat supports `transform-style: preserve-3d` |
| SSE streaming generation | Non-streaming + loading animation | v1 simplicity |
| `checkPoem()` client-side | Same `@poetry/core` | Pure logic, no browser deps |
| RAG via `/api/retrieve` | `wx.cloud.callFunction('battle-retrieve')` | Same knowledge base |
| Provider badges (Gemini/混元) | Model badges (4 models) | 4 distinct LLMs |
| Share → native share / canvas | `wx.shareAppMessage` + canvas card | WeChat-native |
| HITL logging to Firestore | CloudBase database | Same schema |
| Daily rate limiting | CloudBase database counter | Per-OPENID |

## Compliance (WeChat-specific)

- **Content security**: WeChat requires AI-generated text to pass
  `openapi.security.msgSecCheck`. Called from `battle-log` after the loop finishes.
- **AI content labeling**: "内容由AI生成" label on generated poems (生成式人工智能服务管理
  暂行办法 + 2025 AI-content labeling rules).

## Risks

1. **Model availability/quota on Tencent MaaS** — all 4 models need active subscriptions
   with sufficient quota. Validate before execution.
2. **Cloud function timeout** — 云函数 default timeout is 3s; LLM calls need 60-120s.
   Must configure `timeout` in `cloudbaserc.json`.
3. **Subpackage size** — `@poetry/core` with pingshui is ~2MB; the battle page code adds
   to that. Must fit within the 4MB subpackage limit.
4. **Knowledge base author filtering** — the existing `poetrycorpus_c2de` knowledge base
   stores author info in chunk headings but the search API may not support author filtering.
   The `battle-retrieve` function may need to post-filter results client-side.

## Testing

- `npm run test` — existing `@poetry/core` engine tests (no changes to core).
- `cd miniprogram && npm run build:weapp` — Taro build must produce valid output.
- Manual E2E in 微信开发者工具: full battle flow, sharing, rate limiting.
- Confirm all 4 models produce parseable output via `extractPoem()` + `checkPoem()`.
