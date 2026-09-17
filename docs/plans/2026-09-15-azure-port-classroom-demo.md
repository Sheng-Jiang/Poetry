# Azure 移植 —— 课堂演示版（实施计划）

> 状态：可依据 —— 本文件是 Azure flavor 的工作边界与验收判据，截止 2026-09-28 交付。

**背景**：本仓要移植出一个 Azure 版本，作为一门三天企业培训课《Azure AI 应用开发与云架构实战》的**贯穿演示应用**。六个课堂 Demo 全部在这一个应用上跑。
**交付日**：2026-09-28（课程首日）。**这不是产品化**，是让六个 Demo 在同一个应用上跑通。

---

## 0. 开工前先读这三样

1. 本仓 `CLAUDE.md` —— 尤其是 `packages/core` 的地位、`npm run check` 的完成判据、docs 的落位规则。
2. 课程侧的两份文档（在 `~/Developer/Course-kit/Azure-AI-三天精讲/`）：
   - `演示应用选型与移植方案_r0.3.0.md` —— 为什么选本仓、移植映射表、砍单顺序
   - `Demo指南_Azure_AI三天精讲_r0.2.0.docx` —— 六个 Demo 的逐步脚本，**验收判据以它为准**
3. `docs/DATA-INVENTORY.md` §2 —— 语料现状与知识库的读者关系。

---

## 1. 不许碰的东西

**生产环境。** 小程序「为你赋诗一首」已发布并在运行：

- Firebase 项目 `poetry-500709`（Hosting / Functions / Firestore）
- CloudBase 环境、五个 `battle-*` 云函数、`battle_poems` / `battle_rate_limits` 集合
- CloudBase 知识库 `poetry-corpus` —— `battle-retrieve` 是它**唯一**的读者，且检索是 fail-open，动它会让已发布的小程序**静默降级**而不报错

Azure 版是**并列的第四个 flavor**，不是替换。现有三个部署（Web / 小程序 / 其后端）的行为必须一字不变。

**`packages/core`。** 引擎是两个部署共享的正本，Azure flavor **不许 fork**。确实需要改就改正本，并保证 `npm run test` 全绿（`.claude/settings.json` 的 PostToolUse 钩子会在你碰 `rhythmEngine.ts` / `poemParser.ts` / `pingshui.ts` 时自动跑）。

**`packages/core/src/pingshui.ts`。** 16 万行生成数据：不整文件读取、不重新格式化、不手改。

**文档落位。** 新 spec → `docs/design/`，新 plan → `docs/plans/`。superpowers 技能默认写 `docs/superpowers/{specs,plans}/`，本仓不用那个路径，**要显式覆盖默认值**。`docs/design/` 与 `docs/plans/` 中的既有文件是历史记录，路径按当时的仓库结构写，不要去"修正"它们。

**完成判据**：`npm run check`（lint + typecheck + test）全绿才算做完。

---

## 2. 目标形态

新增 **Azure flavor**，复用本仓已验证过的 flavor 机制，不要另起一套：

- **前端**：沿用 `code/web/`，通过构建模式切换。`code/web/src/services/aiProvider.ts` 这一层还在，它的动态 `load()` 目前硬接 `geminiService`。**恢复 `VITE_AI_PROVIDER` 分支**，新增 `azureService.ts` 实现同一个 `AiProvider` 接口——接口形状不匹配就是编译错误，这正是保留这一层的两个理由之一（另一个是让 SDK 单独成 chunk，别破坏它）。
- **后端**：新增 `code/azure-api/` —— Functions（HTTP 触发的中继 + Service Bus 触发的 worker）。形状对标 `code/web-api/`：**中继就是中继**，提示词仍在客户端 `prompts.ts` 里拼装。
- **语言分工**：应用与 Functions 全走 **Node/TypeScript**；**Python 只用于向量库装载脚本**。理由是硬的——异步 worker 那一步要跑 `checkPoem()`，它依赖平水韵表，不值得移植到 Python。

---

## 3. 四诗人架构：保留，它承载两处课堂内容

**现状**（`code/miniprogram/src/services/poets.ts` + `battle-*` 函数）：李白 / 白居易 / 李清照 / 苏轼四位诗人，人格写在 `personaPrompt`，模型由 `assignModels()` **每局随机 1:1 洗牌**；每位诗人 RAG **自己的作品**（`corpusAuthor`）；四路并行生成，各自经引擎校验格律，不合格则把错误喂回模型重来。

Azure 版必须保住的三点：

**① 多 Agent 并行协同**（对应课程模块四）。同一个任务、四个执行体、各自独立的知识范围——这是现成的教学素材，不要简化成一个模型。

**② 按作者的元数据过滤检索**（对应模块八 / Demo 4）。这是全仓最有教学价值的一处，因为本仓两个 flavor 用了**相反**的做法：

- Web flavor（Firestore）：`where('author','==',…)` + `findNearest` —— **预过滤**，永远返回该作者的最近邻。
- 小程序 flavor（CloudBase 知识库）：搜索 API **没有元数据过滤**，作者只存在于 chunk 标题文本里，只能全局召回再后置过滤。实测 `limit=30` 时苏轼/李清照/白居易**全部返回空**，现在用的是 API 硬上限 `limit: 100`（更大会 `FAILED_OPERATION`）。

**Azure 版要做成预过滤**：AI Search 用 `filter`，pgvector 用 `WHERE author = $1 ORDER BY embedding <=> $2`。**并且把后置过滤那条路径留成可当场切换的开关**——两条路径的现场对比就是 Demo 4 「带元数据过滤的查询」那一步的全部内容，比任何造出来的例子都有说服力。

**③ `assignModels()` 的随机洗牌不要删。** 它当场证明「人格来自提示词，不来自模型」——同一位李白，这一局是 DeepSeek，下一局是智谱，风格仍然是李白。这是讲 Prompt 工程时最省力的一个演示。

---

## 4. 工作分解

按优先级排列。**砍单从后往前**：工期告急先砍 P2，再砍 P1 的异步链路（降级为同步调用 + 口头讲解），再砍三层检索里的 Redis 层。**照片赋诗（P1-c）不砍**。

### P0-a 模型层

- `azureService.ts`：Azure OpenAI（GPT-4o）实现 `AiProvider` 全部方法。提示词不动。
- 四路并行的模型路由：`MODELS` 的四个 TokenHub 服务 ID 换成 **Azure AI Foundry 的部署名**。

  **不要退化成「四个部署指向同一个底座模型」。** Foundry 的模型目录里除 OpenAI 系列外还有合作方模型，可部署在**同一个 Foundry 资源**下，通过**同一个 endpoint 与同一把密钥**（课堂上更应该用托管标识免密钥）调用——这与本仓小程序侧 TokenHub 网关「一把 key 打四家模型」是同一个形态，迁移后仍然成立。

  做法：至少 **两个真正不同的模型**（例如 GPT-4o + 另一个底座模型），四位诗人分配到这些模型上；`assignModels()` 的随机洗牌逻辑不变。

  **2026-09-15 实测与核实记录**：
  - **资源区域**：**East US 2 (`eastus2`)**（资源组 `agent-course`），经企业策略验证可正常创建与调用 AI 资源。
  - **实测可用部署清单**（通过 `https://sheng-mu2o3by1-eastus2.openai.azure.com/` 端点验证）：
    1. `gpt-4o`：底座为 `gpt-4o-2024-11-20`，用于单人作诗、视觉多模态（Demo 5）与 2 位诗人大比拼。
    2. `gpt-4.1-mini`：底座为 `gpt-4.1-mini-2025-04-14`，用于另外 2 位诗人大比拼（两底座对决）。
    3. `AZURE_EMBEDDING_DEPLOYMENT`：底座为 `text-embedding-3-small`（1536 维），用于 978 首诗词向量检索。
  - 三个部署均已通过 REST 端点实测通过，首字延迟与吞吐均表现优异。
- **验收**：Demo 1 步骤 1–2、Demo 2 步骤 1 可跑。

### P0-b 检索层

- 语料整批重算 embedding：`text-embedding-3-small`，**1536 维**（原为 `gemini-embedding-001` 768 维，不可复用）。
- 同一批语料灌入四个库：**Azure AI Search**（Demo 1/2/5 用）、**Cosmos DB for NoSQL 向量**、**PostgreSQL + pgvector**、**Redis 向量索引**（Demo 4 用）。
- 装载脚本用 Python，放 `code/azure-api/scripts/`，各库一个文件，可独立重跑。
- **`code/web-api/src/buildKbFiles.ts` 的均衡逻辑必须保留**：`POET_TARGET = 120`（每位战斗诗人约占语料 12%），以及「~5% 是永不返空的经验下限」这条结论——2026-08-10 实测，白居易占 0.57% 时三分之一的查询召回为空，静默生成无依据的诗。四位诗人各自 RAG 自己的作品，语料占比**直接**决定召回质量。不要"顺手优化"掉它。
- **验收**：Demo 1 步骤 4–5、Demo 4 全部四步。

### P0-c 容器化与发布

- 仓库根目前**没有 Dockerfile**，新建一个（多阶段：构建 SPA + Node 服务）。
- `az acr build` 推 ACR → 部署 Container Apps，环境变量从 Key Vault 引用。
- **验收**：Demo 3 步骤 1–2。

### P1-a 异步链路

- HTTP 触发 Function 收请求 → 写 Service Bus 队列 `ai-tasks` → 返回 202。
- 队列触发 Function 消费：调模型 → **跑 `checkPoem()` 校验** → 不合格则纠正重试（沿用 `agenticLoop.ts` 的三轮上限）→ 结果写存储。
- 四路诗人并行天然适合入队：**一次 battle = 四条消息**。
- 注意本仓已踩过的两个坑，Azure 版同样适用：重试必须**每次新建** `AbortSignal.timeout()`（共用一个 signal 会让首次慢调用之后的所有重试瞬间失败）；SDK 超时默认值远短于模型生成耗时，必须显式设置。
- **验收**：Demo 3 步骤 3–5。

### P1-b 安全与可观测

- Key Vault + 托管标识：代码里**不得出现任何明文密钥**（Demo 6 步骤 1 会当场 `grep` 代码库找 `key =`）。
- OpenTelemetry 接入 Application Insights，跨 API → Function → 向量库 → 缓存**打通一条 trace**。
- **验收**：Demo 6 全部四步，其中步骤 3 的瀑布图必须能看到完整链路而不是断开的片段。

### P1-c 照片赋诗（课堂互动，不可砍）

- 上传入口（手机可访问）→ GPT-4o 视觉提取意象与场景描述 → **喂进现有的 `buildGeneratePrompt` 散文转诗链路** → agentic loop 校验 → 出诗。
- 实现成本低是设计出来的：视觉那步**只产出一段描述文字**，后面全是现成链路。不要为它新开一条生成路径。
- **Azure AI Content Safety 挂在视觉输入前置，不可省略。** 开放上传 + 客户课堂，这是硬要求，同时它本身就是模块十「视觉内容安全过滤」与「图像中嵌入文字的间接 Prompt 注入检测」的现场案例。
- 上传文件仅临时保存，提供一键清空；课后随资源组删除。
- **验收**：Demo 5 步骤 1–2。

### P2 书影管线

- 古籍书影（竖排繁体扫描件）→ Document Intelligence 版面分析 → GPT-4o 提取结构化 JSON（诗题/作者/朝代/正文/体裁）→ **写入 Demo 1 用的同一个 AI Search 索引**。
- 识别会出错是预期内的——**保留错误可见**，讲师要当场指出截断与异体字误识。不要加后处理去"擦干净"。
- **验收**：Demo 5 步骤 3–5，其中步骤 5 必须能用第一天那个索引查到刚入库的诗。

---

## 5. 交付物清单与完成状态

| 交付物 | 位置 | 状态 | 对应演示 |
|---|---|---|---|
| Azure provider | `code/web/src/services/azureService.ts` | ✅ 已就绪 | Demo 1, Demo 2, Demo 4 |
| Functions（中继 + 队列 worker） | `code/azure-api/src/functions/` | ✅ 已就绪 | Demo 1, Demo 2, Demo 3 |
| 容器单入口服务 (ACA Runtime) | `code/azure-api/src/server.ts` | ✅ 已就绪 | Demo 3 步骤 1–2 |
| 向量库装载脚本（Python） | `code/azure-api/scripts/embed_corpus.py` 等 | ✅ 已就绪 | Demo 1, Demo 4 |
| 语料跨语言对齐校验套件 | `code/azure-api/test/test_corpus_parity.py` | ✅ 已就绪 | 自动化回归测试 |
| Dockerfile 多阶段构建 | `Dockerfile`, `.dockerignore` | ✅ 已就绪 | Demo 3 步骤 1 |
| 三层检索对比脚本（带每层命中/耗时） | `code/azure-api/scripts/three_tier_query.py` | ✅ 已就绪 | Demo 4 步骤 1–4 |
| 异步削峰队列与 Worker | `code/azure-api/src/lib/serviceBus.ts`, `taskWorker.ts` | ✅ 已就绪 | Demo 3 步骤 3–5 |
| 照片多模态赋诗与内容安全 | `code/azure-api/src/functions/visionPoem.ts`, `code/web/src/components/VisionPoemPage.tsx` | ✅ 已就绪 | Demo 5 步骤 1–2 |
| 古籍书影 Document Intelligence 管线 | `code/azure-api/scripts/ancient_book_pipeline.py` | ✅ 已就绪 | Demo 5 步骤 3–5 |
| Key Vault 零明文密钥演示 | `code/azure-api/scripts/keyvault_demo.py` | ✅ 已就绪 | Demo 6 步骤 1 |
| OpenTelemetry 分布式追踪与 KQL 脚本 | `code/azure-api/scripts/otel_demo.py` | ✅ 已就绪 | Demo 6 步骤 2–4 |
| 课堂演练主控台 (Demo Hub) | `code/web/src/components/DemoHub/` | ✅ 已就绪 | 讲师现场一键演示 |
| 设计文档（检索层预过滤与后过滤对比） | `docs/design/2026-09-15-azure-retrieval-design.md` | ✅ 已就绪 | Demo 4 架构设计 |
| 部署指南与速查手册 | `docs/deployment/AZURE.md`, `DEPLOY-AZURE.md` | ✅ 已就绪 | 部署与运维参考 |
| 讲师演示剧本 (Demo Playbook) | `docs/course/DEMO-PLAYBOOK.md` | ✅ 已就绪 | 6 大 Demo 现场逐字稿 |

**三层检索脚本是 Demo 4 的核心道具**：终端输出直接显示每层的命中/未命中与响应时间，第一次查询与第二次查询的差距一眼可见。

---

## 6. 时间线

| 时段 | 内容 |
|---|---|
| 9/15–9/21 | P0-a 模型层、P0-b 检索层（含重算 embedding 与四库装载） |
| 9/22–9/25 | P0-c 容器化、P1-a 异步链路、P1-b 安全与可观测、P1-c 照片赋诗 |
| 9/25 | **六个 Demo 完整走一遍**（课程侧 T-3 门禁） |
| 9/26–9/27 | P2 书影管线；修问题 |

Azure 资源由讲师侧按 `Demo指南 r0.2.0` 第一部分创建，**假设资源已存在**，名称一律从环境变量读取，不要在代码里硬编码资源名。

---

## 7. 判断标准

做完的定义不是"代码能跑"，是**《Demo指南 r0.2.0》里那六个脚本能被一个人照着念完，中途不卡壳**。每完成一项 P0/P1，对照该 Demo 的步骤自己走一遍，走不通的写进本文件的「已知问题」而不是留给课堂现场。

