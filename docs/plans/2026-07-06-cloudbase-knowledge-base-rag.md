# CloudBase 知识库 RAG Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让 CloudBase/混元 形态的 `retrieveSimilar()` 从恒 `[]` 变为真实检索 —— 经 `rag-retrieve` 云函数中继调用 CloudBase 知识库（`POST /v1/knowledge/search`），使混元-vs-Gemini 对比两侧都有 RAG 参照。

**Architecture:** 浏览器 `hunyuanService.retrieveSimilar` → `callFunction('rag-retrieve')` → 云函数持管理端 API Key 调网关 `/v1/knowledge/search`（`collectionView` = 知识库名）→ chunk 按 `## 标题 · 作者（朝代）` 契约解析回 `PoemReference[]`。语料由 `cloudbase/scripts/buildKbFiles.ts` 从 chinese-poetry 生成 `.md`，控制台一次性上传。设计规格：`docs/superpowers/specs/2026-07-06-cloudbase-knowledge-base-rag-design.md`。

**Tech Stack:** tsx 脚本（opencc-js 繁→简）、CloudBase 云函数（纯 CJS、Node18 全局 fetch、零依赖）、@cloudbase/js-sdk `callFunction`、tcb CLI 部署。

## Global Constraints

- 环境：`poetry-d1gtn4dqt7cf6c57b`（个人版，ap-shanghai）；知识库名：`poetry-corpus`。
- **管理端 API Key 绝不进入仓库/前端 bundle**：真实值只存在于 gitignored `.env`（`KB_API_KEY`/`KB_NAME`），经 cloudbaserc 的 `{{env.*}}` 模板在部署时注入函数环境变量。探针用的 key 在 `/private/tmp/claude-501/-Users-sheng-Developer-Poetry/3cc727c7-06b5-47df-8271-e8f0474578a3/scratchpad/apikey-rag.txt`。
- UI 文案、注释、文档一律中文；提交信息沿用仓库风格（`feat:`/`docs:` 等）。
- 严格 TS（`verbatimModuleSyntax`：类型用 `import type`；`noUnusedLocals`）；oxlint 必须干净；收尾跑 `npm run check`。
- `hunyuanService` 必须保持 `AiProvider` 接口签名（`retrieveSimilar(text: string, topK?: number): Promise<PoemReference[]>`），失败一律返回 `[]` 不抛错。
- `PoemReference`（`@poetry/core`）：`{ text, title, author, dynasty, source: string; distance?: number }`。
- 云函数无调用方鉴权（设计已确认；uid 校验小程序阶段加回）。
- 网关错误可能以 HTTP 200 + `code` 字段返回（实测 `INVALID_PARAMETER` 即如此）——判错要同时看 HTTP 状态与 `code`。

---

### Task 1: 语料构建脚本 `buildKbFiles.ts`

**Files:**
- Create: `cloudbase/scripts/buildKbFiles.ts`
- Modify: `package.json`（scripts + devDependencies）
- Modify: `.gitignore`（忽略 `cloudbase/kb/` 产物目录）

**Interfaces:**
- Produces: `cloudbase/kb/唐诗三百首.md`、`cloudbase/kb/宋词三百首.md`，每首诗一个小节，格式契约（Task 4 的解析端依赖它）：
  ```markdown
  ## 静夜思 · 李白（唐）

  床前明月光，疑是地上霜。
  举头望明月，低头思故乡。
  ```

- [ ] **Step 1: 安装 opencc-js 到根 devDependencies**

```bash
npm install -D opencc-js@^1.0.5
```

（自带 .d.ts，无需 @types。数据源、繁简转换与 `functions/src/ingest.ts` 完全一致。）

- [ ] **Step 2: 写脚本**

`cloudbase/scripts/buildKbFiles.ts`：

```ts
import { mkdir, writeFile } from 'node:fs/promises';
import * as OpenCC from 'opencc-js';

// 生成知识库上传文件：与 functions/src/ingest.ts 同源同转换（chinese-poetry + 繁→简），
// 每首诗一个 "## 标题 · 作者（朝代）" 小节 —— 该标题行是 rag-retrieve 解析回
// PoemReference 的契约，改动格式必须同步改 cloudbase/functions/rag-retrieve/index.js。
const SOURCES = [
  {
    name: '唐诗三百首',
    dynasty: '唐',
    url: 'https://raw.githubusercontent.com/chinese-poetry/chinese-poetry/master/%E5%85%A8%E5%94%90%E8%AF%97/%E5%94%90%E8%AF%97%E4%B8%89%E7%99%BE%E9%A6%96.json',
  },
  {
    name: '宋词三百首',
    dynasty: '宋',
    url: 'https://raw.githubusercontent.com/chinese-poetry/chinese-poetry/master/%E5%AE%8B%E8%AF%8D/%E5%AE%8B%E8%AF%8D%E4%B8%89%E7%99%BE%E9%A6%96.json',
  },
];

interface PoemEntry {
  author?: string;
  title?: string;
  rhythmic?: string;
  paragraphs?: string[];
}

const OUT_DIR = new URL('../kb/', import.meta.url);

async function main(): Promise<void> {
  const toSimplified = OpenCC.Converter({ from: 't', to: 'cn' });
  await mkdir(OUT_DIR, { recursive: true });
  for (const src of SOURCES) {
    const res = await fetch(src.url);
    if (!res.ok) throw new Error(`下载失败 ${src.name}: HTTP ${res.status}`);
    const poems = (await res.json()) as PoemEntry[];
    const sections: string[] = [];
    for (const poem of poems) {
      const title = toSimplified(poem.title || poem.rhythmic || '无题').trim();
      const author = toSimplified(poem.author || '佚名').trim();
      const body = (poem.paragraphs ?? [])
        .map((p) => toSimplified(p).trim())
        .filter((p) => p.length >= 4)
        .join('\n');
      if (!body) continue;
      sections.push(`## ${title} · ${author}（${src.dynasty}）\n\n${body}\n`);
    }
    await writeFile(new URL(`${src.name}.md`, OUT_DIR), `# ${src.name}\n\n${sections.join('\n')}`);
    console.log(`${src.name}: ${sections.length} 首 → cloudbase/kb/${src.name}.md`);
  }
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
```

- [ ] **Step 3: 挂 npm script、gitignore 产物**

`package.json` scripts 增加（放在 `"build:cloudbase"` 之后）：

```json
"build:kb": "tsx cloudbase/scripts/buildKbFiles.ts",
```

`.gitignore` 增加一行：

```
cloudbase/kb/
```

- [ ] **Step 4: 运行并验证产物**

```bash
npm run build:kb
grep -c '^## ' cloudbase/kb/唐诗三百首.md cloudbase/kb/宋词三百首.md
head -8 cloudbase/kb/唐诗三百首.md
git check-ignore cloudbase/kb/唐诗三百首.md
```

期望：两文件各约 300 个小节（±20）；head 显示 `# 唐诗三百首` + 首个 `## 标题 · 作者（唐）` 小节且为简体；check-ignore 输出该路径（已忽略）。

- [ ] **Step 5: lint + typecheck + commit**

```bash
npm run lint && npm run typecheck
git add package.json package-lock.json .gitignore cloudbase/scripts/buildKbFiles.ts
git commit -m "feat: 知识库语料构建脚本（build:kb，一诗一节 md）"
```

---

### Task 2:【人工 · Sheng】控制台建库并上传语料

**不可自动化的检查点** —— 执行者到此暂停，请 Sheng 完成（约 5 分钟）：

- [ ] 1. 打开 AI+ 平台 https://tcb.cloud.tencent.com/dev ，选环境 `poetry-d1gtn4dqt7cf6c57b`，创建知识库，**名称必须是 `poetry-corpus`**（该名称即 API 的 `collectionView` 值）。
- [ ] 2. 上传 `cloudbase/kb/` 下两个 `.md` 文件；若上传时有分段（chunk）配置，选"按标题/小节分段"；等待解析完成。
- [ ] 3. 用控制台的"测试查询"（若有）搜"思乡"，确认返回的 chunk 大致是一首诗一段（标题行 + 诗句）。
- [ ] 4. 在 AI 开发工具页确认知识库 embedding/检索计费落在哪个资源桶，把结论告诉执行者（写入 Task 6 文档）。

完成后回复执行者继续 Task 3。

---

### Task 3: 检索 schema 现场探明 + 记录

**Files:**
- Modify: `DEPLOY-CLOUDBASE.md`（新增"知识库 RAG"节的 API 结构小节）
- Modify: `.env`（gitignored，追加 `KB_API_KEY`/`KB_NAME`）
- 探针脚本放 scratchpad（不入库）

**Interfaces:**
- Consumes: Task 2 建好的 `poetry-corpus`；admin key `apikey-rag.txt`（路径见 Global Constraints）。
- Produces: DEPLOY-CLOUDBASE.md 里冻结的请求/响应 JSON 结构 —— Task 4 的 `index.js` 以它为准。

- [ ] **Step 1: 配好本地 `.env`（gitignored）**

```bash
grep -q '^KB_NAME=' .env 2>/dev/null || cat >> .env << EOF
KB_NAME=poetry-corpus
KB_API_KEY=$(cat "/private/tmp/claude-501/-Users-sheng-Developer-Poetry/3cc727c7-06b5-47df-8271-e8f0474578a3/scratchpad/apikey-rag.txt")
EOF
git check-ignore .env && echo OK-ignored
```

期望：`OK-ignored`。**若 check-ignore 失败，立即停止并修 .gitignore。**

- [ ] **Step 2: 探针脚本**

写 `/private/tmp/claude-501/-Users-sheng-Developer-Poetry/3cc727c7-06b5-47df-8271-e8f0474578a3/scratchpad/probe_kb_search.py`：

```python
#!/usr/bin/env python3
"""对真实 poetry-corpus 探明 /v1/knowledge/search 的请求与响应结构。"""
import json, ssl, urllib.request

ENV = "poetry-d1gtn4dqt7cf6c57b"
KEY = open("/private/tmp/claude-501/-Users-sheng-Developer-Poetry/3cc727c7-06b5-47df-8271-e8f0474578a3/scratchpad/apikey-rag.txt").read().strip()
CTX = ssl.create_default_context(); CTX.check_hostname = False; CTX.verify_mode = ssl.CERT_NONE

def search(body):
    req = urllib.request.Request(
        f"https://{ENV}.api.tcloudbasegateway.com/v1/knowledge/search",
        data=json.dumps(body, ensure_ascii=False).encode(),
        headers={"Content-Type": "application/json", "Authorization": f"Bearer {KEY}"},
        method="POST")
    try:
        with urllib.request.urlopen(req, context=CTX, timeout=30) as r:
            return r.status, r.read().decode()
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode()

# 依次尝试：TCVDB 形（search 对象）→ 扁平形；观察哪个返回 chunk
for body in (
    {"collectionView": "poetry-corpus", "search": {"content": "秋夜思乡", "limit": 3}},
    {"collectionView": "poetry-corpus", "content": "秋夜思乡", "limit": 3},
    {"collectionView": "poetry-corpus", "query": "秋夜思乡", "topK": 3},
):
    s, r = search(body)
    print(json.dumps(body, ensure_ascii=False)[:80], "->", s, r[:1500], "\n")
```

- [ ] **Step 3: 运行并冻结结构**

```bash
python3 "/private/tmp/claude-501/-Users-sheng-Developer-Poetry/3cc727c7-06b5-47df-8271-e8f0474578a3/scratchpad/probe_kb_search.py"
```

期望：至少一个请求形返回含诗句 chunk 的成功响应。若三个形都报参数错，按错误信息中的字段名提示迭代请求体（错误信息是渐进式的，见 Global Constraints 最后一条），直到拿到成功响应。记录：① 成功的请求 JSON；② 响应中 chunk 数组的路径与单个 chunk 的完整字段（文本、文件名、相似度分数各在哪个字段）。

- [ ] **Step 4: 写入 DEPLOY-CLOUDBASE.md**

在 `## 维护注意` 之前插入新节（实际 JSON 以 Step 3 观察值为准，成功请求与真实响应各贴一份、响应可截断到一个 chunk）：

```markdown
## 知识库 RAG（rag-retrieve 中继）

CloudBase 侧检索走 **知识库**（AI+ 平台托管 RAG，底层腾讯向量库 TCVDB）。
知识库 `poetry-corpus`，语料由 `npm run build:kb` 生成（一诗一节 md，标题行
`## 标题 · 作者（朝代）` 是 chunk 解析契约），控制台一次性上传。

**为什么经云函数中继**：`knowledge` 资源对客户端（含注册用户）一律
`ACTION_FORBIDDEN`，仅管理端 API Key 可调 —— 与 `ai` 资源（注册用户放行）不同。
密钥经函数环境变量注入（cloudbaserc 的 `{{env.*}}` 读 gitignored `.env`），绝不入库。

### 已探明的 API 结构（2026-07-06 实测）

请求 `POST https://{env}.api.tcloudbasegateway.com/v1/knowledge/search`：

（贴 Step 3 成功请求 JSON）

响应（截取一个 chunk）：

（贴 Step 3 真实响应 JSON）
```

- [ ] **Step 5: Commit**

```bash
git add DEPLOY-CLOUDBASE.md
git commit -m "docs: 知识库 search API 实测结构（rag-retrieve 依据）"
```

---

### Task 4: `rag-retrieve` 云函数 + 部署

**Files:**
- Create: `cloudbase/functions/rag-retrieve/index.js`
- Create: `cloudbase/functions/rag-retrieve/package.json`
- Create: `cloudbase/scripts/testRagParse.js`（解析契约的本地断言，随 `npm run test` 不跑、手动跑）
- Modify: `cloudbaserc.json`

**Interfaces:**
- Consumes: Task 3 冻结在 DEPLOY-CLOUDBASE.md 的请求/响应结构；`.env` 的 `KB_API_KEY`/`KB_NAME`。
- Produces: 云函数 `rag-retrieve`，入参 `{ text: string, topK?: number }`，返回 `{ results: PoemReference[] }`（失败恒 `{ results: [] }`）。Task 5 客户端依赖此签名与函数名。

- [ ] **Step 1: 写函数**

`cloudbase/functions/rag-retrieve/index.js`（**先对照 DEPLOY-CLOUDBASE.md 的实测结构**，若与下面代码中标注 `【实测对齐】` 的两处不符，以实测为准修改）：

```js
// 知识库检索中继：knowledge 资源对客户端一律 ACTION_FORBIDDEN（与 ai 资源不同），
// 由本函数持管理端 API Key 代查。KB_API_KEY/KB_NAME 来自函数环境变量
// （cloudbaserc {{env.*}} ← gitignored .env），绝不入仓库。
// 无调用方鉴权：站点访客本就全员 poetry-app 登录态，uid 校验留待小程序阶段。
const ENV_ID = process.env.TCB_ENV || process.env.SCF_NAMESPACE;

// "## 静夜思 · 李白（唐）\n\n床前明月光，……" → PoemReference（契约见 buildKbFiles.ts）
function parseChunk(raw, source) {
  const text = String(raw || '').trim();
  const m = text.match(/^#{1,6}\s*(.+?)\s*·\s*(.+?)（(.+?)）\s*\n+([\s\S]+)$/);
  if (!m) {
    return { text: text.replace(/\s+/g, '').slice(0, 200), title: '', author: '', dynasty: '', source };
  }
  return {
    text: m[4].replace(/\s+/g, '').slice(0, 200),
    title: m[1],
    author: m[2],
    dynasty: m[3],
    source,
  };
}
exports._parseChunk = parseChunk; // 仅供 cloudbase/scripts/testRagParse.js 断言

exports.main = async (event) => {
  const b = event || {};
  const text = typeof b.text === 'string' ? b.text.trim().slice(0, 2000) : '';
  const topKRaw = Number(b.topK);
  const limit = Number.isFinite(topKRaw) ? Math.min(Math.max(1, topKRaw), 10) : 5;
  if (!text) return { results: [] };
  try {
    const res = await fetch(`https://${ENV_ID}.api.tcloudbasegateway.com/v1/knowledge/search`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${process.env.KB_API_KEY}`,
      },
      // 【实测对齐①】请求体以 DEPLOY-CLOUDBASE.md 实测结构为准
      body: JSON.stringify({
        collectionView: process.env.KB_NAME,
        search: { content: text, limit },
      }),
    });
    const data = await res.json();
    // 网关可能 HTTP 200 + code 字段报错，两者都要判
    if (!res.ok || data.code) {
      console.error('knowledge search 失败:', res.status, JSON.stringify(data).slice(0, 500));
      return { results: [] };
    }
    // 【实测对齐②】chunk 数组路径与字段名以 DEPLOY-CLOUDBASE.md 实测结构为准
    const docs = (data.data && data.data.documents) || data.documents || [];
    const results = docs.slice(0, limit).map((d) => {
      const fileName = (d.documentSet && d.documentSet.documentSetName) || d.documentSetName || '';
      const ref = parseChunk((d.data && d.data.text) || d.text || '', fileName.replace(/\.md$/, ''));
      const score = Number(d.score);
      if (Number.isFinite(score)) ref.distance = 1 - score; // 相似度→距离，与 Gemini 侧 COSINE 距离同向
      return ref;
    });
    return { results };
  } catch (err) {
    console.error('rag-retrieve 异常:', err);
    return { results: [] };
  }
};
```

`cloudbase/functions/rag-retrieve/package.json`（零依赖，Node18 全局 fetch）：

```json
{
  "name": "rag-retrieve",
  "version": "1.0.0",
  "main": "index.js"
}
```

**若冒烟测试报 `fetch is not defined`**（SCF Node18 运行时理论上自带，万一没有）：runtime 保持 `Nodejs18.15`，用如下零依赖 `postJson` 替换 `fetch` 调用（`postJson(url, headers, bodyObj)` 返回 `{ ok, status, json }`，调用处相应改写）：

```js
const { request } = require('node:https');
function postJson(url, headers, bodyObj) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify(bodyObj);
    const req = request(url, { method: 'POST', headers: { ...headers, 'Content-Length': Buffer.byteLength(body) } }, (res) => {
      let raw = '';
      res.on('data', (c) => (raw += c));
      res.on('end', () => resolve({ ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode, json: () => JSON.parse(raw) }));
    });
    req.on('error', reject);
    req.end(body);
  });
}
```

- [ ] **Step 2: 解析契约断言**

`cloudbase/scripts/testRagParse.js`（console-assert 风格，与 testEngine.ts 一致；CJS 便于直接 require 函数代码）：

```js
const { _parseChunk } = require('../functions/rag-retrieve/index.js');

function assertEq(actual, expected, label) {
  if (actual !== expected) throw new Error(`${label}: 期望 ${expected}，得到 ${actual}`);
}

const r1 = _parseChunk('## 静夜思 · 李白（唐）\n\n床前明月光，疑是地上霜。\n举头望明月，低头思故乡。', '唐诗三百首');
assertEq(r1.title, '静夜思', 'title');
assertEq(r1.author, '李白', 'author');
assertEq(r1.dynasty, '唐', 'dynasty');
assertEq(r1.source, '唐诗三百首', 'source');
assertEq(r1.text, '床前明月光，疑是地上霜。举头望明月，低头思故乡。', 'text 合并去空白');

const r2 = _parseChunk('无标题行的裸文本。', '宋词三百首');
assertEq(r2.title, '', '无标题行时 title 空');
assertEq(r2.text, '无标题行的裸文本。', '无标题行时整段为 text');

const r3 = _parseChunk('', '唐诗三百首');
assertEq(r3.text, '', '空 chunk 不炸');

console.log('✓ testRagParse 全部通过');
```

运行：

```bash
node cloudbase/scripts/testRagParse.js
```

期望：`✓ testRagParse 全部通过`。（注意：`require` index.js 时顶层只读 env，不发请求 —— 保持这一点，别把请求逻辑挪到模块顶层。）

- [ ] **Step 3: cloudbaserc 声明**

`cloudbaserc.json` 的 `functions` 数组追加：

```json
{
  "name": "rag-retrieve",
  "runtime": "Nodejs18.15",
  "memorySize": 128,
  "timeout": 10,
  "handler": "index.main",
  "installDependency": false,
  "envVariables": {
    "KB_API_KEY": "{{env.KB_API_KEY}}",
    "KB_NAME": "{{env.KB_NAME}}"
  }
}
```

- [ ] **Step 4: 部署并验证环境变量注入**

```bash
tcb fn deploy rag-retrieve -e poetry-d1gtn4dqt7cf6c57b --force
tcb fn detail rag-retrieve -e poetry-d1gtn4dqt7cf6c57b | grep -A 4 -i "环境变量\|env"
```

期望：detail 显示 `KB_NAME=poetry-corpus`、`KB_API_KEY=eyJ...`（真实值）。**若显示字面量 `{{env.KB_API_KEY}}`**，说明 CLI 未读 `.env` —— 改用 `--mode` 显式指定（`.env` 重命名为 `.env.kb` 后 `tcb fn deploy rag-retrieve -e poetry-d1gtn4dqt7cf6c57b --force --mode kb`），仍不行则在控制台"函数配置→环境变量"手工设两个值，并把结论记入 DEPLOY-CLOUDBASE.md 排障节（Task 6）。

- [ ] **Step 5: 冒烟测试**

```bash
tcb fn invoke rag-retrieve -e poetry-d1gtn4dqt7cf6c57b --params '{"text":"秋夜思乡","topK":3}'
tcb fn invoke rag-retrieve -e poetry-d1gtn4dqt7cf6c57b --params '{"text":""}'
```

期望：第一条返回 `results` 数组、3 个元素、`title/author/dynasty/text/source` 齐全且为简体诗句；第二条返回 `{"results":[]}`。若第一条为空数组，`tcb fn log rag-retrieve -e poetry-d1gtn4dqt7cf6c57b` 查 console.error 输出定位（多半是【实测对齐】两处与真实结构不符）。

失败路径验证（不抛错契约）：在 `.env` 里把 `KB_NAME` 临时改为 `poetry-corpus-wrong` → 重跑 Step 4 部署 → invoke 第一条命令，期望 `{"results":[]}`（函数不抛错，`fn log` 里有 `KnowledgeSet_not_exist`）→ 改回 `poetry-corpus` 再部署一次并复跑冒烟确认恢复。

- [ ] **Step 6: Commit**

```bash
git add cloudbase/functions/rag-retrieve/ cloudbase/scripts/testRagParse.js cloudbaserc.json
git commit -m "feat: rag-retrieve 云函数（知识库检索中继）"
```

---

### Task 5: 客户端接通 `retrieveSimilar`

**Files:**
- Modify: `src/services/hunyuanService.ts`（替换 `retrieveSimilar` stub）

**Interfaces:**
- Consumes: Task 4 的云函数 `rag-retrieve`（`{ text, topK }` → `{ results: PoemReference[] }`）；本文件既有的 `getApp()`。
- Produces: `AiProvider` 签名不变 —— agenticLoop / GenerationPanel 无需改动。

- [ ] **Step 1: 替换 stub**

`src/services/hunyuanService.ts` 中删除现有 `retrieveSimilar`（含其上方"RAG 延后"注释），替换为：

```ts
/** RAG：经 rag-retrieve 云函数检索知识库（详见 DEPLOY-CLOUDBASE.md）。尽力而为，失败回退无参照生成。 */
export async function retrieveSimilar(text: string, topK = 5): Promise<PoemReference[]> {
  try {
    const app = await getApp();
    const res = await app.callFunction({
      name: 'rag-retrieve',
      data: { text: text.slice(0, 2000), topK },
    });
    const results = (res.result as { results?: PoemReference[] } | undefined)?.results;
    return Array.isArray(results) ? results : [];
  } catch {
    return [];
  }
}
```

- [ ] **Step 2: 全量检查**

```bash
npm run check
```

期望：lint（仅 miniprogram 既有 2 条 warning）、typecheck、引擎测试全过。

- [ ] **Step 3: 构建 + 部署静态站**

```bash
npm run build:cloudbase
tcb hosting deploy dist / -e poetry-d1gtn4dqt7cf6c57b
```

- [ ] **Step 4: Commit**

```bash
git add src/services/hunyuanService.ts
git commit -m "feat: 混元形态 retrieveSimilar 接通 rag-retrieve（知识库 RAG）"
```

---

### Task 6: 文档 + 知识沉淀 + 人工 E2E

**Files:**
- Modify: `DEPLOY-CLOUDBASE.md`（补全知识库节 + 删除旧表述 + 排障 + 对比协议注记）
- Modify: `CLAUDE.md`（§5 CloudBase flavor 的 RAG 描述）
- Modify: memory（执行者为主会话时才做；子代理跳过 memory 步骤，由主会话收尾补）

**Interfaces:**
- Consumes: Task 2 的计费桶结论、Task 3 的实测结构（已在文档）、Task 4 部署经验。

- [ ] **Step 1: DEPLOY-CLOUDBASE.md 收尾**

1. 顶部"这是什么"节：删除"本形态 RAG 有意返回空（CloudBase 侧无向量检索），生成走无参照路径；"，改为"RAG 经 `rag-retrieve` 云函数走知识库（见下文"知识库 RAG"节）；"。
2. "知识库 RAG"节补全（接 Task 3 已写的 API 结构小节之后）：

```markdown
### 一次性建库步骤

1. `npm run build:kb` 生成 `cloudbase/kb/*.md`（gitignored，产物可随时重生成）。
2. AI+ 平台（tcb.cloud.tencent.com/dev）创建知识库 `poetry-corpus`，上传两个 md，等解析完成。
3. `tcb env apikey create <名字> -e $E --json` 创建管理端 API Key，连同 `KB_NAME=poetry-corpus`
   写入 gitignored `.env`（供 cloudbaserc `{{env.*}}` 部署注入）。
4. `tcb fn deploy rag-retrieve -e $E --force`，`tcb fn detail` 确认环境变量为真实值。

计费：（填 Task 2 第 4 步 Sheng 确认的资源桶结论）
```

3. "排障"节追加（沿用现有编号续排）：

```markdown
8. **rag-retrieve 返回空 results** → `tcb fn log rag-retrieve` 看 console.error：
   `ACTION_FORBIDDEN`=API Key 失效/被删；`KnowledgeSet_not_exist`=KB_NAME 与知识库名不符；
   环境变量是字面量 `{{env.KB_API_KEY}}`=部署时 CLI 没读到 .env（见知识库 RAG 节）。
   客户端对空 results 静默回退无参照生成 —— 页面不报错，只是没有"参考诗句"。
9. **知识库检索客户端直连 403** → 属预期：`knowledge` 资源对客户端（含注册用户）
   一律默认拒绝，必须走云函数中继。
```

4. "对比评测协议"开头加一句：

```markdown
> 注：两侧 RAG 检索源不同（Gemini=gemini-embedding-001+Firestore，混元=知识库/腾讯
> 向量库），参照句不会相同 —— 本对比是"技术栈 vs 技术栈"，而非纯模型对比。
```

- [ ] **Step 2: CLAUDE.md §5 更新**

把 "RAG intentionally returns `[]` on this flavor." 替换为：

```markdown
RAG on this flavor goes through the `rag-retrieve` cloud function (CloudBase 知识库
`poetry-corpus`, admin-API-key relay — the `knowledge` resource denies ALL client
callers; corpus files come from `npm run build:kb`, chunk-heading format is the
parse contract). See DEPLOY-CLOUDBASE.md 知识库 RAG.
```

- [ ] **Step 3: lint + commit**

```bash
npm run lint
git add DEPLOY-CLOUDBASE.md CLAUDE.md
git commit -m "docs: 知识库 RAG 建库/排障/对比口径 + CLAUDE.md 同步"
```

- [ ] **Step 4:【人工 · Sheng】浏览器 E2E**

请 Sheng 在 https://poetry-d1gtn4dqt7cf6c57b-1305558252.tcloudbaseapp.com （CDN 缓存数分钟，可无痕模式）生成一首诗，确认：
1. GenerationPanel 出现"参考诗句"且是真实唐诗/宋词；
2. 生成流程照常完成、HITL 日志照常落库（`tcb db nosql execute` 查 poems 或控制台看）。

- [ ] **Step 5: memory 更新（仅主会话）**

新增 `cloudbase-knowledge-base.md`（type: reference）：平台事实（search-only HTTP API、`collectionView` 字段、knowledge 资源拒绝一切客户端、TCVDB 底层、md 上传 ≤10MB、chunk 契约模式、`{{env.*}}` 注入手法）；更新 `tencent-miniprogram-port.md`（知识库 spike 提前完成、rag-retrieve 无守卫待小程序加回）。

---

## 完成定义

- CloudBase 站点生成时出现真实"参考诗句"（Sheng E2E 确认）。
- `npm run check` 干净；仓库无任何管理端密钥。
- DEPLOY-CLOUDBASE.md/CLAUDE.md/memory 与实现一致；对比协议口径已注记。
