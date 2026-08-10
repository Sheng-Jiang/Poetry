# Semantic Generation Cache — Design

## Summary

A shared backend capability that avoids re-generating a poem when a new user's input means
roughly the same thing as one already seen. Applies to **both** the existing single-poem
generate flow (`agenticLoop.ts`) and the new poets-battle game (see
`docs/superpowers/specs/2026-07-07-poets-battle-design.md`) — real users paraphrase rather
than repeat text verbatim (confirmed by
looking at the 8-input 混元-vs-Gemini comparison set in `DEPLOY-CLOUDBASE.md`, all common
everyday sentiment/scene prompts that many users are likely to phrase similarly), so an
exact-text-match cache would rarely hit. This is a semantic (embedding-similarity) cache
instead.

## Motivation

- Poets-battle costs ~4x a single generation per play (4 poets, each with its own
  retrieve+generate+correct loop) against the same shared daily budget — caching materially
  reduces real LLM spend and latency for repeat-ish inputs.
- The single-poem flow benefits the same way, for the same reason (repetitive input
  patterns), so it's built as a shared capability from the start rather than bolted onto one
  feature and retrofitted later.

## Storage

New Firestore collection `generation_cache`, one doc per cached result:

```
{
  embedding: vector,               // same embedding model as RAG (gemini-embedding-001)
  context: {
    mode: 'single' | 'battle',
    poet?: string,                 // battle mode only — corpus author key
    form: PoemForm,                // 绝句/律诗 × 5/7-char, whatever the caller is generating
  },
  cacheVersion: string,            // see Invalidation below
  poemText: string,                // the final accepted poem only
  createdAt: Timestamp,
  hitCount: number,
}
```

No stored validation result. `checkPoem()` is cheap and pure, so it's always recomputed
client-side on the cached `poemText` rather than trusted from write time — this means engine
rule changes automatically apply retroactively to old cache entries without any special
handling.

## Lookup: folded into the existing `/api/retrieve` call

`/api/retrieve` already embeds the query text server-side and runs a Firestore vector query
for RAG reference lines (`handleRetrieve`, `functions/src/index.ts`) — extended by the
poets-battle spec to also accept an `author` filter. This design adds the cache lookup to the
**same call** rather than a new endpoint, since both need the identical embedding:

1. Pre-filter `generation_cache` by `context` (mode/poet/form) and current `cacheVersion`
   equality.
2. `findNearest` on the just-computed query embedding within that filtered set, distance
   measure COSINE.
3. If the nearest result's similarity exceeds **0.95** (conservative threshold — chosen to
   only reuse very close paraphrases, minimizing the risk of a reveal that feels mismatched to
   what the user actually typed), return it as `cacheHit: { poemText }` alongside the normal
   `references` array. Otherwise `cacheHit` is omitted.

No new network round trip, no new budget cost — this rides on the same call that already
happens once per generation attempt (per poet, in battle mode) and is already
budget-guarded by the existing `DAILY_CALL_LIMIT` transaction.

## Write-through: folded into the existing `/api/log` call

`/api/log` already receives the final HITL record (`inputText`, `iterations[]`, final poem,
`isFullyValid`, `provider`/`model`, and — per the poets-battle spec — `poet`) at the end of
every generation attempt. This design extends that handler: when `isFullyValid === true`, it
additionally re-embeds `inputText` and upserts a `generation_cache` doc tagged with the same
`context` shape used at lookup time. **Only fully-valid poems are ever cached** — a cache hit
can therefore never surface a poem with known 格律 errors, regardless of how it originally
scored.

`/api/log` is not budget-guarded today (confirmed: `DAILY_CALL_LIMIT` is enforced on
`/api/generate`, `/api/complete`, `/api/mood`, `/api/retrieve`, not `/api/log`), so this
write-through doesn't add new budget-accounting logic either.

## Invalidation: `cacheVersion`

A manually-bumped constant (e.g. in `functions/src/index.ts`), tied to *either* prompt/persona
changes (`prompts.ts`, `poets.ts`) *or* rhythm-engine rule changes. Bumping it makes every
existing cache entry unreachable at once (the pre-filter equality check excludes them),
avoiding stale-quality poems being served after either kind of change. This is a discipline
requirement, not automatic — flagged as a comment at the constant's definition site reminding
future editors to bump it when they touch either surface.

## Client-side integration

Both `agenticLoop.ts` (single-poem flow) and `poetsBattle.ts` (new, per the poets-battle spec)
call retrieve before generating; both now check the returned `cacheHit` first:

- **Hit:** skip the generate/correct loop entirely — use `poemText` directly, run `checkPoem()`
  on it locally for display. Zero further LLM calls, zero further budget cost. In battle mode,
  this means that poet's card can reveal near-instantly, independent of which provider it was
  randomly assigned that play (a cache hit reuses the poem regardless of provider — the point
  is speed/cost savings, not provider consistency).
- **Miss:** proceed exactly as today (generate → check → correct, up to 2 retries); on
  eventual success, the existing `/api/log` call now also seeds the cache for next time.
- **Lookup failure:** fails open — treated as a miss, proceeding with normal generation. Matches
  the existing best-effort pattern for `retrieveSimilar()` (falls back to ungrounded RAG on
  failure).

## Cross-cloud scope

v1 implements this only in Firestore, for the Firebase flavor — where both consuming flows
(single-poem generate, poets-battle) already live. The future CloudBase-hosted/mini-program
flavor gets its own parallel implementation against CloudBase's own database when that work
resumes, built to the same design (embedding-similarity lookup + write-through + version-based
invalidation) rather than cross-cloud calls into this Firestore collection — matching the
project's existing dual-stack convention where features land on both stacks independently
(see `docs/superpowers/specs/2026-07-05-tencent-miniprogram-port-design.md`).

## Out of scope / deferred

- Looser similarity thresholds / tuning — start conservative (0.95), revisit only if hit rate
  in practice is too low to matter.
- Cross-cloud shared cache (one physical store both clouds call into) — rejected in favor of
  parallel per-flavor implementations, consistent with the rest of the project.
- Automatic `cacheVersion` derivation (e.g. hashing prompt/engine source files) — manual bump
  is simpler for v1; revisit only if stale cache incidents from forgotten bumps become a
  recurring problem.

## Testing

- Unit coverage for the cache pre-filter + threshold logic (mocked Firestore `findNearest`
  results at various similarity scores, confirming the 0.95 cutoff behaves as expected).
- Unit coverage confirming only `isFullyValid === true` results are ever written.
- Manual E2E: submit the same prose twice with slightly different phrasing, confirm the second
  call returns a cache hit and skips generation (observable via network calls / logged
  `totalRounds`).
- Rhythm engine (`npm run test`) is unchanged; existing coverage stays valid.
