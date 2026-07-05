# 声律华章 — WeChat 小程序 Port (Tencent CloudBase) Design

Date: 2026-07-05
Status: Approved for planning

## Goal

Reach mainland China users, for whom Google (Gemini, Firebase) is unreachable, by shipping
声律华章 as a WeChat 小程序 backed entirely by Tencent Cloud (CloudBase). The user already
holds a 腾讯云 subscription and wants to use Tencent's own LLM (混元, via CloudBase AI+)
rather than proxy Gemini calls through mainland-unfriendly infrastructure.

The mini program ships with **full feature parity from day one**: the deterministic rhythm
checker, the agentic generate→verify→correct loop, and RAG-grounded generation — not a
staged subset.

## Non-goals

- Retiring the existing Firebase/Gemini web app. It keeps running, maintained, as its own
  independent target audience (non-mainland users, existing testers).
- Unifying the two backends' data stores. Each platform logs HITL data to its own database;
  no cross-cloud sync.
- User accounts / login. Anonymous parity with the web app — no "我的作品" history UI in
  this phase, though `OPENID`-keyed logging leaves the door open for it later.
- Automating WeChat's manual mini-program review/publish step — platform constraint, not
  something CI can close.

## Architecture overview

Two independent, fully-featured stacks that share only pure, platform-agnostic logic:

```
Poetry/ (one repo, npm workspaces)
├─ packages/core/          NEW — shared, platform-agnostic
│   ├─ rhythmEngine.ts     (moved from src/utils, unchanged)
│   ├─ poemParser.ts       (moved from src/utils, unchanged)
│   ├─ pingshui.ts         (moved from src/data, unchanged, never hand-edited)
│   ├─ testEngine.ts       (moved from src/utils — one test harness, both platforms)
│   └─ agenticLoop.ts      (retry/verify orchestration; model client is injected)
│
├─ src/                    EXISTING web app — imports packages/core, otherwise untouched
├─ functions/               EXISTING Firebase backend — untouched
│
├─ miniprogram/             NEW — Taro (React) app, imports packages/core
│   ├─ src/pages/           SmartComposer/GenerationPanel/ResultsPanel rebuilt as Taro
│   └─ project.config.json
│
└─ cloudfunctions/          NEW — Tencent CloudBase backend
    ├─ budget-guard/         plain 云函数: per-OPENID daily call-count check/increment
    └─ hitl-logger/          plain 云函数: content-security check + write iterations[] log
```

The one non-trivial refactor of *existing* code this port requires: `agenticLoop.ts` moves
to `packages/core` behind an injected model-client interface
(`generate(prompt) → stream`, `correct(prompt) → stream`), so the same retry/verify/
correction loop drives a Gemini-backed client (web, unchanged behavior) and a
混元-backed client (mini program). Everything else in `packages/core` moves verbatim.

**Prompt strings are not shared.** `buildGeneratePrompt`/`buildCorrectionPrompt` live in
`geminiService.ts` today, tuned for Gemini's instruction-following. 混元 will likely need
its own tuned prompt strings in a parallel `hunyuanService.ts`-equivalent inside
`miniprogram/`. Only orchestration (`agenticLoop.ts`) and parsing/checking
(`poemParser.ts`, `rhythmEngine.ts`) are truly shared.

## Frontend (Taro)

Taro compiles React-style JSX/hooks to native 小程序 — state logic ports mechanically;
markup/styling is rebuilt against Taro's component set (WXML/WXSS, no raw DOM).

| Web (`src/components`) | Taro (`miniprogram/src`) | Notes |
|---|---|---|
| `App.tsx` | page holding `inputText`/`checkResult`/`genRequest` | same hook logic |
| `SmartComposer.tsx` | Taro `<textarea>`/`<button>` layout | `detectIntent` reused verbatim from `packages/core` |
| `GenerationPanel.tsx` | Taro component, `key`-remount per `genRequest` | drives `agenticLoop` from `packages/core` |
| `MarkdownRenderer` | **mp-html** (community lib for incremental markdown/HTML rendering + typewriter effect in mini programs) | fed the accumulating stream |
| `ResultsPanel`/`PoemRenderer` | Taro `<text>` spans, WXSS status classes | direct 1:1 port |

## Backend & LLM

**No custom streaming relay service.** WeChat's base library (≥3.7.1) ships
`wx.cloud.extend.AI`, a client SDK that calls CloudBase AI+ models (混元/DeepSeek)
*directly from the mini program* over WeChat's private cloud channel, with native SSE
streaming and chunk decoding already handled. This avoids both a custom 云托管 relay and
the mini-program domain-whitelist/ICP-filing requirement entirely.

- `miniprogram/` calls 混元 and the 知识库 directly via `wx.cloud.extend.AI`.
- The 混元 model-client implementation (parallel to `geminiService.ts`) wraps these calls;
  `agenticLoop.ts`'s orchestration and `checkPoem` verification stay client-side and
  identical to today's flow.
- Two small **plain 云函数** (no streaming needed, so no 云托管 required):
  - `budget-guard` — per-`OPENID` daily call-count check/increment (mirrors
    `DAILY_CALL_LIMIT`), called once before a generation starts.
  - `hitl-logger` — runs the WeChat content-security check, then writes the finished
    `iterations[]` chain to the CloudBase database (mirrors `/api/log`).

## RAG / retrieval

**Primary approach:** CloudBase AI+'s built-in 知识库 (managed knowledge base) — upload the
唐诗三百首/宋词三百首 corpus, query it for grounding. Least infra, no vector index to
manage, no separate 腾讯云向量数据库 resource.

**Fallback approach:** if the 知识库's retrieval API only synthesizes answers rather than
returning raw top-k chunks (which `buildGeneratePrompt` needs to inject verbatim), fall
back to a custom pipeline mirroring today's Firestore approach: call an embedding model,
store vectors in a CloudBase database collection, hand-roll cosine-similarity retrieval.

This is the first thing to validate (see Risks).

## Data model, identity, compliance

**Identity:** CloudBase cloud functions automatically receive the caller's `OPENID` in the
function context — no explicit login flow needed. Used as the `budget-guard` rate-limit
key. Anonymous parity with web otherwise.

**CloudBase database collections:**
- `poems` — mirrors the Firestore HITL log (`input` → `iterations[]` → final); written only
  by `hitl-logger`.
- `call_budget` — per-`OPENID` per-day counter; read/incremented only by `budget-guard`.
- Both get security rules denying all direct client read/write — same deny-all posture as
  `firestore.rules` today. The 知识库 corpus is managed by CloudBase AI+, not a collection
  we hand-roll.

**Compliance — new surface, not present in the web app:**
- WeChat requires AI-generated text shown to users to pass a content-security check
  (`openapi.security.msgSecCheck`) before display. Called from `hitl-logger` right after the
  loop finishes, before the poem is returned to the UI. Needs a UX decision for the
  flagged/rejected case.
- Chinese regulation (生成式人工智能服务管理暂行办法 + 2025 AI-content labeling rules)
  requires visibly labeling generated content — add a persistent "内容由AI生成" label
  wherever a generated poem is shown. Mini-program-only UI work; the web app has no such
  obligation today.

## Deployment & CI

Extend CI (or add a parallel workflow) to: build `packages/core` and run its test harness,
`taro build --type weapp`, deploy the two cloud functions via the CloudBase CLI, and upload
the mini program bundle via `miniprogram-ci` (needs a new private-key credential secret,
analogous to `FIREBASE_SERVICE_ACCOUNT`). CI can only reach "uploaded, awaiting submission"
— release-to-production still requires manual submission and WeChat's manual review. That's
a platform constraint, not a gap in this design.

## Testing

`packages/core`'s existing `npm run test` engine harness becomes the single correctness gate
for both platforms — any engine change must pass it regardless of which UI touched it.
Mini-program-specific flows are smoke-tested manually via 微信开发者工具's simulator before
each release; automated E2E coverage for the Taro UI is out of scope for this phase (mini
program automation tooling is weaker than the web's).

## Risks & open questions

1. **知识库 raw-chunk retrieval uncertainty** — may force a fallback to a custom vector
   pipeline. First thing to spike.
2. **`wx.cloud.extend.AI` availability/quota/pricing** not fully confirmed from docs —
   validate before finalizing `budget-guard` logic against it.
3. **Content security check** adds latency and a new failure mode (flagged content) the web
   app doesn't have.
4. **Prompt tuning is per-provider**, not shared — 混元 prompts will need their own tuning
   pass, not a straight copy of the Gemini prompt strings.
5. **Scope of the Taro rewrite** — the whole `components/` tree is real multi-week effort.
   Recommend the first tangible milestone be the `packages/core` extraction plus one working
   end-to-end page (rhythm checker only, no AI) before building out the generation UI, even
   though full parity is the release target.
