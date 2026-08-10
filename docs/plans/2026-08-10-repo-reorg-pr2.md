# 仓库重组 PR2 实施计划（代码按 flavor 分组）

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把五个平级代码目录收进 `code/`，按 flavor 分组，让「Web / 小程序 / 共享」和「前端 / 后端」一眼可见。

**Architecture:** 「最小改动」方案（用户选定）：**只移动源码目录，`index.html`、`vite.config.ts`、`dist/` 全部留在仓库根**。Vite 的 root 不变，因此不涉及 `outDir` 重定向，`firebase.json` 的 `hosting.public` 也不用动 —— 用大约一半的配置风险换到同样的目录分组。

**Tech Stack:** git、npm workspaces、Vite、TypeScript project references、Taro、firebase CLI、tcb CLI。无新增依赖。

## Global Constraints

- **目标形态**（`index.html` / `vite.config.ts` / `dist/` 留在根目录）：

  ```
  code/
    web/src/          ← src/
    web-api/          ← functions/
    miniprogram/      ← miniprogram/
    miniprogram-api/  ← cloudbase/
    shared/core/      ← packages/core
  ```

- **一律用 `git mv`**，保留 `git log --follow` 历史。
- **顺序不可调换。** `code/shared/` 必须最先移 —— 其余四个都通过 `@poetry/core` 依赖它。
- **每个 Task 都必须跑真实构建**，不能只跑 `npm run check`。本 PR 会改构建配置，`npm run check` 不覆盖 Vite 打包、functions 的 `tsc`、Taro 打包。
- **不改任何代码文件内容**，只改路径配置。`src/`、`functions/src/`、`cloudbase/functions/`、`miniprogram/src/` 里的源码一行不动（`import` 全部走 `@poetry/core` 别名或相对路径，移动整个目录不影响相对路径）。
- **最后一个 Task 完成前不要 push** —— 中间状态的构建是坏的，push 会触发 Firebase 部署。

## 必须同步修改的 8 处配置（全集）

| # | 文件 | 现值 | 新值 |
|---|---|---|---|
| 1 | `package.json` `workspaces` | `["packages/*"]` | `["code/shared/*"]` |
| 2 | `package.json` `test` | `tsx packages/core/src/testEngine.ts` | `tsx code/shared/core/src/testEngine.ts` |
| 3 | `package.json` `build:kb` | `tsx cloudbase/scripts/buildKbFiles.ts` | `tsx code/miniprogram-api/scripts/buildKbFiles.ts` |
| 4 | `vite.config.ts` alias | `packages/core/src/index.ts` | `code/shared/core/src/index.ts` |
| 5 | `tsconfig.app.json` | `paths` + `include: ["src"]` | `code/shared/core/src/index.ts` + `include: ["code/web/src"]` |
| 6 | `index.html` | `src="/src/main.tsx"` | `src="/code/web/src/main.tsx"` |
| 7 | `firebase.json` `functions.source` | `functions` | `code/web-api` |
| 8 | `cloudbaserc.json` `functionRoot` | `cloudbase/functions` | `code/miniprogram-api/functions` |

另有 3 处非构建配置：`miniprogram/config/index.ts` 的 Taro alias、`.github/workflows/deploy.yml`
（`paths-ignore` + 两处 `--prefix functions`）、`.claude/settings.json` 的 PostToolUse hook 匹配路径。

## ⚠️ 对本机环境的两个影响（执行前须知会用户）

1. **微信开发者工具需要重新指向项目。** DevTools 把项目路径记在它自己的工作区列表里
   （不在仓库内），`miniprogram/` 移动后必须在 DevTools 里重新打开
   `code/miniprogram/`。`project.private.config.json` 未纳入版本控制，本机设置不受影响。
2. **`npm install` 必须重跑。** `workspaces` 从 `packages/*` 改成 `code/shared/*` 之后，
   `node_modules/@poetry/core` 这个 symlink 指向旧路径，不重装则一切构建失败。

---

### Task 1: 移动共享包 code/shared/core（**最高风险，必须第一个做**）

**Files:**
- Move: `packages/core/` → `code/shared/core/`
- Modify: `package.json`（`workspaces`、`test`）
- Modify: `vite.config.ts`（alias）
- Modify: `tsconfig.app.json`（`paths`）
- Modify: `miniprogram/config/index.ts`（Taro alias）
- Modify: `.claude/settings.json`（hook 匹配路径）

**Interfaces:**
- Produces: `code/shared/core/src/index.ts` —— 后续每个 Task 的构建都依赖这个别名解析成功。

- [ ] **Step 1: 移动目录**

```bash
mkdir -p code/shared
git mv packages/core code/shared/core
rmdir packages 2>/dev/null || true
```

- [ ] **Step 2: 改 package.json 的 workspaces 与 test**

`package.json` 里：
- `"workspaces": ["packages/*"]` → `"workspaces": ["code/shared/*"]`
- `"test": "tsx packages/core/src/testEngine.ts"` → `"test": "tsx code/shared/core/src/testEngine.ts"`

- [ ] **Step 3: 改 vite.config.ts 的别名**

```ts
'@poetry/core': path.resolve(__dirname, 'code/shared/core/src/index.ts'),
```

- [ ] **Step 4: 改 tsconfig.app.json 的 paths**

```json
"paths": {
  "@poetry/core": ["./code/shared/core/src/index.ts"]
},
```

- [ ] **Step 5: 改 Taro 的别名（深度敏感，注意段数没变但目录名变了）**

`miniprogram/config/index.ts` 里，`__dirname` 是 `miniprogram/config`，`'..','..'` 走到仓库根。
本 Task 之后 `miniprogram/` 尚未移动，所以从仓库根改走 `code/shared`：

```ts
'@poetry/core': path.resolve(__dirname, '..', '..', 'code', 'shared', 'core', 'src', 'index.ts'),
```

> Task 4 移动 `miniprogram/` 之后这一行还要再改一次（那时 `'..','..'` 会走到 `code/`）。
> 这是刻意分两步：每个 Task 结束时构建都必须是绿的。

- [ ] **Step 6: 改 PostToolUse hook 的路径匹配**

`.claude/settings.json` 的 `command` 字符串里，把三处 `*packages/core/src/` 换成
`*code/shared/core/src/`：

```
case "$f" in *code/shared/core/src/rhythmEngine.ts|*code/shared/core/src/poemParser.ts|*code/shared/core/src/pingshui.ts)
```

- [ ] **Step 7: 重装依赖，让 workspace symlink 重新指向**

Run:
```bash
npm install
ls -l node_modules/@poetry/core
```
Expected: symlink 指向 `../../code/shared/core`（不再是 `packages/core`）。

- [ ] **Step 8: 验证 —— check 加真实 Vite 构建**

Run:
```bash
npm run check && npm run build
```
Expected: 两者都成功；`dist/` 重新生成。若 `@poetry/core` 解析失败会在此处炸出来。

- [ ] **Step 9: 提交**

```bash
git add -A
git commit -m "refactor: move packages/core to code/shared/core"
```

---

### Task 2: 移动 Web 前端到 code/web/src

**Files:**
- Move: `src/` → `code/web/src/`
- Modify: `index.html`（script src）
- Modify: `tsconfig.app.json`（`include`）

**Interfaces:**
- Consumes: Task 1 的 `@poetry/core` 别名。
- Produces: `code/web/src/` —— `index.html` 从根目录按绝对路径引用它。

- [ ] **Step 1: 移动源码目录**

```bash
mkdir -p code/web
git mv src code/web/src
```

`public/` **留在根目录不动** —— Vite 的 `publicDir` 默认相对 root 解析，root 没变。

- [ ] **Step 2: 改 index.html 的入口路径**

```html
<script type="module" src="/code/web/src/main.tsx"></script>
```

- [ ] **Step 3: 改 tsconfig.app.json 的 include**

```json
"include": ["code/web/src"]
```

- [ ] **Step 4: 验证真实构建，并确认产物没退化**

Run:
```bash
npm run build && ls dist/assets/*.js | head -2 && grep -c "favicon.svg" dist/index.html
```
Expected: 构建成功；`dist/assets/` 有打包出的 js；`dist/index.html` 里仍保留 favicon 引用（=1）。

- [ ] **Step 5: 提交**

```bash
git add -A
git commit -m "refactor: move web SPA source to code/web/src"
```

---

### Task 3: 移动 Firebase 后端到 code/web-api

**Files:**
- Move: `functions/` → `code/web-api/`
- Modify: `firebase.json`（`functions.source`）
- Modify: `.github/workflows/deploy.yml`（两处 `--prefix functions`）

**Interfaces:**
- Produces: `code/web-api/` —— `firebase.json` 与 CI 都按这个路径找它。

- [ ] **Step 1: 移动目录**

```bash
git mv functions code/web-api
```

- [ ] **Step 2: 改 firebase.json**

```json
"functions": {
  "source": "code/web-api",
  "runtime": "nodejs22",
  "predeploy": ["npm --prefix \"$RESOURCE_DIR\" run build"]
},
```

`predeploy` 用的是 `$RESOURCE_DIR`（firebase 自动填成 `source` 的值），**不用改**。

- [ ] **Step 3: 改 CI 里两处 --prefix**

`.github/workflows/deploy.yml` 中：
- `npm install --prefix functions --no-audit --no-fund` → `npm install --prefix code/web-api --no-audit --no-fund`（出现两次，`check` 与 `deploy` 各一次，**两处都要改**）
- `npm run build --prefix functions` → `npm run build --prefix code/web-api`

- [ ] **Step 4: 验证后端能独立构建**

Run:
```bash
npm install --prefix code/web-api --no-audit --no-fund && npm run build --prefix code/web-api
```
Expected: `tsc` 成功，`code/web-api/lib/` 产出 js。

- [ ] **Step 5: 验证 firebase 配置能被解析**

Run:
```bash
npx firebase deploy --only functions --project poetry-500709 --dry-run 2>&1 | tail -5 || \
  python3 -c "import json;print('functions.source =',json.load(open('firebase.json'))['functions']['source'])"
```
Expected: 若 `--dry-run` 不被支持，退回打印配置，确认为 `code/web-api`。**本步不实际部署。**

- [ ] **Step 6: 提交**

```bash
git add -A
git commit -m "refactor: move Firebase backend to code/web-api"
```

---

### Task 4: 移动小程序到 code/miniprogram

**Files:**
- Move: `miniprogram/` → `code/miniprogram/`
- Modify: `code/miniprogram/config/index.ts`（Taro alias，第二次改）
- Modify: `.github/workflows/deploy.yml`（`paths-ignore` 两处）

**Interfaces:**
- Consumes: Task 1 的 `code/shared/core`。

- [ ] **Step 1: 移动目录**

```bash
git mv miniprogram code/miniprogram
```

- [ ] **Step 2: 改 Taro 别名（现在 '..','..' 走到 code/，不再是仓库根）**

`code/miniprogram/config/index.ts`：

```ts
'@poetry/core': path.resolve(__dirname, '..', '..', 'shared', 'core', 'src', 'index.ts'),
```

- [ ] **Step 3: 改 CI 的 paths-ignore（`push` 与 `pull_request` 各一份，两份都要改）**

`'miniprogram/**'` → `'code/miniprogram/**'`

- [ ] **Step 4: 验证 Taro 能真实打包（这是唯一能证明别名没写错的方式）**

Run:
```bash
npm install --prefix code/miniprogram --no-audit --no-fund
npm run build:weapp --prefix code/miniprogram
```
Expected: 打包成功，`code/miniprogram/dist/` 产出。若 `@poetry/core` 解析失败会在此处炸出来。

- [ ] **Step 5: 确认打包产物里分享标志位仍在（回归检查）**

Run:
```bash
grep -c "enableShareAppMessage=!0" code/miniprogram/dist/pages/index/index.js
```
Expected: `1`。（2026-07-21 曾因这个标志位没被写入导致线上转发失效，见 `CLAUDE.md`。）

- [ ] **Step 6: 提交**

```bash
git add -A
git commit -m "refactor: move WeChat Mini Program to code/miniprogram"
```

---

### Task 5: 移动 CloudBase 后端到 code/miniprogram-api

**Files:**
- Move: `cloudbase/` → `code/miniprogram-api/`
- Modify: `cloudbaserc.json`（`functionRoot`）
- Modify: `package.json`（`build:kb`）
- Modify: `.github/workflows/deploy.yml`（`paths-ignore` 两处）

- [ ] **Step 1: 移动目录**

```bash
git mv cloudbase code/miniprogram-api
```

- [ ] **Step 2: 改 cloudbaserc.json**

```json
"functionRoot": "code/miniprogram-api/functions",
```

- [ ] **Step 3: 改 package.json 的 build:kb**

```json
"build:kb": "tsx code/miniprogram-api/scripts/buildKbFiles.ts",
```

- [ ] **Step 4: 改 CI 的 paths-ignore（两份都要改）**

`'cloudbase/**'` → `'code/miniprogram-api/**'`

- [ ] **Step 5: 验证云函数与解析测试仍可运行**

Run:
```bash
node code/miniprogram-api/scripts/testRagParse.js
node -e "require('./code/miniprogram-api/functions/rag-retrieve/index.js'); console.log('rag-retrieve loads OK')"
node -e "require('./code/miniprogram-api/functions/battle-retrieve/index.js'); console.log('battle-retrieve loads OK')"
```
Expected: 解析测试通过；两个 require 都不报 `Cannot find module`。

- [ ] **Step 6: 确认 tcb 配置里声明的函数目录真实存在**

Run:
```bash
python3 -c "
import json,os
c=json.load(open('cloudbaserc.json')); root=c['functionRoot']
missing=[f['name'] for f in c['functions'] if not os.path.isdir(os.path.join(root,f['name']))]
print('functionRoot =',root)
print('MISSING:',missing) if missing else print('全部 %d 个函数目录存在 ✓'%len(c['functions']))
"
```
Expected: `全部 7 个函数目录存在 ✓`。

- [ ] **Step 7: 提交**

```bash
git add -A
git commit -m "refactor: move CloudBase backend to code/miniprogram-api"
```

---

### Task 6: 更新文档并做全量验证

**Files:**
- Modify: `CLAUDE.md`（Repo layout 一节 + 全文里的旧路径）
- Modify: `docs/README.md`、`docs/test/strategy.md`、`docs/DATA-INVENTORY.md`（旧路径引用）
- Modify: `README.md`（旧路径引用）

- [ ] **Step 1: 更新 CLAUDE.md 的 Repo layout**

````markdown
## Repo layout

```
code/
  web/src/          Web SPA source (Firebase + CloudBase flavors share it)
  web-api/          Firebase backend — the /api/* proxy
  miniprogram/      WeChat Mini Program (Taro) — 诗人大比拼
  miniprogram-api/  Tencent CloudBase backend — battle-* and rag-retrieve
  shared/core/      @poetry/core — the rhythm engine, shared by all three
docs/               all documentation — start at docs/README.md
archive/            superseded material, kept for history only
assets/             marketing artifacts for the published mini program
```

`index.html`, `vite.config.ts` and the build output `dist/` stay at the repo
root: Vite's root never moved, which is what keeps `firebase.json`'s
`hosting.public` untouched.
````

- [ ] **Step 2: 全仓库替换活文档里的旧路径**

只改活文档（`README.md`、`CLAUDE.md`、`docs/README.md`、`docs/test/strategy.md`、
`docs/DATA-INVENTORY.md`、`docs/deployment/*.md`、`docs/release/*.md`）。
**`docs/design/`、`docs/plans/`、`archive/` 一律不动** —— 历史记录，同 PR1 的约定。

Run（先看会改哪些，不直接改）：
```bash
grep -rIn --exclude-dir=node_modules --exclude-dir=.git --exclude-dir=dist \
  --exclude-dir=design --exclude-dir=plans --exclude-dir=archive \
  -E '(^|[^/a-z-])(packages/core|src/services|src/components|functions/src|cloudbase/(functions|scripts)|miniprogram/(src|config))' \
  README.md CLAUDE.md docs/
```
逐条按下表替换：

| 旧 | 新 |
|---|---|
| `packages/core/` | `code/shared/core/` |
| `src/services/`、`src/components/` | `code/web/src/services/`、`code/web/src/components/` |
| `functions/src/` | `code/web-api/src/` |
| `cloudbase/functions/`、`cloudbase/scripts/` | `code/miniprogram-api/functions/`、`code/miniprogram-api/scripts/` |
| `miniprogram/src/`、`miniprogram/config/` | `code/miniprogram/src/`、`code/miniprogram/config/` |

- [ ] **Step 3: 确认旧目录已彻底不存在**

Run:
```bash
ls -d src functions packages cloudbase miniprogram 2>&1
```
Expected: 五行全是 `No such file or directory`。

- [ ] **Step 4: 全量构建验证（三个 flavor 全部走一遍）**

Run:
```bash
npm run check && npm run build && \
npm run build --prefix code/web-api && \
npm run build:weapp --prefix code/miniprogram && \
node code/miniprogram-api/scripts/testRagParse.js
```
Expected: 全部成功。**这是本 PR 的总验收。**

- [ ] **Step 5: 确认 git 历史没断**

Run:
```bash
git log --follow --oneline code/shared/core/src/rhythmEngine.ts | tail -2
```
Expected: 能看到移动前的老提交（证明全程用的是 `git mv`）。

- [ ] **Step 6: 提交**

```bash
git add -A
git commit -m "docs: update paths for the code/ reorganization"
```

- [ ] **Step 7: 知会用户两件本机事项，再决定是否 push**

告知：
1. 微信开发者工具需要重新打开 `code/miniprogram/`（DevTools 的项目路径记在它自己那边）。
2. push 会触发 Firebase 部署（本 PR 改了 `firebase.json` 与 workflow，必然不在 `paths-ignore` 内）。

**由用户决定何时 push。**

---

## 完工判据

- [ ] `ls -d src functions packages cloudbase miniprogram` 五个全部不存在。
- [ ] `npm run check` 通过。
- [ ] `npm run build`（Web）成功，`dist/` 产出正常。
- [ ] `npm run build --prefix code/web-api` 成功。
- [ ] `npm run build:weapp --prefix code/miniprogram` 成功，且产物里 `enableShareAppMessage=!0` 仍在。
- [ ] `node code/miniprogram-api/scripts/testRagParse.js` 通过。
- [ ] `cloudbaserc.json` 声明的 7 个函数目录全部存在。
- [ ] `git log --follow code/shared/core/src/rhythmEngine.ts` 能看到移动前历史。
- [ ] `docs/design/`、`docs/plans/`、`archive/` 未被改动。
