# Per-User Battle History ("我的诗") Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a 诗人大比拼 (mini program) user automatically save and later browse, re-share, and
delete her own past battles (prompt + up to 4 poets' poems), capped at her last 30 battles.

**Architecture:** Thread a client-generated `battleId` through the existing per-poet `battle-log`
HITL write so the 4 poets of one battle can be grouped later. Add one new action-routed cloud
function `battle-history` (list/detail/delete) scoped by the existing device-local `clientId`.
Add two new mini program pages (list + detail) reachable from a new entry point on the main page.

**Tech Stack:** Taro 4.2 + React 18 (miniprogram/), CloudBase Node.js cloud functions
(`cloudbase/functions/`, `@cloudbase/node-sdk`), TypeScript 5 (`strictNullChecks`,
`noUnusedLocals`, `noUnusedParameters`).

## Global Constraints

- UI strings, comments, and error messages are in Chinese, matching the rest of this repo.
- `battle-generate`/`battle-complete`/`battle-retrieve` are explicitly out of scope — do not
  touch them.
- Identity stays device-local: every new server call is scoped by the existing `clientId`
  (self-reported, `Taro.setStorageSync`-persisted, no real WeChat auth) — same trust model as
  today's `battle_rate_limits`. Do not add any new identity mechanism.
- Cloud functions declared in `cloudbaserc.json` that use `@cloudbase/node-sdk` **must** declare
  it in their own `package.json` `dependencies` (not just have it available locally) — a missing
  declaration passes local checks but throws `Cannot find module` on cold start once deployed
  (documented gotcha in `CLAUDE.md`, already true of `battle-generate`/`battle-log`).
- Fail-open, best-effort pattern for non-critical writes (matches `checkBudget` in
  `battle-generate`): if cap-trimming fails, log and continue — never block the primary write it
  rides along with.
- No automated test infrastructure exists for `cloudbase/functions/` or `miniprogram/` (the
  repo's `npm run test` is the rhythm-engine harness only, unrelated to this feature). Per-task
  verification here uses `tsc --noEmit` for type safety and manual DevTools/CLI checks —
  consistent with how prior mini-program work in this repo (per `CLAUDE.md`'s own account) was
  verified.
- Deploying cloud functions (`tcb fn deploy`) affects the **live** backend immediately — this is
  a real, hard-to-reverse-quickly action. Task 8's deploy step must be run with the user present
  to confirm, not fired autonomously.

---

### Task 1: `battle-log` — add `battleId` field + 30-battle cap trim

**Files:**
- Modify: `cloudbase/functions/battle-log/index.js`

**Interfaces:**
- Consumes: nothing new (existing `db.collection('battle_poems')`).
- Produces: `battle_poems` docs now carry a `battleId: string` field. A `trimOldBattles(openId)`
  helper (internal, not exported) keeps each `openId`'s distinct-`battleId` count at ≤30 by
  deleting the oldest battle's docs. Task 2's `battle-history` function relies on `battleId`
  being present on docs written from this point forward.

- [ ] **Step 1: Add `battleId` to the write payload**

Edit `cloudbase/functions/battle-log/index.js`. Change the destructuring and the `add()` call:

```js
// old
const {
    inputText,
    provider,
    model,
    form,
    finalPoem,
    fullMarkdown,
    iterations,
    totalRounds,
    isFullyValid,
    poet,
  } = event;
```

```js
// new
const {
    inputText,
    provider,
    model,
    form,
    finalPoem,
    fullMarkdown,
    iterations,
    totalRounds,
    isFullyValid,
    poet,
    battleId,
  } = event;
```

And in the `db.collection('battle_poems').add({...})` call, add one field (right after `poet`):

```js
      poet: typeof poet === 'string' ? poet.slice(0, 64) : '',
      battleId: typeof battleId === 'string' ? battleId.slice(0, 128) : '',
      createdAt: new Date(),
```

- [ ] **Step 2: Add the cap-trim helper and call it after a successful write**

Add this function above `exports.main` in the same file:

```js
const MAX_BATTLES = 30;

/**
 * 按 openId 保留最近 30 场对局（每场最多 4 条诗人记录）。best-effort：失败只记日志，
 * 不影响本次日志写入本身是否成功（与 battle-generate 的 checkBudget 一样是 fail-open）。
 * 排序交给数据库端的 orderBy——若因缺少复合索引而抛错，外层 try/catch 已经把它当作
 * no-op 兜底，与本函数其余部分的失败处理方式一致，所以索引需求只是"优雅降级"而非
 * 正确性风险；反之若在 limit 之前不排序，超过 200 条记录的账号可能拿到的根本不是
 * 最近 200 条，导致 30 场保留上限对老账号静默失效。
 */
async function trimOldBattles(openId) {
  try {
    const { data } = await db.collection('battle_poems')
      .where({ openId })
      .orderBy('createdAt', 'desc')
      .limit(200)
      .get();

    const seen = new Set();
    const battleIdsInOrder = [];
    for (const doc of data) {
      if (doc.battleId && !seen.has(doc.battleId)) {
        seen.add(doc.battleId);
        battleIdsInOrder.push(doc.battleId);
      }
    }

    if (battleIdsInOrder.length <= MAX_BATTLES) return;

    const staleBattleIds = battleIdsInOrder.slice(MAX_BATTLES);
    for (const battleId of staleBattleIds) {
      await db.collection('battle_poems').where({ openId, battleId }).remove();
    }
  } catch (err) {
    console.error('battle_poems 历史记录清理失败:', err);
  }
}
```

Then change the body of `exports.main` from:

```js
  try {
    await db.collection('battle_poems').add({
      // ...fields...
    });
    return { ok: true };
  } catch (err) {
    console.error('HITL logging failed for battle:', err);
    return { error: `日志记录失败: ${err.message || String(err)}` };
  }
};
```

to:

```js
  try {
    await db.collection('battle_poems').add({
      // ...fields... (unchanged from Step 1)
    });
    await trimOldBattles(openId);
    return { ok: true };
  } catch (err) {
    console.error('HITL logging failed for battle:', err);
    return { error: `日志记录失败: ${err.message || String(err)}` };
  }
};
```

- [ ] **Step 3: Syntax-check**

Run: `node -c cloudbase/functions/battle-log/index.js`
Expected: no output, exit code 0 (there's no CloudBase emulator locally, so this is a syntax
sanity check only — functional verification happens in Task 8 after deploy).

- [ ] **Step 4: Commit**

```bash
git add cloudbase/functions/battle-log/index.js
git commit -m "feat(miniprogram): thread battleId through battle-log + cap at 30 battles"
```

---

### Task 2: New `battle-history` cloud function (list/detail/delete)

**Files:**
- Create: `cloudbase/functions/battle-history/index.js`
- Create: `cloudbase/functions/battle-history/package.json`
- Modify: `cloudbaserc.json`

**Interfaces:**
- Consumes: `battle_poems` docs with `battleId` (written by Task 1).
- Produces: cloud function `battle-history`, called with
  `{ action: 'list' | 'detail' | 'delete', clientId: string, battleId?: string }`, returning:
  - `list` → `{ battles: [{ battleId, inputText, createdAt, poets: [{ poet, isFullyValid }] }] } | { error }`
  - `detail` → `{ battle: { battleId, inputText, form, poets: [{ poet, model, finalPoem, fullMarkdown, isFullyValid }] } } | { error }`
  - `delete` → `{ ok: true } | { error }`

  Task 4 (client `battleService.ts`) calls this function by these exact shapes.

- [ ] **Step 1: Create the function directory and package.json**

Create `cloudbase/functions/battle-history/package.json`:

```json
{
  "name": "battle-history",
  "version": "1.0.0",
  "main": "index.js",
  "dependencies": {
    "@cloudbase/node-sdk": "^2.0.0"
  }
}
```

- [ ] **Step 2: Write the function**

Create `cloudbase/functions/battle-history/index.js`:

```js
/**
 * battle-history — list/detail/delete for a user's own 诗人大比拼 battle_poems records.
 *
 * Scoped entirely by clientId (self-reported, same trust model as battle_rate_limits — see
 * battleService.ts's clientId() comment). No real per-user auth exists in this app.
 */

const tcb = require('@cloudbase/node-sdk');
const app = tcb.init({ env: tcb.SYMBOL_CURRENT_ENV });
const db = app.database();

async function fetchOpenIdDocs(openId) {
  // 排序交给数据库端的 orderBy，理由同 battle-log 的 trimOldBattles：limit 之前若不排序，
  // 超过 200 条记录的账号可能拿到的根本不是最近 200 条；orderBy 若因缺索引而抛错，
  // 调用方的 try/catch 已经把它当 no-op 兜底，是安全的降级路径。
  const { data } = await db.collection('battle_poems')
    .where({ openId })
    .orderBy('createdAt', 'desc')
    .limit(200)
    .get();
  return data;
}

async function listBattles(openId) {
  try {
    const docs = await fetchOpenIdDocs(openId);
    const battles = new Map();

    for (const doc of docs) {
      if (!doc.battleId) continue; // 本功能上线前写入的记录没有 battleId，不纳入历史
      if (!battles.has(doc.battleId)) {
        battles.set(doc.battleId, {
          battleId: doc.battleId,
          inputText: doc.inputText || '',
          createdAt: new Date(doc.createdAt).getTime(),
          poets: [],
        });
      }
      battles.get(doc.battleId).poets.push({
        poet: doc.poet || '',
        isFullyValid: doc.isFullyValid === true,
      });
    }

    return { battles: Array.from(battles.values()) };
  } catch (err) {
    console.error('battle-history list failed:', err);
    return { error: `获取历史失败: ${err.message || String(err)}` };
  }
}

async function battleDetail(openId, battleId) {
  if (typeof battleId !== 'string' || !battleId) {
    return { error: '缺少 battleId' };
  }
  try {
    const { data } = await db.collection('battle_poems').where({ openId, battleId }).get();
    if (data.length === 0) {
      return { error: '未找到该记录' };
    }
    return {
      battle: {
        battleId,
        inputText: data[0].inputText || '',
        form: data[0].form || '',
        poets: data.map((doc) => ({
          poet: doc.poet || '',
          model: doc.model || '',
          finalPoem: doc.finalPoem || '',
          fullMarkdown: doc.fullMarkdown || '',
          isFullyValid: doc.isFullyValid === true,
        })),
      },
    };
  } catch (err) {
    console.error('battle-history detail failed:', err);
    return { error: `获取详情失败: ${err.message || String(err)}` };
  }
}

async function deleteBattle(openId, battleId) {
  if (typeof battleId !== 'string' || !battleId) {
    return { error: '缺少 battleId' };
  }
  try {
    // openId 一并作为删除条件，防止靠猜 battleId 删除别人的记录。
    await db.collection('battle_poems').where({ openId, battleId }).remove();
    return { ok: true };
  } catch (err) {
    console.error('battle-history delete failed:', err);
    return { error: `删除失败: ${err.message || String(err)}` };
  }
}

exports.main = async (event, context) => {
  const clientId = typeof event.clientId === 'string' ? event.clientId.slice(0, 128) : '';
  const openId = clientId || (context && context.OPENID) || 'anonymous';
  const { action, battleId } = event;

  if (action === 'list') return listBattles(openId);
  if (action === 'detail') return battleDetail(openId, battleId);
  if (action === 'delete') return deleteBattle(openId, battleId);
  return { error: `未知操作: ${action}` };
};
```

- [ ] **Step 3: Register the function in `cloudbaserc.json`**

Add this entry to the `functions` array (after the `battle-log` entry):

```json
    {
      "name": "battle-history",
      "runtime": "Nodejs18.15",
      "memorySize": 128,
      "timeout": 10,
      "handler": "index.main",
      "installDependency": true
    }
```

- [ ] **Step 4: Syntax-check**

Run: `node -c cloudbase/functions/battle-history/index.js`
Expected: no output, exit code 0.

- [ ] **Step 5: Commit**

```bash
git add cloudbase/functions/battle-history cloudbaserc.json
git commit -m "feat(miniprogram): add battle-history cloud function (list/detail/delete)"
```

---

### Task 3: Thread `battleId` through the client generation flow

**Files:**
- Modify: `miniprogram/src/services/battleService.ts`
- Modify: `miniprogram/src/pages/index/index.tsx`

**Interfaces:**
- Produces: `export function generateBattleId(): string` — new battleId per battle submission.
  `runPoetGeneration`'s signature gains a `battleId: string` parameter (5th positional, before
  `onProgress`). Task 5/6 do not depend on this task, but Task 8's end-to-end verification does.

- [ ] **Step 1: Add `generateBattleId`**

In `miniprogram/src/services/battleService.ts`, right after the existing `clientId()` function
(around line 103), add:

```ts
/** 每次开始一场比拼时生成一个新 ID，用于把同一场对局里 4 位诗人的 battle_poems 记录关联起来。 */
export function generateBattleId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}
```

- [ ] **Step 2: Thread `battleId` through `logPoetGeneration`**

Change the signature (old):

```ts
async function logPoetGeneration(
  inputText: string,
  poetName: string,
  model: ModelId,
  form: PoemForm,
  finalPoem: string,
  fullMarkdown: string,
  iterations: any[],
  totalRounds: number,
  isFullyValid: boolean
): Promise<void> {
```

to (new):

```ts
async function logPoetGeneration(
  inputText: string,
  poetName: string,
  model: ModelId,
  form: PoemForm,
  finalPoem: string,
  fullMarkdown: string,
  iterations: any[],
  totalRounds: number,
  isFullyValid: boolean,
  battleId: string
): Promise<void> {
```

And inside its body, add `battleId` to the `data` object passed to `battle-log` (right after
`clientId: clientId(),`):

```ts
        poet: poetName,
        clientId: clientId(),
        battleId,
```

- [ ] **Step 3: Thread `battleId` through `runPoetGeneration` and its 3 call sites**

Change the signature (old):

```ts
export async function runPoetGeneration(
  inputText: string,
  poetId: PoetConfig['id'],
  model: ModelId,
  form: PoemForm,
  onProgress: (state: PoetState) => void
): Promise<PoetResult> {
```

to (new):

```ts
export async function runPoetGeneration(
  inputText: string,
  poetId: PoetConfig['id'],
  model: ModelId,
  form: PoemForm,
  battleId: string,
  onProgress: (state: PoetState) => void
): Promise<PoetResult> {
```

Update the 3 `logPoetGeneration(...)` call sites to pass `battleId` as the final argument:

Call site 1 (old): `void logPoetGeneration(inputText, poet.name, model, form, currentPoem, latestMarkdown, iterations, 1, true);`
Call site 1 (new): `void logPoetGeneration(inputText, poet.name, model, form, currentPoem, latestMarkdown, iterations, 1, true, battleId);`

Call site 2 (old): `void logPoetGeneration(inputText, poet.name, model, form, currentPoem, latestMarkdown, iterations, round, true);`
Call site 2 (new): `void logPoetGeneration(inputText, poet.name, model, form, currentPoem, latestMarkdown, iterations, round, true, battleId);`

Call site 3 (old):
```ts
  void logPoetGeneration(
    inputText,
    poet.name,
    model,
    form,
    bestIteration.poem,
    latestMarkdown,
    iterations,
    iterations.length,
    false
  );
```
Call site 3 (new):
```ts
  void logPoetGeneration(
    inputText,
    poet.name,
    model,
    form,
    bestIteration.poem,
    latestMarkdown,
    iterations,
    iterations.length,
    false,
    battleId
  );
```

- [ ] **Step 4: Update the only caller, `pages/index/index.tsx`**

Change the import (old):

```ts
import { runPoetGeneration } from '../../services/battleService'
```

to (new):

```ts
import { generateBattleId, runPoetGeneration } from '../../services/battleService'
```

In `handleStartBattle`, right after `const modelAssignments = assignModels()`, add:

```ts
    const battleId = generateBattleId()
```

Then in the `runPoetGeneration(...)` call inside `poetsList.map(...)`, insert `battleId` as the
5th argument (old):

```ts
          await runPoetGeneration(
            inputText,
            poetId,
            modelAssignments[poetId],
            selectedForm,
            (progress: PoetState) => {
```

(new):

```ts
          await runPoetGeneration(
            inputText,
            poetId,
            modelAssignments[poetId],
            selectedForm,
            battleId,
            (progress: PoetState) => {
```

- [ ] **Step 5: Type-check**

Run: `cd miniprogram && npx tsc --noEmit`
Expected: exits 0, no errors (this catches any missed call-site update — a stale caller
passing the old 5-arg shape will fail to type-check here).

- [ ] **Step 6: Commit**

```bash
git add miniprogram/src/services/battleService.ts miniprogram/src/pages/index/index.tsx
git commit -m "feat(miniprogram): generate and thread battleId through battle generation"
```

---

### Task 4: `battleService.ts` — history read/delete client functions

**Files:**
- Modify: `miniprogram/src/services/battleService.ts`

**Interfaces:**
- Produces:
  - `export interface BattleHistorySummary { battleId: string; inputText: string; createdAt: number; poets: { poet: string; isFullyValid: boolean }[] }`
  - `export interface BattleHistoryPoem { poet: string; model: ModelId; finalPoem: string; fullMarkdown: string; isFullyValid: boolean }`
  - `export interface BattleHistoryDetail { battleId: string; inputText: string; form: PoemForm; poets: BattleHistoryPoem[] }`
  - `export async function fetchHistoryList(): Promise<BattleHistorySummary[]>`
  - `export async function fetchHistoryDetail(battleId: string): Promise<BattleHistoryDetail>`
  - `export async function deleteHistoryBattle(battleId: string): Promise<void>`

  Tasks 5 and 6 (list and detail pages) import these directly.

- [ ] **Step 1: Add the types and functions**

In `miniprogram/src/services/battleService.ts`, add near the top-level interfaces (after
`PoetResult`):

```ts
export interface BattleHistorySummary {
  battleId: string;
  inputText: string;
  createdAt: number;
  poets: { poet: string; isFullyValid: boolean }[];
}

export interface BattleHistoryPoem {
  poet: string;
  model: ModelId;
  finalPoem: string;
  fullMarkdown: string;
  isFullyValid: boolean;
}

export interface BattleHistoryDetail {
  battleId: string;
  inputText: string;
  form: PoemForm;
  poets: BattleHistoryPoem[];
}
```

Then, after `logPoetGeneration` (and before `runPoetGeneration`), add:

```ts
export async function fetchHistoryList(): Promise<BattleHistorySummary[]> {
  const app = await getApp();
  const res = await app.callFunction({
    name: 'battle-history',
    data: { action: 'list', clientId: clientId() }
  });
  const data = resultOf(res, 'battle-history') as { battles?: BattleHistorySummary[]; error?: string };
  if (data.error) {
    throw new Error(data.error);
  }
  return Array.isArray(data.battles) ? data.battles : [];
}

export async function fetchHistoryDetail(battleId: string): Promise<BattleHistoryDetail> {
  const app = await getApp();
  const res = await app.callFunction({
    name: 'battle-history',
    data: { action: 'detail', clientId: clientId(), battleId }
  });
  const data = resultOf(res, 'battle-history') as { battle?: BattleHistoryDetail; error?: string };
  if (data.error || !data.battle) {
    throw new Error(data.error || '未找到该记录');
  }
  return data.battle;
}

export async function deleteHistoryBattle(battleId: string): Promise<void> {
  const app = await getApp();
  const res = await app.callFunction({
    name: 'battle-history',
    data: { action: 'delete', clientId: clientId(), battleId }
  });
  const data = resultOf(res, 'battle-history') as { ok?: boolean; error?: string };
  if (data.error) {
    throw new Error(data.error);
  }
}
```

- [ ] **Step 2: Type-check**

Run: `cd miniprogram && npx tsc --noEmit`
Expected: exits 0, no errors.

- [ ] **Step 3: Commit**

```bash
git add miniprogram/src/services/battleService.ts
git commit -m "feat(miniprogram): add history list/detail/delete client functions"
```

---

### Task 5: History list page ("我的诗")

**Files:**
- Create: `miniprogram/src/components/HistoryCard/index.tsx`
- Create: `miniprogram/src/components/HistoryCard/index.css`
- Create: `miniprogram/src/pages/history/index.tsx`
- Create: `miniprogram/src/pages/history/index.css`
- Create: `miniprogram/src/pages/history/index.config.ts`
- Modify: `miniprogram/src/app.config.ts`

**Interfaces:**
- Consumes: `fetchHistoryList()` and `BattleHistorySummary` from Task 4.
- Produces: page route `pages/history/index`, navigated to with no params. Navigates onward to
  `pages/historyDetail/index?battleId=<id>` (Task 6) on card tap.

- [ ] **Step 1: `HistoryCard` component**

Create `miniprogram/src/components/HistoryCard/index.tsx`:

```tsx
import { View, Text } from '@tarojs/components'
import type { BattleHistorySummary } from '../../services/battleService'
import './index.css'

interface HistoryCardProps {
  battle: BattleHistorySummary
  onTap: (battleId: string) => void
}

function formatDate(ts: number): string {
  const d = new Date(ts)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export default function HistoryCard({ battle, onTap }: HistoryCardProps) {
  return (
    <View className='history-card' onTap={() => onTap(battle.battleId)}>
      <Text className='history-card-prompt'>{battle.inputText || '（无描述）'}</Text>
      <View className='history-card-meta'>
        <Text className='history-card-date'>{formatDate(battle.createdAt)}</Text>
        <Text className='history-card-count'>{battle.poets.length}/4位诗人</Text>
      </View>
    </View>
  )
}
```

Create `miniprogram/src/components/HistoryCard/index.css`:

```css
.history-card {
  background-color: #161a22;
  border: 1px solid rgba(212, 177, 112, 0.15);
  border-radius: 12rpx;
  padding: 24rpx;
  margin-bottom: 20rpx;
}

.history-card-prompt {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
  font-size: 28rpx;
  color: #f1f5f9;
  line-height: 40rpx;
  margin-bottom: 16rpx;
}

.history-card-meta {
  display: flex;
  flex-direction: row;
  justify-content: space-between;
  align-items: center;
}

.history-card-date {
  font-size: 22rpx;
  color: #64748b;
}

.history-card-count {
  font-size: 22rpx;
  color: #d4b170;
}
```

- [ ] **Step 2: List page**

Create `miniprogram/src/pages/history/index.tsx`:

```tsx
import { useState } from 'react'
import { View, Text, ScrollView } from '@tarojs/components'
import Taro, { useLoad } from '@tarojs/taro'
import { fetchHistoryList } from '../../services/battleService'
import type { BattleHistorySummary } from '../../services/battleService'
import HistoryCard from '../../components/HistoryCard'
import './index.css'

export default function History() {
  const [battles, setBattles] = useState<BattleHistorySummary[]>([])
  const [loading, setLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState('')

  const load = async () => {
    setLoading(true)
    setErrorMsg('')
    try {
      const list = await fetchHistoryList()
      setBattles(list)
    } catch (err: any) {
      setErrorMsg(err.message || '加载失败')
    } finally {
      setLoading(false)
    }
  }

  useLoad(() => {
    load()
  })

  const handleCardTap = (battleId: string) => {
    Taro.navigateTo({ url: `/pages/historyDetail/index?battleId=${encodeURIComponent(battleId)}` })
  }

  return (
    <ScrollView className='history-container' scrollY>
      {loading && <Text className='history-status-text'>加载中…</Text>}
      {!loading && errorMsg && (
        <View className='history-status'>
          <Text className='history-status-text'>{errorMsg}</Text>
          <View className='history-retry-btn' onTap={load}>
            <Text className='history-retry-text'>重试</Text>
          </View>
        </View>
      )}
      {!loading && !errorMsg && battles.length === 0 && (
        <Text className='history-status-text'>还没有历史记录</Text>
      )}
      {!loading && !errorMsg && battles.map((battle) => (
        <HistoryCard key={battle.battleId} battle={battle} onTap={handleCardTap} />
      ))}
    </ScrollView>
  )
}
```

Create `miniprogram/src/pages/history/index.css`:

```css
.history-container {
  min-height: 100vh;
  background-color: #0b0d10;
  padding: 32rpx;
  box-sizing: border-box;
}

.history-status {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding-top: 80rpx;
}

.history-status-text {
  display: block;
  text-align: center;
  color: #64748b;
  font-size: 26rpx;
  padding-top: 120rpx;
}

.history-retry-btn {
  margin-top: 24rpx;
  border: 1px solid #d4b170;
  border-radius: 8rpx;
  padding: 12rpx 32rpx;
}

.history-retry-text {
  color: #d4b170;
  font-size: 26rpx;
}
```

Create `miniprogram/src/pages/history/index.config.ts`:

```ts
export default definePageConfig({
  navigationBarTitleText: '我的诗'
})
```

- [ ] **Step 3: Register the page**

In `miniprogram/src/app.config.ts`, change (old):

```ts
export default defineAppConfig({
  pages: [
    'pages/index/index'
  ],
```

to (new):

```ts
export default defineAppConfig({
  pages: [
    'pages/index/index',
    'pages/history/index',
    'pages/historyDetail/index'
  ],
```

(Both new routes are registered here now; `pages/historyDetail/index` is created in Task 6 —
registering it here too avoids a second edit to this shared file.)

- [ ] **Step 4: Type-check**

Run: `cd miniprogram && npx tsc --noEmit`
Expected: exits 0, no errors. (`pages/historyDetail/index` doesn't exist on disk yet, but
`app.config.ts` is a plain string array with no filesystem resolution at type-check time, so
this doesn't fail — Taro resolves page paths at build time, verified in Task 6/8.)

- [ ] **Step 5: Commit**

```bash
git add miniprogram/src/components/HistoryCard miniprogram/src/pages/history miniprogram/src/app.config.ts
git commit -m "feat(miniprogram): add battle history list page"
```

---

### Task 6: History detail page (view + re-share + delete)

**Files:**
- Create: `miniprogram/src/components/HistoryPoemCard/index.tsx`
- Create: `miniprogram/src/components/HistoryPoemCard/index.css`
- Create: `miniprogram/src/pages/historyDetail/index.tsx`
- Create: `miniprogram/src/pages/historyDetail/index.css`
- Create: `miniprogram/src/pages/historyDetail/index.config.ts`

**Interfaces:**
- Consumes: `fetchHistoryDetail`, `deleteHistoryBattle`, `BattleHistoryDetail`,
  `BattleHistoryPoem` (Task 4); `POETS` from `miniprogram/src/services/poets.ts`;
  `copyPoemToClipboard` from `miniprogram/src/services/shareService.ts`;
  `renderBattleShareCard` from `miniprogram/src/services/shareImage.ts`; existing
  `SharePreviewModal` component. Route param `battleId` from Task 5's navigation.
- Produces: page route `pages/historyDetail/index`, already registered in Task 5's
  `app.config.ts` edit.

- [ ] **Step 1: `HistoryPoemCard` component**

Create `miniprogram/src/components/HistoryPoemCard/index.tsx`:

```tsx
import { View, Text, Image } from '@tarojs/components'
import type { BattleHistoryPoem } from '../../services/battleService'
import './index.css'

interface HistoryPoemCardProps {
  poem: BattleHistoryPoem
  avatar?: string
  onShare: () => void
}

export default function HistoryPoemCard({ poem, avatar, onShare }: HistoryPoemCardProps) {
  return (
    <View className='history-poem-card'>
      <View className='history-poem-header'>
        {avatar && <Image src={avatar} className='history-poem-avatar' mode='aspectFill' />}
        <Text className='history-poem-poet-name'>{poem.poet}</Text>
        {!poem.isFullyValid && <Text className='history-poem-warning'>未完全合律</Text>}
      </View>
      <View className='history-poem-body'>
        {poem.finalPoem.split('\n').map((line, idx) => (
          <Text key={idx} className='history-poem-line'>{line}</Text>
        ))}
      </View>
      <View className='history-poem-footer' onTap={onShare}>
        <Text className='history-poem-share-text'>分享</Text>
      </View>
    </View>
  )
}
```

Create `miniprogram/src/components/HistoryPoemCard/index.css`:

```css
.history-poem-card {
  background: linear-gradient(135deg, #181d26 0%, #0f1218 100%);
  border: 1px solid rgba(212, 177, 112, 0.25);
  border-radius: 12rpx;
  padding: 24rpx;
  margin-bottom: 24rpx;
}

.history-poem-header {
  display: flex;
  flex-direction: row;
  align-items: center;
  border-bottom: 1px solid rgba(212, 177, 112, 0.2);
  padding-bottom: 16rpx;
  margin-bottom: 20rpx;
}

.history-poem-avatar {
  width: 56rpx;
  height: 56rpx;
  border-radius: 50%;
  border: 2rpx solid #d4b170;
  margin-right: 16rpx;
}

.history-poem-poet-name {
  font-size: 28rpx;
  color: #d4b170;
  font-weight: bold;
  flex-grow: 1;
}

.history-poem-warning {
  font-size: 20rpx;
  color: #94a3b8;
  border: 1px solid rgba(148, 163, 184, 0.4);
  border-radius: 6rpx;
  padding: 4rpx 10rpx;
}

.history-poem-body {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 16rpx 0;
}

.history-poem-line {
  font-size: 30rpx;
  line-height: 46rpx;
  color: #f1f5f9;
  text-align: center;
  font-family: "Noto Serif SC", serif;
}

.history-poem-footer {
  display: flex;
  justify-content: flex-end;
  padding-top: 12rpx;
}

.history-poem-share-text {
  font-size: 24rpx;
  color: #d4b170;
  background-color: rgba(212, 177, 112, 0.15);
  border: 1px solid rgba(212, 177, 112, 0.3);
  border-radius: 6rpx;
  padding: 6rpx 20rpx;
}
```

- [ ] **Step 2: Detail page**

Create `miniprogram/src/pages/historyDetail/index.tsx`:

```tsx
import { useEffect, useState } from 'react'
import { View, Text, Canvas, Button } from '@tarojs/components'
import Taro, { useRouter } from '@tarojs/taro'
import { fetchHistoryDetail, deleteHistoryBattle } from '../../services/battleService'
import type { BattleHistoryDetail } from '../../services/battleService'
import { POETS } from '../../services/poets'
import { copyPoemToClipboard } from '../../services/shareService'
import { renderBattleShareCard } from '../../services/shareImage'
import SharePreviewModal from '../../components/SharePreviewModal'
import HistoryPoemCard from '../../components/HistoryPoemCard'
import './index.css'

export default function HistoryDetail() {
  const router = useRouter()
  const battleId = router.params.battleId ? decodeURIComponent(router.params.battleId) : ''

  const [detail, setDetail] = useState<BattleHistoryDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState('')
  const [deleting, setDeleting] = useState(false)
  const [shareAllImage, setShareAllImage] = useState<string | null>(null)
  const [generatingShareAll, setGeneratingShareAll] = useState(false)

  const load = async () => {
    if (!battleId) {
      setErrorMsg('缺少记录标识')
      setLoading(false)
      return
    }
    setLoading(true)
    setErrorMsg('')
    try {
      const data = await fetchHistoryDetail(battleId)
      setDetail(data)
    } catch (err: any) {
      setErrorMsg(err.message || '加载失败')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const handleDelete = () => {
    Taro.showModal({
      title: '删除记录',
      content: '删除后无法恢复，确定要删除这次记录吗？',
      success: async (res) => {
        if (!res.confirm) return
        setDeleting(true)
        try {
          await deleteHistoryBattle(battleId)
          Taro.showToast({ title: '已删除', icon: 'success' })
          setTimeout(() => Taro.navigateBack(), 600)
        } catch (err: any) {
          Taro.showToast({ title: err.message || '删除失败', icon: 'none' })
        } finally {
          setDeleting(false)
        }
      },
    })
  }

  const handleShareAll = async () => {
    if (!detail) return
    const entries = detail.poets
      .map((p) => {
        const poetConfig = POETS.find((poet) => poet.name === p.poet)
        return poetConfig ? { poet: poetConfig, poem: p.finalPoem } : null
      })
      .filter((e): e is { poet: (typeof POETS)[number]; poem: string } => e !== null)
    if (entries.length === 0) return

    setGeneratingShareAll(true)
    try {
      const tempFilePath = await renderBattleShareCard({ entries, prompt: detail.inputText })
      setShareAllImage(tempFilePath)
    } catch {
      Taro.showToast({ title: '生成分享图失败，请重试', icon: 'none' })
    } finally {
      setGeneratingShareAll(false)
    }
  }

  if (loading) {
    return (
      <View className='history-detail-container'>
        <Text className='history-status-text'>加载中…</Text>
      </View>
    )
  }

  if (errorMsg || !detail) {
    return (
      <View className='history-detail-container'>
        <Text className='history-status-text'>{errorMsg || '未找到该记录'}</Text>
        <View className='history-retry-btn' onTap={load}>
          <Text className='history-retry-text'>重试</Text>
        </View>
      </View>
    )
  }

  return (
    <View className='history-detail-container'>
      <Text className='history-detail-prompt'>{detail.inputText}</Text>

      {detail.poets.map((poem) => {
        const poetConfig = POETS.find((p) => p.name === poem.poet)
        return (
          <HistoryPoemCard
            key={poem.poet}
            poem={poem}
            avatar={poetConfig?.avatar}
            onShare={() => copyPoemToClipboard(poem.poet, poem.finalPoem, detail.inputText)}
          />
        )
      })}

      <View className='history-detail-actions'>
        <Button className='history-share-all-btn' onTap={handleShareAll} disabled={generatingShareAll}>
          {generatingShareAll ? '生成中…' : '分享全部'}
        </Button>
        <Button className='history-delete-btn' onTap={handleDelete} disabled={deleting}>
          {deleting ? '删除中…' : '删除记录'}
        </Button>
      </View>

      <Canvas type='2d' id='share-canvas' className='share-canvas-offscreen' />

      {shareAllImage && (
        <SharePreviewModal
          imagePath={shareAllImage}
          onClose={() => setShareAllImage(null)}
        />
      )}
    </View>
  )
}
```

Create `miniprogram/src/pages/historyDetail/index.css`:

```css
.history-detail-container {
  min-height: 100vh;
  background-color: #0b0d10;
  padding: 32rpx;
  box-sizing: border-box;
}

.history-status-text {
  display: block;
  text-align: center;
  color: #64748b;
  font-size: 26rpx;
  padding-top: 120rpx;
}

.history-retry-btn {
  margin: 24rpx auto 0;
  width: fit-content;
  border: 1px solid #d4b170;
  border-radius: 8rpx;
  padding: 12rpx 32rpx;
}

.history-retry-text {
  color: #d4b170;
  font-size: 26rpx;
}

.history-detail-prompt {
  display: block;
  font-size: 28rpx;
  color: #94a3b8;
  line-height: 42rpx;
  background-color: #161a22;
  border: 1px solid rgba(212, 177, 112, 0.15);
  border-radius: 12rpx;
  padding: 20rpx;
  margin-bottom: 32rpx;
}

.history-detail-actions {
  display: flex;
  flex-direction: row;
  justify-content: center;
  gap: 20rpx;
  margin-top: 16rpx;
}

.history-share-all-btn {
  background: transparent;
  border: 1px solid #d4b170;
  color: #d4b170;
  font-family: "Noto Serif SC", serif;
  font-size: 26rpx;
  border-radius: 8rpx;
  height: 68rpx;
  line-height: 68rpx;
  padding: 0 32rpx;
  margin: 0;
}

.history-share-all-btn[disabled] {
  opacity: 0.6;
  border-color: #64748b;
  color: #64748b;
}

.history-delete-btn {
  background: transparent;
  border: 1px solid #a8322d;
  color: #a8322d;
  font-size: 26rpx;
  border-radius: 8rpx;
  height: 68rpx;
  line-height: 68rpx;
  padding: 0 32rpx;
  margin: 0;
}

.history-delete-btn[disabled] {
  opacity: 0.6;
  border-color: #64748b;
  color: #64748b;
}

.share-canvas-offscreen {
  position: fixed;
  top: -9999px;
  left: -9999px;
  width: 375px;
  height: 1px;
}
```

Create `miniprogram/src/pages/historyDetail/index.config.ts`:

```ts
export default definePageConfig({
  navigationBarTitleText: '对局详情'
})
```

- [ ] **Step 3: Type-check**

Run: `cd miniprogram && npx tsc --noEmit`
Expected: exits 0, no errors.

- [ ] **Step 4: Commit**

```bash
git add miniprogram/src/components/HistoryPoemCard miniprogram/src/pages/historyDetail
git commit -m "feat(miniprogram): add battle history detail page (view/re-share/delete)"
```

---

### Task 7: Entry point on the main page

**Files:**
- Modify: `miniprogram/src/pages/index/index.tsx`
- Modify: `miniprogram/src/pages/index/index.css`

**Interfaces:**
- Consumes: nothing new — pure navigation to the already-registered `pages/history/index`
  route (Task 5).

- [ ] **Step 1: Add the button**

In `miniprogram/src/pages/index/index.tsx`, change the `battle-intro` block (old):

```tsx
      <View className='battle-intro'>
        <Text className='battle-title'>诗人大比拼</Text>
```

to (new):

```tsx
      <View className='battle-intro'>
        <View className='history-entry' onTap={() => Taro.navigateTo({ url: '/pages/history/index' })}>
          <Text className='history-entry-text'>我的诗 ›</Text>
        </View>
        <Text className='battle-title'>诗人大比拼</Text>
```

(`Taro` is already imported as the default import in this file — no new import needed.)

- [ ] **Step 2: Style the button**

In `miniprogram/src/pages/index/index.css`, add (after `.battle-intro` block):

```css
.history-entry {
  align-self: flex-end;
  border: 1px solid rgba(212, 177, 112, 0.3);
  border-radius: 999rpx;
  padding: 8rpx 20rpx;
  margin-bottom: 16rpx;
}

.history-entry-text {
  font-size: 24rpx;
  color: #d4b170;
}
```

- [ ] **Step 3: Type-check**

Run: `cd miniprogram && npx tsc --noEmit`
Expected: exits 0, no errors.

- [ ] **Step 4: Commit**

```bash
git add miniprogram/src/pages/index/index.tsx miniprogram/src/pages/index/index.css
git commit -m "feat(miniprogram): add \"我的诗\" entry point on main page"
```

---

### Task 8: Deploy cloud functions + end-to-end verification + docs

**Files:**
- Deploy (no local file changes): `cloudbase/functions/battle-log`, `cloudbase/functions/battle-history`
- Modify: `CLAUDE.md`

**Interfaces:** N/A — integration/verification task.

- [ ] **Step 1: Deploy the two cloud functions (confirm with the user before running — this
  affects the live backend immediately)**

Run (per `miniprogram/SETUP.md`'s established deploy pattern):

```bash
tcb fn deploy battle-log -e poetry-d1gtn4dqt7cf6c57b --force
tcb fn deploy battle-history -e poetry-d1gtn4dqt7cf6c57b --force
```

Expected: both report successful deployment. If `battle-history` fails to deploy with a
dependency error, check `cloudbase/functions/battle-history/package.json` was included (Task 2,
Step 1) — this is the exact failure mode `CLAUDE.md` documents for this class of mistake.

- [ ] **Step 2: Build the mini program**

Run: `cd miniprogram && npm run build:weapp`
Expected: build completes without errors, `dist/pages/history/index.js` and
`dist/pages/historyDetail/index.js` exist.

- [ ] **Step 3: Manual E2E verification in WeChat DevTools (or a real device)**

Open the built `dist/` in WeChat DevTools per `miniprogram/SETUP.md`, then:

1. Run a battle end-to-end (submit a prompt, wait for all 4 poets). In the CloudBase console's
   database view, confirm all 4 new `battle_poems` docs share one `battleId`.
2. Tap "我的诗" on the main page; confirm the new battle appears in the list with the correct
   prompt preview and "4/4位诗人" (or fewer, if a poet failed).
3. Tap the battle card; confirm the detail page shows all logged poems matching what was just
   generated.
4. Tap "分享" on one poem; confirm the clipboard-copy toast appears (matches the existing
   per-card share behavior on the main battle screen).
5. Tap "分享全部"; confirm a combined poster image renders and the share preview modal opens.
6. Tap "删除记录", confirm the deletion, confirm it navigates back and the battle no longer
   appears in the list; confirm in the CloudBase console that its docs are gone.
7. If practical, temporarily lower `MAX_BATTLES` in `battle-log/index.js` to 2, redeploy, run 3
   battles, and confirm only the 2 most recent appear in history — then restore it to 30 and
   redeploy again.

- [ ] **Step 4: Document the new function in `CLAUDE.md`**

In the "The WeChat Mini Program flavor" section of `CLAUDE.md`, add a bullet after the existing
"RAG author filtering is post-hoc here" bullet:

```markdown
- **Battle history ("我的诗")** is scoped by the same client-generated `clientId` as everything
  else in this flavor — no real per-user auth. A client-generated `battleId` (fresh per battle
  submission, `battleService.ts`'s `generateBattleId()`) threads through all 4 poets' `battle-log`
  calls so `cloudbase/functions/battle-history` can group them back into one battle for the
  list/detail pages. `battle-log` also caps each `clientId` at its most recent 30 battles,
  trimming the oldest on every write (`trimOldBattles`, fail-open like `checkBudget`). Records
  logged before this feature shipped have no `battleId` and are simply invisible to history — no
  backfill was done.
```

- [ ] **Step 5: Commit the docs update**

```bash
git add CLAUDE.md
git commit -m "docs(miniprogram): document battle history feature"
```
