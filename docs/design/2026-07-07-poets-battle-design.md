# 诗人大比拼 (Poets' Battle) — Design

## Summary

A new, standalone mini-game page for 声律华章. The user types a short mood/scene in
prose (≤200 Chinese characters, reusing the existing prose-length limit). Four historical
poets — 李白, 白居易, 李清照, 苏轼 (苏东坡) — each write a poem inspired by that input, in
parallel, grounded by RAG retrieval over their own corpus lines. Every play, 2 poets are
randomly assigned to Gemini and 2 to 混元 (Tencent Hunyuan), reshuffled each time. Four
face-down cards appear immediately on submit; each shakes independently the instant its own
poet finishes (staggered, not synchronized); tapping a card flips it to reveal the poem only.
A failed card shows its own error state without blocking the other three. Every play logs to
the existing HITL pipeline, tagged with poet + provider, and each of the 4 generations counts
as an ordinary call against the existing shared per-client daily budget.

This is a v1 of the B3 "你是哪位诗人" fun-feature line already flagged in the product
roadmap — it turns the existing vector-similarity RAG grounding into a playful, replayable
experience instead of a plain reference list.

## Scope for v1

- **Hosting: Firebase/Gemini flavor only.** Both providers are called server-side through
  the existing Firebase Functions proxy (see Architecture below), so this feature ships
  entirely on Firebase Hosting. The CloudBase-hosted 混元 flavor (client-side CloudBase SDK,
  `poetry-d1gtn4dqt7cf6c57b`) is untouched by this work. Porting this specific game to
  CloudBase hosting / the WeChat 小程序 is explicitly deferred (see Out of Scope).
- Standalone page/route, not integrated into the existing `SmartComposer` check/generate flow.
- Exactly 4 poets, fixed roster: 李白, 白居易, 李清照, 苏轼. No user-configurable roster in v1.
- Exactly 2 LLM providers: Gemini and 混元, always split 2-and-2, shuffled per play. No more
  providers in v1 (see Out of Scope for why 4-distinct-LLM was evaluated and deferred).
- Poem reveal shows the poem text only — no 格律 validation badge in the UI (unlike
  `ResultsPanel`).

## Out of scope / deferred

- **Genuinely 4 distinct LLM providers.** Evaluated during brainstorming: today only Gemini
  and 混元 are integrated; reaching 4 distinct providers means onboarding 2 more from scratch,
  each roughly its own integration project (new SDK, credentials, budget guard, quirks) —
  comparable in size to the original 混元 port (see
  `docs/superpowers/specs/2026-07-05-tencent-miniprogram-port-design.md`). Treat as a
  separate future project if desired, not folded into this feature.
- **Expanding RAG corpus depth for 白居易 (116 lines).** Confirmed sufficient for v1 relative
  to 李白 (286) — see Corpus Data below. Revisit only if retrieved references turn out
  low-quality/repetitive in practice. (苏轼/李清照 depth is addressed below — no longer
  deferred, see Corpus Expansion.)
- **CloudBase-hosted / WeChat 小程序 version of this game.** Follows the project's established
  prototype-on-web-first-then-port pattern. Revisit once this web version is proven, per
  `docs/superpowers/specs/2026-07-05-tencent-miniprogram-port-design.md`.
- **Synchronized reveal mode**, **in-game 格律 validation badge**, **whole-play retry on
  partial failure** — all considered and explicitly rejected in favor of the staggered/
  poem-only/isolated-failure choices below.

## Corpus data (verified during brainstorming)

Source corpora already used by both RAG pipelines (唐诗三百首 + 宋词三百首 via
`chinese-poetry/chinese-poetry`) have per-poem `author` fields, preserved end-to-end:
Firestore `poem_lines` docs (`functions/src/ingest.ts:87-96`,
`functions/scripts/embedCorpus.ts:121-130`) and CloudBase 知识库 chunk headings
(`cloudbase/scripts/buildKbFiles.ts:45`, parsed back by
`cloudbase/functions/rag-retrieve/index.js:8-21`). Neither retrieve endpoint currently
*filters* by author — the field is stored but unused as a query param.

Line-level pool sizes (the actual retrieval unit) confirmed by direct corpus fetch:

| Poet | Poems | Lines |
|---|---|---|
| 李白 | 51 | 286 |
| 白居易 | 6 | 116 |
| 苏轼 | 10 | 81 |
| 李清照 | 5 | 38 |

苏轼 is stored as "苏轼" in the corpus — never "苏东坡" — so the display name must map to
that corpus author key when filtering.

## Corpus expansion for 苏轼 / 李清照

The 三百首 anthologies (above) left 苏轼 and 李清照 with much thinner pools than 李白 —
a real fairness gap, not just a v1 shortcut. `chinese-poetry/chinese-poetry` also hosts the
full 全宋词 collection (22 shard files, `宋词/ci.song.*.json`, ~21,050 entries total), which
has far deeper per-author pools, confirmed by direct fetch:

| Poet | 三百首 subset | Full 全宋词 |
|---|---|---|
| 苏轼 | 10 poems / 81 lines | 362 poems / 2,583 lines |
| 李清照 | 5 poems / 38 lines | 52 poems / 347 lines |

Both end up with pools comparable to or larger than 李白's 286 lines. This is a one-time
addition to the existing ingest sources in `functions/src/ingest.ts` and
`functions/scripts/embedCorpus.ts`: fetch the 22 `ci.song.*.json` shards, filter entries where
`author` is exactly `苏轼` or `李清照`, and feed them through the same t→s conversion +
embedding pipeline already used for the two `*三百首` sources, appending to `poem_lines`. No
new architecture — just more source data for the same pipeline. (Not extended to 白居易/李白,
whose existing pools are already adequate — see Out of Scope.)

## Architecture

### Backend (both providers, server-side, symmetric)

Both Gemini and 混元 are called **server-side** through the existing Firebase Functions
proxy — no client-side CloudBase SDK path is used for this feature (that path remains
exclusive to the CloudBase-hosted flavor, untouched).

- New `HUNYUAN_KEY` Secret Manager secret, alongside the existing `GEMINI_KEY`. A new small
  Node client in `functions/src/` calls Tencent's OpenAI-compatible 混元 API (standard
  `openai`-SDK-shaped REST call against Tencent's base URL) — a conventional server-side
  integration, simpler than the existing browser-side CloudBase SDK path.
- `handleGenerate` / `handleComplete` (`functions/src/index.ts`) gain a
  `provider: 'gemini' | 'hunyuan'` field on the request body and branch to the right client.
  Prompts are already provider-agnostic plain strings, so no prompt-building changes are
  needed for the provider switch itself.
- **RAG stays single-path:** all 4 poets ground against the existing Firestore `poem_lines`
  collection only (not the CloudBase 知识库 relay) — since this feature is one backend now,
  there's no reason to also call the CloudBase retrieval path. `handleRetrieve` gains an
  optional `author` param, adding a `.where('author', '==', author)` clause before
  `findNearest` in `functions/src/index.ts`.
- Budget: no new logic. Each of the 4 poets' generate+retrieve calls naturally increments the
  existing shared `DAILY_CALL_LIMIT` (150/day) transaction keyed by `clientId` — a play simply
  costs ~4x what a single-poem generation costs today (4 poets each running the same
  retrieve+generate+correct pattern as one existing single-poem flow), against the same shared
  counter.
- HITL logging: `/api/log` payload gains a `poet` field alongside the existing `provider`/
  `model` stamps, so the flywheel captures persona alongside provider per record.

### Client

- New independent module (e.g. `src/services/poetsBattle.ts`). Does **not** go through
  `aiProvider.ts`'s build-time dispatcher or import `agenticLoop.ts` — those stay untouched,
  serving only the existing single-poem check/generate flow.
- For each of the 4 poets: calls the proxy with `{ text, provider, persona, author }`, then
  runs its own local correction loop (generate → `checkPoem` → feed errors back → retry, up to
  2 retries) — the same generate-check-correct pattern as `agenticLoop.ts`, but parameterized
  by persona/provider per call instead of hardwired to one build-time provider.
- The 4 calls run concurrently; the UI consumes each poet's result independently as it
  resolves (not via `Promise.all`), driving the staggered per-card reveal.
- Provider assignment: each play, poets are shuffled into 2 groups of 2 (one of the 6 possible
  2-2 splits), one group on Gemini, one on 混元.

### Persona configuration

A new static config, e.g. `src/services/poets.ts`: for each of the 4 poets, a short
persona-prompt fragment (era, biography highlights, signature imagery/tone), a portrait asset
reference, and the corpus author key (with the 苏东坡→苏轼 alias mapping). Interpolated into
`buildGeneratePrompt` (`src/services/prompts.ts`), which gains a new optional `persona` param.

### UI

New standalone route, own input box (reuses the existing 200-char prose limit constant). On
submit: all 4 face-down cards appear immediately, portrait + name visible, poem hidden. Each
card shakes independently the moment its own generation resolves — turning the known
Gemini-vs-混元 latency difference into part of the fun rather than hiding it behind a
synchronized wait. Tap-to-flip reveals the poem text only, styled consistent with the existing
`PoemRenderer`/calligraphy presentation — no 格律 badge. A card whose generation fails (network
error, provider outage, budget exhausted) shows its own isolated error state
(e.g. "此诗人今日灵感全无") without affecting the other 3 cards or requiring a full retry.

## Risk validation

The original architecture draft assumed 混元 would be called client-side via the CloudBase
SDK from a Firebase-hosted page — an unproven cross-origin/cross-cloud interop (Firebase
Functions CORS + CloudBase SDK allowed-origins). Switching 混元 to the OpenAI-compatible
server-side API removes that risk entirely: both providers become ordinary same-origin proxy
calls. The remaining, much smaller validation task: a throwaway script confirming the new
`HUNYUAN_KEY` + OpenAI-compatible endpoint responds correctly server-side before wiring it
into `handleGenerate`/`handleComplete`.

## Testing

- New throwaway spike script validating the server-side Hunyuan API call (discarded after
  confirming, not part of the shipped code).
- Unit coverage for the new `author` filter query logic (Firestore `where` clause) with
  mocked results.
- Manual browser E2E for the actual game play (LLM output isn't deterministically testable —
  matches the project's existing verification pattern for AI-generated content).
- Rhythm engine (`npm run test`) is unchanged by this work; existing coverage stays valid.
