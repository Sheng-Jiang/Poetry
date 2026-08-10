# 仓库重组 PR2 实施计划（代码按 flavor 分组）

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把四个 flavor 相关的代码目录收进 `code/`，让「Web / 小程序」和「前端 / 后端」的分组一眼可见。

**Architecture:** 「最小改动」方案。两条关键取舍：
1. **`index.html` / `vite.config.ts` / `dist/` 留在仓库根** —— Vite 的 root 不变，不涉及 `outDir` 重定向，`firebase.json` 的 `hosting.public` 不用动。
2. **`packages/` 原地不动** —— 见下节。

**Tech Stack:** git、Vite、TypeScript project references、Taro、firebase CLI、tcb CLI。无新增依赖。

## 为什么 packages/ 不动（2026-08-10 修订）

初版计划把 `packages/core` 移到 `code/shared/core`，需要改 `workspaces` 并重跑 `npm install`。
用户追问能否避开 npm 环节，实测后改为**不动**：

- **实测证据**：把 `node_modules/@poetry/core` 这个 workspace symlink **整个删掉**之后，
  `npm run check` 与 `npm run build` **依然全部通过**。该 symlink 是空转的 —— `@poetry/core`
  没有被任何 `package.json` 声明为依赖，所有消费方都走**显式别名**解析
  （Vite `resolve.alias`、tsconfig `paths`、Taro alias），根本不经过 node_modules。
  `functions/` 则完全不引用它。
- **因此不动它可以省掉 5 处配置改动**（`workspaces`、`test` 脚本、Vite alias、tsconfig
  `paths`、PostToolUse hook 全部保持原样），并**彻底消除装包失败导致环境损坏的可能**。
- **而且 `packages/` 位于仓库根本来就是 JS monorepo 的通行约定** —— 人和 agent 见到即懂；
  `code/shared/core/` 是需要现学的自造路径。本次重组的目标就是可读性，约定胜出。

## Global Constraints

- **目标形态**：

  ```
  code/
    web/src/          ← src/
    web-api/          ← functions/
    miniprogram/      ← miniprogram/
    miniprogram-api/  ← cloudbase/
  packages/core/      不动 —— @poetry/core 共享引擎
  index.html  vite.config.ts  dist/   不动，留在仓库根
  ```

- **一律用 `git mv`**，保留 `git log --follow` 历史。
- **每个 Task 都必须跑真实构建**，不能只跑 `npm run check` —— 后者不覆盖 Vite 打包、
  functions 的 `tsc`、Taro 打包，而这三样正是本 PR 可能弄坏的东西。
- **不改任何源码文件内容**，只改路径配置。整目录移动不影响目录内的相对 import。
- **全部 Task 完成前不要 push** —— 中间态构建是坏的，且 push 必然触发 Firebase 部署。

## 必须同步修改的 7 处配置（全集）

| # | 文件 | 现值 | 新值 |
|---|---|---|---|
| 1 | `index.html` | `src="/src/main.tsx"` | `src="/code/web/src/main.tsx"` |
| 2 | `tsconfig.app.json` `include` | `["src"]` | `["code/web/src"]`（`paths` 不动） |
| 3 | `firebase.json` `functions.source` | `functions` | `code/web-api` |
| 4 | `.github/workflows/deploy.yml` | `--prefix functions`（2 处） | `--prefix code/web-api` |
| 5 | `miniprogram/config/index.ts` alias | `'..','..','packages',…` | `'..','..','..','packages',…` |
| 6 | `cloudbaserc.json` `functionRoot` | `cloudbase/functions` | `code/miniprogram-api/functions` |
| 7 | `package.json` `build:kb` | `tsx cloudbase/scripts/…` | `tsx code/miniprogram-api/scripts/…` |

外加 `.github/workflows/deploy.yml` 的 `paths-ignore`：`'miniprogram/**'` →
`'code/miniprogram/**'`、`'cloudbase/**'` → `'code/miniprogram-api/**'`（`push` 与
`pull_request` **两份都要改**）。

**保持不变**（因为 `packages/` 不动）：`package.json` 的 `workspaces` 与 `test`、
`vite.config.ts` 的 alias、`tsconfig.app.json` 的 `paths`、`.claude/settings.json` 的 hook。
**无需重跑 `npm install`。**

## ⚠️ 对本机环境的影响（用户已知悉并接受）

**微信开发者工具需要重新指向项目。** DevTools 把项目路径记在它自己的工作区列表里（不在仓库内），
`miniprogram/` 移动后需在 DevTools 里重新打开 `code/miniprogram/`。
`project.private.config.json` 未纳入版本控制，本机设置不受影响。

---

### Task 1: 移动 Web 前端到 code/web/src

**Files:**
- Move: `src/` → `code/web/src/`
- Modify: `index.html`
- Modify: `tsconfig.app.json`（只改 `include`）

**Interfaces:**
- Produces: `code/web/src/main.tsx` —— `index.html` 以绝对路径 `/code/web/src/main.tsx` 引用它。

- [ ] **Step 1: 移动源码目录**

```bash
mkdir -p code/web
git mv src code/web/src
```

`public/` 留在根目录不动 —— Vite 的 `publicDir` 相对 root 解析，root 没变。

- [ ] **Step 2: 改 index.html 的入口路径**

```html
    <script type="module" src="/code/web/src/main.tsx"></script>
```

- [ ] **Step 3: 改 tsconfig.app.json 的 include（`paths` 保持原样）**

```json
  "include": ["code/web/src"]
```

- [ ] **Step 4: 验证真实构建**

Run:
```bash
npm run check && npm run build
```
Expected: 均成功，`dist/assets/` 重新产出。`@poetry/core` 若解析失败会在此炸出。

- [ ] **Step 5: 确认产物没退化**

Run:
```bash
ls dist/assets/*.js | wc -l && grep -c 'favicon.svg' dist/index.html
```
Expected: js 文件数 ≥ 1；favicon 引用数为 `1`。

- [ ] **Step 6: 提交**

```bash
git add -A
git commit -m "refactor: move web SPA source to code/web/src"
```

---

### Task 2: 移动 Firebase 后端到 code/web-api

**Files:**
- Move: `functions/` → `code/web-api/`
- Modify: `firebase.json`
- Modify: `.github/workflows/deploy.yml`（两处 `--prefix functions`）

- [ ] **Step 1: 移动目录**

```bash
git mv functions code/web-api
```

- [ ] **Step 2: 改 firebase.json 的 functions.source**

```json
  "functions": {
    "source": "code/web-api",
```

`predeploy` 里的 `$RESOURCE_DIR` 由 firebase 按 `source` 自动填充，**不用改**。

- [ ] **Step 3: 改 CI 里的三处 prefix**

`.github/workflows/deploy.yml`：
- `npm install --prefix functions --no-audit --no-fund` → `npm install --prefix code/web-api --no-audit --no-fund`
  （**出现两次**，`check` job 与 `deploy` job 各一次，两处都改）
- `npm run build --prefix functions` → `npm run build --prefix code/web-api`

- [ ] **Step 4: 验证后端能独立构建**

Run:
```bash
npm install --prefix code/web-api --no-audit --no-fund && npm run build --prefix code/web-api
```
Expected: `tsc` 成功，`code/web-api/lib/` 产出 js。

- [ ] **Step 5: 确认 firebase.json 指向真实存在的目录**

Run:
```bash
python3 -c "
import json,os
s=json.load(open('firebase.json'))['functions']['source']
print('functions.source =',s,'| exists:',os.path.isdir(s),'| has package.json:',os.path.isfile(os.path.join(s,'package.json')))"
```
Expected: `exists: True | has package.json: True`。**本步不实际部署。**

- [ ] **Step 6: 提交**

```bash
git add -A
git commit -m "refactor: move Firebase backend to code/web-api"
```

---

### Task 3: 移动小程序到 code/miniprogram

**Files:**
- Move: `miniprogram/` → `code/miniprogram/`
- Modify: `code/miniprogram/config/index.ts`（alias 深度 +1 段）
- Modify: `.github/workflows/deploy.yml`（`paths-ignore` 两份）

- [ ] **Step 1: 移动目录**

```bash
git mv miniprogram code/miniprogram
```

- [ ] **Step 2: 改 Taro 别名 —— 深度多了一层**

移动后 `__dirname` 是 `code/miniprogram/config`，回到仓库根需要**三段** `'..'`：

```ts
            '@poetry/core': path.resolve(__dirname, '..', '..', '..', 'packages', 'core', 'src', 'index.ts'),
```

- [ ] **Step 3: 改 CI 的 paths-ignore（`push` 与 `pull_request` 两份都要改）**

`- 'miniprogram/**'` → `- 'code/miniprogram/**'`

- [ ] **Step 4: 验证别名正确的唯一方式 —— 真实 Taro 打包**

Run:
```bash
npm run build:weapp --prefix code/miniprogram
```
Expected: 打包成功，`code/miniprogram/dist/` 产出。若 `'..'` 段数写错，会在此报
`@poetry/core` 解析失败。

- [ ] **Step 5: 回归检查 —— 分享标志位仍在**

Run:
```bash
grep -c "enableShareAppMessage=!0" code/miniprogram/dist/pages/index/index.js
```
Expected: `1`。（2026-07-21 曾因这个标志位未被写入导致线上转发失效，见 `CLAUDE.md`；
每次动小程序构建都值得复查。）

- [ ] **Step 6: 提交**

```bash
git add -A
git commit -m "refactor: move WeChat Mini Program to code/miniprogram"
```

---

### Task 4: 移动 CloudBase 后端到 code/miniprogram-api

**Files:**
- Move: `cloudbase/` → `code/miniprogram-api/`
- Modify: `cloudbaserc.json`
- Modify: `package.json`（`build:kb`）
- Modify: `.github/workflows/deploy.yml`（`paths-ignore` 两份）

- [ ] **Step 1: 移动目录**

```bash
git mv cloudbase code/miniprogram-api
```

- [ ] **Step 2: 改 cloudbaserc.json 的 functionRoot**

```json
  "functionRoot": "code/miniprogram-api/functions",
```

- [ ] **Step 3: 改 package.json 的 build:kb**

```json
    "build:kb": "tsx code/miniprogram-api/scripts/buildKbFiles.ts",
```

- [ ] **Step 4: 改 CI 的 paths-ignore（两份都要改）**

`- 'cloudbase/**'` → `- 'code/miniprogram-api/**'`

- [ ] **Step 5: 验证云函数可加载、解析测试可跑**

Run:
```bash
node code/miniprogram-api/scripts/testRagParse.js
node -e "require('./code/miniprogram-api/functions/rag-retrieve/index.js'); console.log('rag-retrieve OK')"
node -e "require('./code/miniprogram-api/functions/battle-retrieve/index.js'); console.log('battle-retrieve OK')"
```
Expected: 解析测试通过；两处 require 均不报 `Cannot find module`。

- [ ] **Step 6: 确认 tcb 声明的每个函数目录都真实存在**

Run:
```bash
python3 -c "
import json,os
c=json.load(open('cloudbaserc.json')); root=c['functionRoot']
missing=[f['name'] for f in c['functions'] if not os.path.isdir(os.path.join(root,f['name']))]
print('functionRoot =',root)
print('MISSING:',missing) if missing else print('全部 %d 个函数目录存在 OK'%len(c['functions']))"
```
Expected: `全部 7 个函数目录存在 OK`。

- [ ] **Step 7: 确认 build:kb 脚本路径可达（不联网跑，只查文件在不在）**

Run:
```bash
ls code/miniprogram-api/scripts/buildKbFiles.ts
```
Expected: 文件存在。

- [ ] **Step 8: 提交**

```bash
git add -A
git commit -m "refactor: move CloudBase backend to code/miniprogram-api"
```

---

### Task 5: 更新文档并做全量验证

**Files:**
- Modify: `CLAUDE.md`（Repo layout 一节 + 全文旧路径）
- Modify: `README.md`、`docs/README.md`、`docs/test/strategy.md`、`docs/DATA-INVENTORY.md`、`docs/deployment/*.md`

- [ ] **Step 1: 更新 CLAUDE.md 的 Repo layout**

把该节整体替换为：

````markdown
## Repo layout

```
code/
  web/src/          Web SPA source (Firebase + CloudBase flavors share it)
  web-api/          Firebase backend — the /api/* proxy
  miniprogram/      WeChat Mini Program (Taro) — 诗人大比拼
  miniprogram-api/  Tencent CloudBase backend — battle-* and rag-retrieve
packages/core/      @poetry/core — the rhythm engine, shared by all three flavors
docs/               all documentation — start at docs/README.md
archive/            superseded material, kept for history only — do not act on it
assets/             marketing artifacts for the published mini program
```

Two deliberate exceptions to the `code/` grouping, both load-bearing:

- **`index.html`, `vite.config.ts` and `dist/` stay at the repo root.** Vite's
  root never moved, which is what keeps `firebase.json`'s `hosting.public`
  pointing at a plain top-level `dist/`.
- **`packages/` stays at the root.** It is the conventional monorepo location,
  and nothing resolves `@poetry/core` through `node_modules` anyway — every
  consumer uses an explicit alias (Vite `resolve.alias`, tsconfig `paths`, Taro
  alias), so the workspace symlink is vestigial. Verified 2026-08-10 by deleting
  it and rebuilding successfully.
````

- [ ] **Step 2: 列出活文档里所有需要替换的旧路径**

Run:
```bash
grep -rIn --exclude-dir=node_modules --exclude-dir=.git --exclude-dir=dist \
  --exclude-dir=design --exclude-dir=plans --exclude-dir=archive \
  -E '(^|[^/a-zA-Z-])(src/(services|components|App)|functions/src|cloudbase/(functions|scripts)|miniprogram/(src|config|dist))' \
  README.md CLAUDE.md docs/
```

按下表逐条替换（`docs/design/`、`docs/plans/`、`archive/` **一律不动** —— 历史记录，同 PR1 约定）：

| 旧 | 新 |
|---|---|
| `src/services/`、`src/components/`、`src/App.tsx` | `code/web/src/…` |
| `functions/src/` | `code/web-api/src/` |
| `cloudbase/functions/`、`cloudbase/scripts/` | `code/miniprogram-api/…` |
| `miniprogram/src/`、`miniprogram/config/`、`miniprogram/dist/` | `code/miniprogram/…` |

注意 `packages/core/…` 的引用**保持原样**，那个目录没动。

- [ ] **Step 3: 确认四个旧目录已不存在、packages 仍在**

Run:
```bash
ls -d src functions cloudbase miniprogram 2>&1; echo "---"; ls -d packages/core
```
Expected: 前四行都是 `No such file or directory`；最后一行输出 `packages/core`。

- [ ] **Step 4: 全量构建验证（总验收）**

Run:
```bash
npm run check && npm run build && \
npm run build --prefix code/web-api && \
npm run build:weapp --prefix code/miniprogram && \
node code/miniprogram-api/scripts/testRagParse.js
```
Expected: 全部成功。

- [ ] **Step 5: 确认 git 历史没断**

Run:
```bash
git log --follow --oneline code/web/src/App.tsx | tail -2
```
Expected: 能看到移动前的老提交。

- [ ] **Step 6: 确认没碰不该碰的配置**

Run:
```bash
git diff --stat main -- package.json vite.config.ts .claude/settings.json packages/
```
Expected: 只有 `package.json` 一行改动（`build:kb`）；`vite.config.ts`、
`.claude/settings.json`、`packages/` 全部零改动。

- [ ] **Step 7: 提交**

```bash
git add -A
git commit -m "docs: update paths for the code/ reorganization"
```

---

## 完工判据

- [ ] `src` / `functions` / `cloudbase` / `miniprogram` 四个旧目录都不存在；`packages/core` 仍在原处。
- [ ] `npm run check` 通过。
- [ ] `npm run build`（Web）成功。
- [ ] `npm run build --prefix code/web-api` 成功。
- [ ] `npm run build:weapp --prefix code/miniprogram` 成功，产物里 `enableShareAppMessage=!0` 仍在。
- [ ] `node code/miniprogram-api/scripts/testRagParse.js` 通过。
- [ ] `cloudbaserc.json` 声明的 7 个函数目录全部存在。
- [ ] `vite.config.ts`、`.claude/settings.json`、`packages/` 零改动；**未重跑 `npm install`**。
- [ ] `git log --follow code/web/src/App.tsx` 能看到移动前历史。
- [ ] `docs/design/`、`docs/plans/`、`archive/` 未被改动。
