# 仓库重组 PR1 实施计划（文档整合 / 归档 / 根目录瘦身）

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把散落三处的文档收进结构化的 `docs/`，归档过期文件，把根目录可见 `.md` 从 7 个降到 2 个 —— 全程不碰任何构建配置。

**Architecture:** 纯文件移动（`git mv`，保留历史）+ 少量引用修正。**不改任何构建配置**，因此构建不可能损坏。设计依据见 `docs/superpowers/specs/2026-08-10-repo-reorg-design.md`。

**Tech Stack:** git、grep、npm scripts（`npm run check`）。无新增依赖。

## Global Constraints

- **只移动位置，不改文件名。** `docs/deployment/DEPLOY-CLOUDBASE.md`，不是 `cloudbase.md`。全仓库对这些文件的引用绝大多数是散文式裸文件名（「见 DEPLOY-CLOUDBASE.md」），改名会让云函数注释里的指针悄悄失效。
- **一律用 `git mv`**（已跟踪文件），保留 `git log --follow` 历史。未跟踪文件用 `mv` 后 `git add`。
- **不修改历史文档的内容。** `docs/superpowers/plans/*` 与 `specs/*`（2026-08-10 之前的）是历史记录，其中的路径反映当时的仓库状态，**不得重写**。它们对 `DEPLOY-CLOUDBASE.md` 等的 30+ 处引用全部保持原样。
- **不触碰**：`src/`、`functions/`、`packages/`、`miniprogram/src/`、`cloudbase/functions/`、`public/`，以及所有根目录构建配置（`package.json`、`tsconfig*.json`、`vite.config.ts`、`firebase.json`、`.firebaserc`、`cloudbaserc.json`、`.oxlintrc.json`）。
- 每个 Task 结束时 `npm run check` 必须通过。
- 每个 Task 单独 commit。

## 需要真正修改的引用（全集，共 7 处）

grep 已确认：**只有路径式引用和相对链接会失效**，裸文件名引用移动后依然读得通。

| 文件:行 | 现有内容 | 改为 |
|---|---|---|
| `README.md:15` | `` `miniprogram/SETUP.md` `` | `` `docs/deployment/SETUP.md` `` |
| `CLAUDE.md:160` | `` `miniprogram/SETUP.md` `` | `` `docs/deployment/SETUP.md` `` |
| `CLAUDE.md:161` | `` `miniprogram/PUBLISH.md` `` | `` `docs/release/PUBLISH.md` `` |
| `CLAUDE.md:224` | `` `miniprogram/SETUP.md` §2 `` | `` `docs/deployment/SETUP.md` §2 `` |
| `DATA-INVENTORY.md:279` | `` `miniprogram/SETUP.md` §2 `` | `` `docs/deployment/SETUP.md` §2 `` |
| `.github/workflows/deploy.yml:17` | `miniprogram/SETUP.md /` | `docs/deployment/SETUP.md /` |
| `miniprogram/SETUP.md:11` | `[PUBLISH.md](./PUBLISH.md)` | `[PUBLISH.md](../release/PUBLISH.md)` |

以下**不需要改**（裸文件名，移动后语义不变）：`functions/src/index.ts:168`、
`src/services/hunyuanService.ts:78`、`cloudbase/functions/rag-retrieve/index.js:48`、
`.github/workflows/deploy.yml:9,18,132`、`README.md:14,18,23,61,62`、
`CLAUDE.md:44,72,130,140,145,152,265`、`DEPLOY-CLOUDBASE.md:236`。

---

### Task 1: 建立 docs/ 骨架并迁入部署与发布文档

**Files:**
- Move: `DEPLOY.md` → `docs/deployment/DEPLOY.md`
- Move: `DEPLOY-CLOUDBASE.md` → `docs/deployment/DEPLOY-CLOUDBASE.md`
- Move: `miniprogram/SETUP.md` → `docs/deployment/SETUP.md`
- Move: `miniprogram/PUBLISH.md` → `docs/release/PUBLISH.md`
- Modify: `miniprogram/SETUP.md:11`（移动后即 `docs/deployment/SETUP.md`）

**Interfaces:**
- Produces: `docs/deployment/`、`docs/release/` 两个目录，供 Task 4 的索引引用。

- [ ] **Step 1: 建目录并移动四个文件**

```bash
mkdir -p docs/deployment docs/release
git mv DEPLOY.md docs/deployment/DEPLOY.md
git mv DEPLOY-CLOUDBASE.md docs/deployment/DEPLOY-CLOUDBASE.md
git mv miniprogram/SETUP.md docs/deployment/SETUP.md
git mv miniprogram/PUBLISH.md docs/release/PUBLISH.md
```

- [ ] **Step 2: 修复 SETUP.md 内失效的相对链接**

`docs/deployment/SETUP.md` 第 11 行，把
```
     [PUBLISH.md](./PUBLISH.md).
```
改成
```
     [PUBLISH.md](../release/PUBLISH.md).
```

- [ ] **Step 3: 确认没有遗漏的相对链接**

Run:
```bash
grep -nE '\]\(\./' docs/deployment/*.md docs/release/*.md
```
Expected: 无输出（唯一一条已在 Step 2 修掉）。

- [ ] **Step 4: 确认根目录与 miniprogram/ 已不再有这些文件**

Run:
```bash
ls DEPLOY.md DEPLOY-CLOUDBASE.md miniprogram/SETUP.md miniprogram/PUBLISH.md 2>&1
```
Expected: 四行 `No such file or directory`。

- [ ] **Step 5: 检查并提交**

```bash
npm run check
git add -A
git commit -m "docs: move deployment and release guides into docs/"
```

---

### Task 2: 迁移设计文档与实施计划，归档过期文件

**Files:**
- Move: `docs/superpowers/specs/*.md`（8 个，含本轮新增的 reorg design）→ `docs/design/`
- Move: `docs/superpowers/plans/*.md`（6 个 + 本计划）→ `docs/plans/`
- Move: `.superpowers/sdd/progress.md` → `docs/progress/progress.md`
- Move: `Architecture Debate.md` → `archive/2026-06-architecture-debate.md`
- Move: `诗词格律应用愿景规划.md` → `docs/vision/诗词格律应用愿景规划.md`

**Interfaces:**
- Consumes: Task 1 建立的 `docs/` 目录。
- Produces: `docs/design/`、`docs/plans/`、`docs/progress/`、`docs/vision/`、`archive/`。

- [ ] **Step 1: 移动设计文档与计划**

```bash
mkdir -p docs/design docs/plans docs/progress docs/vision archive
git mv docs/superpowers/specs/*.md docs/design/
git mv docs/superpowers/plans/*.md docs/plans/
git mv .superpowers/sdd/progress.md docs/progress/progress.md
```

注意：`.superpowers/sdd/.gitignore` **保持原位不动**，那是工具自身的基础设施。

⚠️ **本步会移动本计划文件自身**（`docs/superpowers/plans/2026-08-10-repo-reorg-pr1.md`
→ `docs/plans/`），设计文档同理迁入 `docs/design/`。执行到此处之后，若需重新读取本计划，
路径是 `docs/plans/2026-08-10-repo-reorg-pr1.md`。这是预期行为，不是出错。

- [ ] **Step 2: 归档已被取代的架构辩论文档**

```bash
git mv "Architecture Debate.md" archive/2026-06-architecture-debate.md
```

它辩论选出的「Option 1」就是今天在跑的 `agenticLoop.ts`，只剩历史价值。

- [ ] **Step 3: 愿景文档移入 docs/vision/（这份不是死文件）**

```bash
git mv 诗词格律应用愿景规划.md docs/vision/
```

- [ ] **Step 4: 给 archive/ 写一句说明，避免后来者误以为是活文档**

Create `archive/README.md`:

```markdown
# 归档

这里的文件**已不再反映当前系统**，仅作历史参考保留。不要据此做决策。

| 文件 | 归档日期 | 原因 |
|---|---|---|
| `2026-06-architecture-debate.md` | 2026-08-10 | 辩论中选定的「Option 1」已实现为 `src/services/agenticLoop.ts`，结论已落地 |
```

- [ ] **Step 5: 确认 docs/superpowers/ 已空并清理**

Run:
```bash
find docs/superpowers -type f | wc -l
```
Expected: `0`。若为 0，执行 `rmdir docs/superpowers/specs docs/superpowers/plans docs/superpowers 2>/dev/null || true`。

- [ ] **Step 6: 检查并提交**

```bash
npm run check
git add -A
git commit -m "docs: move specs/plans into docs/, archive superseded architecture debate"
```

---

### Task 3: 迁移数据清单与营销素材

**Files:**
- Move: `DATA-INVENTORY.md` → `docs/DATA-INVENTORY.md`
- Modify: `docs/DATA-INVENTORY.md:279`
- Move（未跟踪）：5 个封面/公众号文件 → `assets/marketing/`
- Create: `assets/marketing/README.md`

**Interfaces:**
- Produces: `docs/DATA-INVENTORY.md` —— Task 5 会在 README 与 CLAUDE.md 里指向它。

- [ ] **Step 1: 移动数据清单（保持 docs/ 顶层，不下沉，保持一等公民）**

```bash
git mv DATA-INVENTORY.md docs/DATA-INVENTORY.md
```

- [ ] **Step 2: 修正其中指向 SETUP.md 的路径式引用**

`docs/DATA-INVENTORY.md` 第 279 行附近，把
```
建表命令见 `miniprogram/SETUP.md` §2。
```
改成
```
建表命令见 `docs/deployment/SETUP.md` §2。
```

- [ ] **Step 3: 归置营销素材（这些文件未被 git 跟踪，用 mv 而非 git mv）**

```bash
mkdir -p assets/marketing
mv make_cover.py assets/marketing/
mv 封面-诗人大比拼.png assets/marketing/
mv 封面设计哲学-墨分四家.md assets/marketing/
mv 公众号文章-诗人大比拼.md assets/marketing/
mv 为你赋诗一首.jpeg assets/marketing/
```

- [ ] **Step 4: 说明这些素材是什么**

Create `assets/marketing/README.md`:

```markdown
# 营销素材

小程序「诗人大比拼」对外发布的配套物料（2026-07 产出）。

| 文件 | 用途 |
|---|---|
| `公众号文章-诗人大比拼.md` | 微信公众号推文正文 |
| `封面-诗人大比拼.png` | 推文封面成品 |
| `封面设计哲学-墨分四家.md` | 封面的设计说明 |
| `make_cover.py` | 生成封面的脚本 |
| `为你赋诗一首.jpeg` | 小程序码 / 分享图 |
```

- [ ] **Step 5: 确认根目录已清爽**

Run:
```bash
ls *.md; echo "---"; git status --porcelain --untracked=all | grep '^??' || echo "无未跟踪残留"
```
Expected: `*.md` 只列出 `README.md` 与 `CLAUDE.md`；未跟踪项只剩 `assets/`（将在下一步入库）。

- [ ] **Step 6: 检查并提交**

```bash
npm run check
git add -A
git commit -m "docs: move data inventory into docs/, collect marketing assets"
```

---

### Task 4: 撰写 docs/README.md 索引与测试策略文档

**Files:**
- Create: `docs/README.md`
- Create: `docs/test/strategy.md`

**Interfaces:**
- Consumes: Task 1–3 建立的全部目录。
- Produces: 供人和 agent 使用的文档索引。**这是本 PR 对 agent 可读性贡献最大的一环** —— 目录树帮不了靠 grep 找文件的 agent，说明「每份文档干什么用」的索引才行。

- [ ] **Step 1: 写文档索引**

Create `docs/README.md`:

```markdown
# 文档索引

| 位置 | 内容 | 何时该看 |
|---|---|---|
| [`DATA-INVENTORY.md`](./DATA-INVENTORY.md) | **数据清单** —— 全部持久化数据资产：两套 RAG 语料、HITL 日志、配额计数、对象存储桶、凭据；谁在读、能不能删 | 动任何数据、语料或存储之前 |
| [`deployment/DEPLOY.md`](./deployment/DEPLOY.md) | Firebase flavor 部署（Hosting + Functions + Firestore） | 部署 Web 版 |
| [`deployment/DEPLOY-CLOUDBASE.md`](./deployment/DEPLOY-CLOUDBASE.md) | CloudBase/混元 flavor 部署；知识库入口与**语料更新流程** | 部署 CloudBase 版、更新 RAG 语料 |
| [`deployment/SETUP.md`](./deployment/SETUP.md) | 小程序本地开发环境搭建、云函数与集合创建 | 首次搭小程序环境 |
| [`release/PUBLISH.md`](./release/PUBLISH.md) | 小程序提审与发布清单 | 发版 |
| [`vision/`](./vision/) | 产品愿景规划 | 想清楚要做什么 |
| [`design/`](./design/) | 各功能的设计文档（spec）**历史记录** | 想知道某功能当初为什么这么设计 |
| [`plans/`](./plans/) | 各功能的实施计划**历史记录** | 想知道某功能是分几步做出来的 |
| [`progress/`](./progress/) | 分阶段执行的进度台账 | 承接一个做到一半的任务 |
| [`test/strategy.md`](./test/strategy.md) | 测试策略：测什么、为什么这么组织 | 加测试之前 |

## 给 agent 的两条提醒

1. **`design/` 与 `plans/` 是历史档案。** 里面写的路径反映的是文档撰写当时的仓库状态，
   2026-08-10 的重组之后**没有回改**（回改会篡改历史记录）。以 `CLAUDE.md` 和本索引为准。
2. **新的 spec 请写到 `docs/design/`，计划写到 `docs/plans/`。** superpowers 技能默认会往
   `docs/superpowers/specs|plans/` 写，那是旧位置 —— 写完请移到此处。
```

- [ ] **Step 2: 写测试策略文档**

Create `docs/test/strategy.md`:

```markdown
# 测试策略

## 现状：两个测试文件，都与被测代码同处

| 测试 | 测什么 | 怎么跑 |
|---|---|---|
| `packages/core/src/testEngine.ts` | 格律引擎 `checkPoem()` —— 平仄、押韵、粘对、拗救 | `npm run test`（经 tsx） |
| `cloudbase/scripts/testRagParse.js` | `rag-retrieve` 把知识库 chunk 解析回 `PoemReference` 的契约 | `node cloudbase/scripts/testRagParse.js` |

## 为什么测试不集中放在顶层 test/ 目录

**同处是有功能作用的，不只是风格偏好。** `.claude/settings.json` 里的 PostToolUse hook
监听 `rhythmEngine.ts` / `poemParser.ts` / `pingshui.ts` 的改动并自动跑 `npm run test`——
把测试搬走会削弱引擎与其测试之间的这条链路。`.githooks/pre-push` 同样依赖 `npm run test`。

等测试文件多到两位数、需要分层组织时再重议。现在只有 2 个。

## 优先测什么

格律引擎是**唯一确定性的、纯函数的核心**，也是全部三个 flavor 共用的部分，所以测试火力
集中在这里；`testEngine.ts` 是普通的 console 断言，失败即 `throw`。

LLM 生成侧**刻意不做单元测试** —— 输出不确定。它的正确性由引擎在 agentic loop 里
把关（generate → `checkPoem` → 带着错误回炉，最多 3 轮），引擎的错误计数就是客观指标。

RAG 检索侧同理不做单元测试，改用**对线上知识库的实测**：语料变更后逐个诗人核验召回，
判据是四位诗人都不能空召回。命令见 `docs/deployment/DEPLOY-CLOUDBASE.md` 的「更新语料」节。
这一点很重要，因为检索层是 fail-open 的 —— 召回为空不会报错，只会静默退化为无参照生成。

## 加测试时

- 引擎相关的用例加进 `packages/core/src/testEngine.ts`（CLAUDE.md 已如此要求）。
- `npm run check` = lint + typecheck + engine 测试，是「完工」的判据，CI 与 git hook 跑的都是它。
```

- [ ] **Step 3: 确认索引里每个链接都指向真实文件**

Run:
```bash
grep -oE '\]\(\./[^)]+\)' docs/README.md | sed 's/](\.\///;s/)//' | while read p; do
  [ -e "docs/$p" ] && echo "OK   $p" || echo "FAIL $p"
done
```
Expected: 全部 `OK`，没有一行 `FAIL`。

- [ ] **Step 4: 检查并提交**

```bash
npm run check
git add -A
git commit -m "docs: add documentation index and test strategy"
```

---

### Task 5: 更新 README 与 CLAUDE.md 的指路，全量核验

**Files:**
- Modify: `README.md:15`、新增文档地图小节
- Modify: `CLAUDE.md:160`、`CLAUDE.md:161`、`CLAUDE.md:224`、新增文档地图小节
- Modify: `.github/workflows/deploy.yml:17`

**Interfaces:**
- Consumes: Task 1–4 的全部成果。这是收尾任务：把入口文件指向新位置。

- [ ] **Step 1: 修掉 README.md 的路径式引用**

`README.md:15`，把 `` see `miniprogram/SETUP.md` `` 改为 `` see `docs/deployment/SETUP.md` ``。

- [ ] **Step 2: 在 README.md 的 `## Development` 之前插入文档地图**

```markdown
## 文档

完整索引见 [`docs/README.md`](./docs/README.md)。常用的几份：

- [数据清单](./docs/DATA-INVENTORY.md) —— 所有数据资产：在哪、谁在读、能不能删
- [部署 · Firebase](./docs/deployment/DEPLOY.md) / [部署 · CloudBase](./docs/deployment/DEPLOY-CLOUDBASE.md)
- [小程序环境搭建](./docs/deployment/SETUP.md) / [小程序发布清单](./docs/release/PUBLISH.md)
```

- [ ] **Step 3: 修掉 CLAUDE.md 的三处路径式引用**

- 第 160 行：`` `miniprogram/SETUP.md` `` → `` `docs/deployment/SETUP.md` ``
- 第 161 行：`` `miniprogram/PUBLISH.md` `` → `` `docs/release/PUBLISH.md` ``
- 第 224 行：`` `miniprogram/SETUP.md` §2 `` → `` `docs/deployment/SETUP.md` §2 ``

- [ ] **Step 4: 在 CLAUDE.md 的 `## Commands` 之前插入仓库导航小节**

````markdown
## Repo layout

```
src/          Web SPA (Firebase + CloudBase flavors share this)
functions/    Firebase backend — the /api/* proxy
miniprogram/  WeChat Mini Program (Taro) — 诗人大比拼
cloudbase/    Tencent CloudBase backend — battle-* and rag-retrieve functions
packages/     @poetry/core — the rhythm engine, shared by all three flavors
docs/         all documentation — start at docs/README.md
archive/      superseded material, kept for history only — do not act on it
assets/       marketing artifacts for the published mini program
```

Docs live under `docs/` (index: `docs/README.md`). Two things to know:
`docs/design/` and `docs/plans/` are **historical records** — paths inside them
reflect the repo as it was when written and were deliberately not rewritten in
the 2026-08-10 reorg. And new specs belong in `docs/design/`, new plans in
`docs/plans/` — the superpowers skill defaults to `docs/superpowers/…`, which is
the old location.
````

- [ ] **Step 5: 修掉 CI workflow 注释里的路径**

`.github/workflows/deploy.yml:17`，把 `miniprogram/SETUP.md /` 改为 `docs/deployment/SETUP.md /`。

- [ ] **Step 6: 全量核验 —— 不得有指向旧位置的路径式引用残留**

Run:
```bash
grep -rIn --exclude-dir=node_modules --exclude-dir=.git --exclude-dir=dist \
  --exclude-dir=docs/design --exclude-dir=docs/plans --exclude-dir=archive \
  -E 'miniprogram/(SETUP|PUBLISH)\.md|\.superpowers/sdd/progress|docs/superpowers/' . 
```
Expected: 无输出。（`docs/design/`、`docs/plans/`、`archive/` 被排除 —— 那是历史记录，按设计保持原样。）

- [ ] **Step 7: 确认根目录达成目标**

Run:
```bash
ls *.md
```
Expected: 恰好两行 —— `CLAUDE.md` 与 `README.md`。

- [ ] **Step 8: 最终检查并提交**

```bash
npm run check
git add -A
git commit -m "docs: point README and CLAUDE.md at the new docs layout"
```

---

## 完工判据

- [ ] 根目录可见 `.md` 只剩 `README.md` 与 `CLAUDE.md`。
- [ ] `docs/README.md` 索引里每个链接都指向真实存在的文件。
- [ ] 除 `docs/design/`、`docs/plans/`、`archive/`（历史记录，按设计不动）外，全仓库没有指向旧位置的路径式引用。
- [ ] `npm run check` 通过。
- [ ] `git log --follow docs/deployment/DEPLOY-CLOUDBASE.md` 能看到移动前的历史（证明用的是 `git mv`）。
- [ ] 未触碰任何构建配置：`git diff --stat main -- package.json tsconfig*.json vite.config.ts firebase.json cloudbaserc.json .firebaserc .oxlintrc.json` 输出为空。
