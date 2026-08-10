# Per-User Battle History ("我的诗") — Design

## Summary

Adds a personal history feature to the WeChat Mini Program's 诗人大比拼 (Poets' Battle,
`miniprogram/`): every battle a user runs is automatically saved, and she can browse, re-share,
and delete her past battles from a new page. Prompted directly by a real user asking "我用小程序
写的诗，你在后台能看到吗？" — she wanted to revisit specific poems later, not just keep the
one-shot share screenshot from `docs/superpowers/specs/2026-07-09-battle-share-design.md`'s
poster flow (which was scoped to the Firebase web flavor and is a fire-and-forget image anyway).

This is additive on top of the existing HITL logging path
(`miniprogram/src/services/battleService.ts` → `battle-log` cloud function → `battle_poems`
collection, audited in this project's memory as write-only with no read path today). No changes
to `battle-generate`, `battle-complete`, or `battle-retrieve`.

## Scope for v1

- Automatic, no opt-in: every poet's generation that reaches `battle-log` today continues to be
  saved exactly as now, plus a new `battleId` field grouping the 4 poets of one battle together.
- Capped at the user's **last 30 battles** (not 30 individual poems), oldest battle trimmed on
  write when exceeded.
- History grouped by battle (prompt + all poets' poems together), not a flat poem list.
- Partial battles (fewer than 4 poets logged, e.g. one hard-failed generation) are shown in the
  list as-is (e.g. "3/4位诗人") rather than hidden — no silent data loss from the user's
  perspective.
- Identity stays device-local: the existing `clientId` (random ID in `Taro.setStorageSync`,
  shared by all 4 poets' calls per battle) is the scoping key for history too. History is lost
  on reinstall/device switch — explicitly accepted, matches the trust/identity model already in
  place for `battle_rate_limits`.
- Entry point: a small "我的诗" button/icon on the existing single main page — no WeChat tabBar.
- Detail view supports: reading all poems again, re-triggering the existing share/poster flow,
  and deleting the battle (hard delete, confirm dialog, no undo).

## Out of scope / deferred

- Real WeChat identity (`wx.login()` + server-side `code2Session`) for history that survives
  reinstall — explicitly rejected as bigger scope than this need calls for right now.
- A dedicated index/summary collection for fast listing — at ≤30 battles (≤120 docs) per user,
  querying `battle_poems` directly and grouping in the cloud function is cheap enough; a second
  collection would just be sync overhead with no real payoff at this scale.
- Pagination/infinite scroll — the 30-battle cap keeps a single list fetch small.
- Soft-delete/undo — delete is destructive and immediate, consistent with keeping this feature
  minimal.
- Any change to `battle-generate`/`battle-complete`/`battle-retrieve` — untouched.

## Architecture

### Data model: `battle_poems` (existing collection, one new field)

- `battleId: string` — client-generated once per battle submission (same shape as the existing
  `clientId`: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`), passed to
  all 4 poets' `battle-log` calls for that battle so their docs can be grouped later.
- Every other field (`openId`, `provider`, `model`, `inputText`, `form`, `finalPoem`,
  `fullMarkdown`, `iterations`, `totalRounds`, `isFullyValid`, `poet`, `createdAt`) is unchanged
  and already sufficient for both the list preview and the detail/re-share view.
- Docs logged before this ships have no `battleId` and are simply invisible to history — no
  backfill.

### `miniprogram/src/services/battleService.ts` (modified)

- Generate one `battleId` per battle submission (where the 4 parallel poet generations are
  kicked off), thread it into every `logPoetGeneration(...)` call for that battle (the 3 call
  sites currently at lines 299, 383, 410).
- `logPoetGeneration` gains a `battleId` parameter, added to the `battle-log` request payload
  alongside the existing `clientId: clientId()` (line 181).
- New exported functions:
  - `fetchHistoryList(): Promise<BattleHistorySummary[]>`
  - `fetchHistoryDetail(battleId: string): Promise<BattleHistoryDetail>`
  - `deleteHistoryBattle(battleId: string): Promise<void>`

  All three call the new `battle-history` cloud function with `clientId: clientId()` plus an
  `action` discriminator, mirroring how `runPoetGeneration` already calls `battle-generate`/
  `battle-complete`.

### `cloudbase/functions/battle-history/` (new, action-routed)

Single new function, following this codebase's existing pattern of small dumb cloud functions
(`battle-generate`/`battle-complete` are already byte-identical dumb relays; this one is a
third small function rather than growing an existing one).

- **`action: 'list'`**: query `battle_poems` where `openId == clientId`, order by `createdAt`
  desc. Group the returned docs by `battleId` in code (no server-side group-by available).
  Return per battle: `battleId`, `inputText` (truncated preview), `createdAt`, poet count and
  each poet's name + `isFullyValid`. Excludes `fullMarkdown`/`iterations` — keeps the list
  payload light.
- **`action: 'detail'`**: given `{ clientId, battleId }`, query `battle_poems` where
  `openId == clientId AND battleId == battleId`, return the full docs (poem text,
  `fullMarkdown`, `isFullyValid`, `poet`) for all poets found (1-4).
- **`action: 'delete'`**: given `{ clientId, battleId }`, delete all docs matching
  `openId == clientId AND battleId == battleId`. The `openId` match (not just `battleId`) is
  what prevents deleting another client's battle by guessing an ID — same trust boundary as
  today's rate limiting, not a new weakness.

### `cloudbase/functions/battle-log/index.js` (modified)

- Accept and store `battleId` from `event` (same slice/type-guard pattern as the existing
  fields), alongside `openId`.
- After the `db.collection('battle_poems').add(...)` succeeds, run cap enforcement: query this
  `openId`'s docs ordered by `createdAt` desc, dedupe to distinct `battleId`s in code, and if the
  distinct count exceeds 30, delete all docs whose `battleId` is older than the 30th. This is
  best-effort — on failure, log server-side and continue (matches `checkBudget`'s existing
  fail-open pattern); worst case a user briefly has 31-32 battles instead of exactly 30, which is
  harmless.

### Client UI (new)

- `miniprogram/src/app.config.ts`: add `'pages/history/index'` (and a detail page/route, see
  below) to the `pages` array — Taro requires every page to be registered here.
- New "我的诗" entry point on `miniprogram/src/pages/index` (button/icon), navigating to the new
  history page.
- **History list page** (`pages/history/index`): cards showing prompt preview, date, and poet
  status ("4/4位诗人" / "3/4位诗人"), newest first, all ≤30 fetched in one call (no pagination
  UI needed). Empty state: "还没有历史记录". Tapping a card navigates to the detail page with
  `battleId` as a route param.
- **Detail page**: fetches via `fetchHistoryDetail(battleId)`, reuses the existing battle-result
  rendering components (`BattleCard`/`PoemRenderer`/`ResultsPanel` per poet — same components
  the live battle screen already uses) so it looks identical to what she saw originally. Each
  poet's card gets the existing share button, now driven by history data instead of live
  generation state, plus a delete action (confirm dialog → `deleteHistoryBattle` → navigate back
  to the list).

## Data flow

```
Battle submission (client)
  → generate battleId
  → 4 parallel poet generations (unchanged: battle-generate/battle-complete)
  → each poet's logPoetGeneration() now also sends battleId
       ↓
battle_poems.add({ ...existing fields, battleId })
       ↓ (best-effort, same write)
cap check: dedupe openId's battleIds, trim oldest beyond 30
       ↓
"我的诗" tap → battle-history{action:'list'} → grouped summaries → history list page
list card tap → battle-history{action:'detail', battleId} → detail page (view/re-share/delete)
delete → battle-history{action:'delete', battleId} → back to list
```

## Error handling

- `battle-history` list/detail/delete failures surface as a toast + retry in the UI — consistent
  with how the rest of the mini program treats cloud function failures as recoverable, not fatal.
- Cap-trim logic in `battle-log` is fire-and-forget/best-effort; its failure never blocks the
  underlying log write, matching `checkBudget`'s existing fail-open pattern.
- Detail view renders 1-4 poet cards, not a hardcoded 4 — a poet missing from a partial battle
  simply isn't rendered, no placeholder/error state needed for the gap.
- Delete requires an explicit confirm step client-side before calling `deleteHistoryBattle`; the
  cloud function performs a hard delete with no undo path.

## Testing

- No existing automated coverage touches `cloudbase/functions/` or `miniprogram/` (this repo's
  `npm run test` is the rhythm-engine harness only); this feature follows that same pattern and
  is verified manually, consistent with prior mini-program work in this repo.
- Manual verification plan (DevTools first, then a real device per this project's established
  practice for mini-program work):
  1. Run a battle end-to-end; confirm all 4 `battle_poems` docs share one `battleId`.
  2. Open "我的诗"; confirm the battle appears with correct poet count and preview text.
  3. Open the detail page; confirm poems match what was generated, and re-share works.
  4. Force a partial battle (e.g. simulate one poet failing) and confirm it lists as "N/4位诗人"
     rather than being hidden or crashing the detail view.
  5. Delete a battle; confirm it disappears from the list and its docs are gone server-side.
  6. Exercise the 30-battle cap (temporarily lower the cap constant for the test, or generate
     30+ battles) and confirm the oldest battle is trimmed, not the newest.
- Rhythm engine (`npm run test`) is untouched by this work; existing coverage stays valid.
