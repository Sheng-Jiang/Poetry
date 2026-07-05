# CloudBase 知识库 RAG 设计（混元形态补全检索）

日期：2026-07-06 ｜ 状态：已确认（Sheng 批准）

## 目标

CloudBase/混元 形态目前 `retrieveSimilar()` 恒返回 `[]`（无参照生成）。本设计用
**CloudBase 知识库**（AI+ 平台的托管 RAG 服务）补上检索，使混元-vs-Gemini 对比在
两侧都有 RAG 参照。同时刻意"吃透"知识库服务本身 —— Sheng 后续多个项目都会用到，
所以本次实现要沉淀可复用的接入知识（文档 + memory），而不仅是跑通。

对比口径的变化：Gemini 侧用 gemini-embedding-001 + Firestore findNearest，CloudBase
侧用知识库（腾讯向量库 + 腾讯 embedding），两侧检索到的参照句**不再相同** ——
对比从"模型 vs 模型"变为"技术栈 vs 技术栈"。这是选择知识库方案时已接受的取舍
（DEPLOY-CLOUDBASE.md 对比协议随之加注）。

## 探针已确认的平台事实（2026-07-06 实测，poetry 环境）

1. **检索 HTTP API：`POST /v1/knowledge/search`**（网关域名
   `{env}.api.tcloudbasegateway.com`）。请求体的知识库字段是 **`collectionView`**
   （知识库名称）；报错串 `SearchKnowledgeDocumentSet_KnowledgeSet_not_exist` 表明
   底层是腾讯云向量数据库（TCVDB）的知识集检索，其 `search` 对象
   （`content`/`limit`/`rerank`/…）有公开的 TCVDB 文档可参照。
2. **鉴权：仅管理端 API Key 可通过**。注册应用账号（`poetry-app` 登录态）调用返回
   `ACTION_FORBIDDEN` —— 与 `ai` 资源（注册用户默认放行）不同，`knowledge` 资源
   对客户端一律默认拒绝。⇒ 浏览器不能直连，必须经云函数中继，密钥留在服务端。
3. **HTTP API 只有检索**（知识库方法目录下仅 search 一个端点）。建库、传文档、
   分段配置都在 AI+ 控制台（tcb.cloud.tencent.com/dev）完成；支持 `.md`（≤10MB）、
   `.pdf`、`.docx` 等。
4. Web SDK（@cloudbase/js-sdk 3.6.2）只能通过 Agent 间接触达知识库，无裸检索方法
   —— 印证云函数中继是正确路径。
5. 未知项（探针无法回答，实现时确认）：`search` 对象的确切字段与响应 chunk 结构
   （建库后 5 分钟可探明）；知识库 embedding 计费落在哪个资源桶（控制台确认）。

## 架构

```
浏览器 (hunyuanService.retrieveSimilar)
  └─ callFunction('rag-retrieve', { text, topK })      ← 应用账号登录态，无额外鉴权
       └─ 云函数 rag-retrieve（CJS，同 hitl-log 形态）
            └─ POST {gateway}/v1/knowledge/search
               Authorization: Bearer $KB_API_KEY        ← 函数环境变量，绝不入库
               body: { collectionView: $KB_NAME, search: { content, limit, … } }
            └─ chunk → PoemReference 映射（解析 "## 标题 · 作者（朝代）" 头）
       ← { results: PoemReference[] }
  └─ 失败/超时 → []（尽力而为，回退无参照生成 —— 与 Gemini 侧同语义）
```

## 组件

### 1. 语料构建脚本 `cloudbase/scripts/buildKbFiles.ts`

- 数据源与 Firebase ingest 完全一致：chinese-poetry 仓库 raw JSON
  （唐诗三百首 + 宋词三百首），opencc-js 繁→简。
- 产出上传就绪的 `.md` 文件（每源一个，输出到 `cloudbase/kb/`，gitignore），
  每首诗一个 `##` 小节：

  ```markdown
  ## 静夜思 · 李白（唐）
  床前明月光，疑是地上霜。举头望明月，低头思故乡。
  ```

- **分段格式即契约**：诗很短，默认分段应保持一诗一 chunk；`##` 标题行让每个
  chunk 自描述，中继函数按 `标题 · 作者（朝代）` 解析回 `PoemReference` 的
  `title/author/dynasty`，正文为 `text`，`source` 取文件名对应的集名。
  解析失败时整段作为 `text`，其余字段留空 —— 不因格式漂移而丢参照。
- 以 `npm run build:kb`（tsx 直跑）执行，联网抓取，在操作者机器上运行一次。

### 2. 控制台操作（Sheng，一次性，约 5 分钟）

1. AI+ 平台创建知识库 `poetry-corpus`（名称即 `collectionView` 值）。
2. 上传生成的 `.md` 文件，等待解析完成；若上传界面有分段配置，按"标题分段/
   小节分段"选择，并在测试查询里验证 chunk 粒度约为一诗一段。
3. 确认知识库 embedding/检索的计费桶（AI 开发工具页），记入 DEPLOY-CLOUDBASE.md。

### 3. 云函数 `cloudbase/functions/rag-retrieve/`

- 与 `hitl-log` 同构：纯 CJS、`cloudbaserc.json` 声明、Nodejs18.15、128MB、
  timeout 10s、`installDependency`。
- 入参 `{ text: string, topK?: number }`（text 截断保护、topK 夹到 1–10 默认 5）；
  出参 `{ results: PoemReference[] }`；任何失败返回 `{ results: [] }` 并 console.error
  （客户端本就尽力而为，函数侧也不抛）。
- 网关调用：Node 18 全局 `fetch`，`Authorization: Bearer ${process.env.KB_API_KEY}`，
  `collectionView = process.env.KB_NAME`。**两个环境变量经控制台/CLI 配置，
  不写入 cloudbaserc.json / 仓库**（cloudbaserc 会被提交）。
- 实现首步是**结构发现**：对真实知识库跑一个探针脚本（scratchpad），冻结
  `search` 字段与响应 chunk 结构，写入 DEPLOY-CLOUDBASE.md 后再写正式代码。
- 无调用方鉴权（经确认刻意裸奔）：站点访客本就全部以 `poetry-app` 登录，守卫
  对真实用户无感知；应用凭据随 bundle 公开，守卫也拦不住有心人。**小程序阶段
  （真实微信登录）再加回 uid 校验** —— 到时守卫才有实义。花费护栏仍是预付资源包。

### 4. 客户端 `src/services/hunyuanService.ts`

- `retrieveSimilar(text, topK)` 从恒 `[]` 改为
  `app.callFunction({ name: 'rag-retrieve', data: { text, topK } })`，
  映射 `res.result.results`，非数组/异常一律返回 `[]`。
- 不改 UI、不改 agenticLoop：检索参照注入 prompt 与 GenerationPanel 展示走的是
  既有 aiProvider 分发路径，stub 变实后自然点亮。

### 5. 文档与知识沉淀

- **DEPLOY-CLOUDBASE.md**：新增"知识库 RAG"一节（控制台步骤、已探明的 API
  结构、计费桶、环境变量配置方式、排障：ACTION_FORBIDDEN=拿注册用户 token 调了
  knowledge 资源、KnowledgeSet_not_exist=collectionView 名不符等）；
  删除"本形态 RAG 有意返回空"表述；对比协议加"栈 vs 栈"口径注记。
- **CLAUDE.md §5**：RAG 描述更新（知识库 + rag-retrieve 中继）。
- **memory**：新增 `cloudbase-knowledge-base` 条目（平台事实 1–5 + chunk 契约
  模式），供后续项目复用；更新 `tencent-miniprogram-port`（Phase 2 的知识库
  spike 已提前完成、守卫延后项）。

## 测试

- `npm run check`（引擎测试不受影响；hunyuanService 改动过 tsc/oxlint）。
- 中继冒烟：`tcb fn invoke rag-retrieve --params '{"text":"秋夜思乡"}'` 期望
  非空 `results` 且字段完整。
- 浏览器 E2E：CloudBase 站点生成一次，确认 GenerationPanel 出现"参考诗句"，
  且 HITL 日志照常落库。
- 失败路径：临时改错 KB_NAME 调 invoke，期望 `{ results: [] }` 而非抛错。

## 明确不做（YAGNI / 延后）

- 调用方 uid 校验 —— 小程序阶段加回。
- 检索缓存、去重、rerank 调优 —— 先拿默认行为跑对比。
- Firebase 侧任何改动 —— 本设计零涉及 Gemini 路径。
- 知识库的增量更新流程 —— 语料固定，一次上传即冻结。
