# 仓库结构重组 — 设计文档

日期：2026-08-10

## 目标

让仓库结构**对人和对 agent 都一眼可读**。具体解决三个痛点（用户确认）：

1. **根目录杂乱** —— 顶层有 22 个文件，7 个散落的 `.md` 混在构建配置里。
2. **文档四散** —— 文档分布在根目录、`docs/superpowers/`、`miniprogram/` 三处，没有索引。
3. **代码布局看不出三个 flavor** —— `src/`、`miniprogram/`、`packages/`、`functions/`、
   `cloudbase/` 五个平级目录，看不出「Web / 小程序 / 共享」和「前端 / 后端」的分组。

外加用户明确要求：**归档或删除不再使用的旧文件**，以及**保持数据清单
（`DATA-INVENTORY.md`）的一等公民地位**——它是今天刚建立并连续修订三次的活文档。

## 非目标

- 不追求 100% 契合理想结构（用户明确："we don't need to be 100%"）。可读性优先于对称性。
- 不做与本目标无关的重构。
- 不改任何运行时行为。

## 硬约束：必须留在仓库根目录的文件

这些文件的位置由工具决定，**移动会直接破坏构建/部署**，不在重组范围内：

| 文件 | 为什么钉在根目录 |
|---|---|
| `package.json` / `package-lock.json` | npm workspaces 根 |
| `tsconfig.json` / `tsconfig.app.json` / `tsconfig.node.json` | `tsc -b` 的项目引用根 |
| `vite.config.ts` / `index.html` | Vite 的 root（`index.html` 必须在 Vite root） |
| `firebase.json` / `.firebaserc` | firebase CLI 在 cwd 查找；CI 在根目录执行 |
| `cloudbaserc.json` | tcb CLI 在 cwd 查找 |
| `.github/` / `.githooks/` | GitHub Actions / `core.hooksPath` |
| `.oxlintrc.json` / `.gitignore` / `.env.cloudbase` | 各自工具约定 |
| `README.md` / `CLAUDE.md` | 人和 agent 的入口，必须一眼可见 |

**结论：用户设想中的顶层 `Deployment/` 无法容纳部署配置本身。** 它能容纳的是部署**指南**，
以及 `firestore.rules` / `firestore.indexes.json`（这两个由 `firebase.json` 按路径引用，可移动）。
本轮把指南收进 `docs/deployment/`，不新建顶层 `Deployment/`——只放两个文件的目录不值当。

## 分两个 PR

两半的风险性质完全不同，因此拆开：

| | PR1（本文档） | PR2（后续） |
|---|---|---|
| 范围 | 文档、归档、根目录瘦身 | 代码按 flavor 分组 |
| 触碰构建配置 | **否** | 是（vite/tsconfig/firebase/cloudbaserc/workspaces/Taro alias） |
| 失败模式 | 链接失效（易查易改） | Web 构建、CI、Firebase 部署、Taro alias 可能同时崩 |
| 验证 | grep 无残留引用 + `npm run check` | 两个 flavor 完整构建 + 实际部署 |

先做 PR1 的理由：它立刻兑现绝大部分体感收益，且**不可能弄坏构建**；把真正有风险的路径改动
单独隔离，出问题时只需排查一类故障。

---

# PR1 详细设计

## 目标结构

根目录可见 `.md` 从 7 个降到 2 个：

```
README.md              人的入口
CLAUDE.md              agent 的入口
docs/
  README.md            ← 新增：全部文档的索引
  DATA-INVENTORY.md    ← 从根目录移入，保持一等公民
  vision/
    诗词格律应用愿景规划.md
  design/              ← docs/superpowers/specs/（7 个）
  plans/               ← docs/superpowers/plans/（6 个）
  progress/
    progress.md        ← .superpowers/sdd/progress.md
  deployment/
    DEPLOY.md              ← 根目录
    DEPLOY-CLOUDBASE.md    ← 根目录
    SETUP.md               ← miniprogram/SETUP.md
  release/
    PUBLISH.md         ← miniprogram/PUBLISH.md
  test/
    strategy.md        ← 新增
archive/
  2026-06-architecture-debate.md   ← Architecture Debate.md
assets/marketing/      ← 5 个未跟踪的封面/公众号文件
```

其余一切原地不动：`src/`、`functions/`、`packages/`、`miniprogram/`、`cloudbase/`、
`public/`，以及上表所有根目录配置。

## 三个关键决策

### 1. 只移动位置，不改文件名

`docs/deployment/DEPLOY-CLOUDBASE.md`，而不是 `docs/deployment/cloudbase.md`。

理由：全仓库对这些文件有 **28 处引用**，其中大多数是散文式的（「见 DEPLOY-CLOUDBASE.md」）
而非路径式的，其中还包括云函数源码里的注释。保持文件名不变，grep 仍然有效，一半引用无需改动；
改名只换来观感上的整齐，却有让某条云函数注释里的指针悄悄失效、误导后来 agent 的风险。
在「不必 100%」的前提下，可 grep 性比对称性值钱。

### 2. 合并用户设想中的 Spec 与 Design

`docs/superpowers/specs/` 里 7 个文件全部叫 `*-design.md` —— 在本仓库里 Spec 和 Design
是同一种产物。分成两个目录必然有一个长期空着。故映射为：

- 设计文档（`*-design.md`）→ `docs/design/`
- 实施计划 → `docs/plans/`
- 进度台账 → `docs/progress/`

### 3. `docs/README.md` 才是真正服务 agent 的那一块

目录树本身帮不了一个靠 grep 找文件的 agent；**说明每份文档「是干什么用的」的索引**才有用。
索引 + `CLAUDE.md` 里更新过的指针，才是让下一个 session 读懂这个结构的关键。

## 归档判定

| 文件 | 处置 | 依据 |
|---|---|---|
| `Architecture Debate.md` | → `archive/2026-06-architecture-debate.md` | 2026-06-27 后未改动；其中辩论选出的「Option 1」早已实现（即今天的 `agenticLoop.ts`），只剩历史价值 |
| `诗词格律应用愿景规划.md` | → `docs/vision/` | 同样是 06-27 的老文件，但**不是死文件**——它是产品愿景，属于用户设想的 Vision 一节 |
| 5 个未跟踪的封面/公众号文件 | → `assets/marketing/`，**并纳入版本控制** | 2026-07-22 产出，是营销素材而非死文件；它们是已发布小程序的配套产物，值得留痕。总体积约 0.7MB，入库无压力 |
| `.agents/skills/`（84 个文件） | **不动** | 是隐藏目录，不构成可见杂乱；由 `skills-lock.json` 管理。其中 `xcode-project-setup` 与本项目无关，但删除可能影响 agent 工作流，**仅记录、不处置** |

## 需要更新的引用（28 处）

| 被移动的文件 | 引用它的文件数 |
|---|---|
| `DEPLOY-CLOUDBASE.md` | 10 |
| `SETUP.md` | 7 |
| `DEPLOY.md` | 5 |
| `DATA-INVENTORY.md` | 3 |
| `PUBLISH.md` | 2 |
| `Architecture Debate.md` | 1 |

**这才是 PR1 的主要工作量**，文件移动本身是次要的。注意其中含云函数源码注释，
所以 PR1 并非纯文档改动（但仍无任何行为变更）。

> 注：**本文档自己也会被 PR1 移动** —— 它现在写在 `docs/superpowers/specs/`（技能的默认落点），
> 执行时随其余 6 份一起迁到 `docs/design/`。

## 已知摩擦

superpowers 技能默认把新 spec 写到 `docs/superpowers/specs/`，重组后它会不断重建该目录。
处置：在 `CLAUDE.md` 里写明「本仓库的 spec 落在 `docs/design/`」，让后续 session 知道该往哪放。
不试图和工具默认值对抗。

## 验证

1. `grep -rIn` 逐个搜索被移动的文件名，确认**零残留的失效路径引用**。
2. `npm run check`（lint + typecheck + engine 测试）通过。
3. 人工确认 `docs/README.md` 索引里每个链接都指向真实存在的文件。
4. 不触碰任何构建配置 —— 构建**不可能**因本 PR 而损坏。

## PR2 预告（不在本文档范围）

按 flavor 分组代码，目标形态：

```
code/
  web/              src/ + index.html + public/
  web-api/          functions/
  miniprogram/      miniprogram/
  miniprogram-api/  cloudbase/
  shared/           packages/core
```

需要同步修改：`vite.config.ts` 的 alias 与 root、`tsconfig.app.json`、`index.html` 的 script
路径、`firebase.json` 的 `functions.source` 与 `hosting.public`、`cloudbaserc.json` 的
`functionRoot`、`package.json` 的 `workspaces` 与 `build:kb`、`miniprogram/config/index.ts`
里深度相关的 `@poetry/core` alias。验证需两个 flavor 完整构建 + 实际部署。

测试文件保持与代码同处（用户确认）：`testEngine.ts` 留在引擎旁边——`.claude/settings.json`
的 PostToolUse hook 正是依赖这种同处关系才能在改动 `rhythmEngine.ts` 时自动跑测试。
