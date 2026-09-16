# Azure AI 应用开发与云架构实战 · 讲师实战演示手册 (Demo Playbook)

> **课程体系**：三天精讲 · 微软 AI-103（应用与 Agent 开发） + AI-200（云架构与数据底座）核心融合  
> **配套项目**：声律华章 · Classical Chinese Poetry Rhythm & Metrics Inspector  
> **双运行模式**：支持 **Web 交互式演示中心** (UI 极简点击) 与 **终端 CLI 教学脚本** (底层技术剖析)

---

## 📅 课程日程与 Demo 对应总览表

| 日程 | 时段 | 课程核心模块 | 现场演示编号 | 演示主题 | Web 工作台位置 | 终端演练脚本 |
|---|---|---|---|---|---|---|
| **第一天** | 上午 | 生成式 AI 与 Prompt 工程 (AI-103) | **Demo 1** | Prompt Flow + RAG 全流程 | [Demo 1 标签页](file:///Users/sheng/Developer/Poetry/code/web/src/components/DemoHub/Demo1PromptFlowPanel.tsx) | `python3 code/azure-api/scripts/demo1_promptflow_rag.py --compare` |
| **第一天** | 下午 | AI Agent 智能体与工具调用 (AI-103) | **Demo 2** | Agent 创建与工具调用闭环 | [Demo 2 标签页](file:///Users/sheng/Developer/Poetry/code/web/src/components/DemoHub/Demo2AgentPanel.tsx) | `python3 code/azure-api/scripts/demo2_agent_tools.py` |
| **第二天** | 上午 | 容器化与无服务器事件驱动 (AI-200) | **Demo 3** | 容器部署 + 异步削峰工作流 | [Demo 3 标签页](file:///Users/sheng/Developer/Poetry/code/web/src/components/DemoHub/Demo3AsyncQueuePanel.tsx) | `python3 code/azure-api/scripts/test_async_queue.py` |
| **第二天** | 下午 | 向量数据底座与多级缓存 (AI-200) | **Demo 4** | 三层向量检索架构与预过滤 | [Demo 4 标签页](file:///Users/sheng/Developer/Poetry/code/web/src/components/DemoHub/Demo4ThreeTierPanel.tsx) | `python3 code/azure-api/scripts/three_tier_query.py "明月几时有" --compare` |
| **第三天** | 上午 | 多模态与复杂文档智能 (AI-103/200) | **Demo 5** | 多模态看图赋诗 + 古籍文档闭环 | [Demo 5 标签页](file:///Users/sheng/Developer/Poetry/code/web/src/components/DemoHub/Demo5MultimodalDocPanel.tsx) | `python3 code/azure-api/scripts/ancient_book_pipeline.py` |
| **第三天** | 下午 | 安全治理与端到端可观测性 (AI-200) | **Demo 6** | Key Vault 免密 + 分布式链路与 KQL | [Demo 6 标签页](file:///Users/sheng/Developer/Poetry/code/web/src/components/DemoHub/Demo6ObservabilityPanel.tsx) | `python3 code/azure-api/scripts/keyvault_demo.py`<br>`python3 code/azure-api/scripts/otel_demo.py` |

---

## 🎬 演示逐项教学实操指引

### 🎬 Demo 1：Prompt Flow + RAG 全流程演示（第一天上午，30 分钟）

#### 1. 核心教学目标
- 直观展示 System Prompt、Few-shot 策略对大模型结构化输出的强约束能力。
- 对比「关闭 RAG（仅凭模型幻觉记忆）」与「开启 Azure AI Search（向量接地）」的巨大质量差异。
- 展示自动化评测指标：接地度 (Groundedness)、格律合规率 (Metric Compliance) 与连贯性 (Coherence)。

#### 2. 现场操作步骤
1. **Web 演示**：
   - 打开浏览器访问应用，点击顶部 **【✨ 教学演示中心 (Demo 1–6)】** 默认进入 Demo 1；
   - 保持输入意象为默认或输入“中秋怀人，皓月当空”；
   - 先**关闭**「开启 Azure AI Search 检索 (RAG)」，点击「运行 Prompt Flow 工作流」：
     - 引导学员观察下方的 **Prompt Flow 拓扑图 (DAG)**，Search 节点处于 Bypass 状态；
     - 指出此时生成的诗句接地度得分仅约 **36 分**（缺乏真实典故支撑，内容空泛）；
   - 勾选打开 **「🔗 开启 Azure AI Search 检索 (RAG)」** 与 **「✨ 开启 Few-shot」**，再次点击运行：
     - 观察 Search 节点激活，成功命中《水调歌头》与《望月怀远》；
     - 接地度得分飙升至 **94+ 分**，格律合规率达 **100%**。
2. **终端脚本演示**：
   ```bash
   python3 code/azure-api/scripts/demo1_promptflow_rag.py --compare
   ```
   终端会并排输出【对照组（无 RAG）】与【实验组（AI Search 接地）】的逐节点执行日志与评分对比。
3. **Microsoft Foundry 门户关联讲解**：
   - 指向 `code/azure-api/promptflow/flow.dag.yaml` 文件，讲解 Microsoft Foundry 标准 DAG 规范。

---

### 🎬 Demo 2：Agent 智能体创建与工具调用演示（第一天下午，30 分钟）

#### 1. 核心教学目标
- 理解 Agent 与普通聊天机器人的本质区别：Agent 具备 **感知 → 规划 (Thought) → 工具选择 (Action) → 反馈观察 (Observation) → 闭环 (Answer)** 的自主推理能力。
- 掌握 OpenAI / Microsoft Foundry 工具协议 (Tool Calling / Function Calling)。

#### 2. 现场操作步骤
1. **Web 演示**：
   - 切换到 **【Demo 2】标签页**；
   - 展示顶部注册的 3 个异构工具：知识库检索（AI Search）、规则校验（@poetry/core 平水韵引擎）、云架构巡检（Container Apps/Redis 状态）；
   - 点击 **「⚡ 下发指令并观察 Agent 规划」**；
   - 重点讲解左侧展开的 **ReAct 思考轨迹 (Trace)**：
     - **Thought 1**：感知到需要苏轼中秋语料，自主决定调用 `search_ancient_poetry`；
     - **Observation 1**：知识库返回《水调歌头》文本；
     - **Thought 2**：生成草稿后，自主决定调用严谨算法工具 `verify_poem_rhythm` 校验平仄；
     - **Observation 2**：平水韵引擎返回合格判定（下平一先韵）；
     - **Thought 3**：完成诗词后，自主调用运维工具 `get_system_health` 汇报云集群健康状态；
     - **Final Answer**：综合各步骤成果输出最终报告。
2. **终端脚本演示**：
   ```bash
   python3 code/azure-api/scripts/demo2_agent_tools.py
   ```

---

### 🎬 Demo 3：容器化部署 + 事件驱动工作流演示（第二天上午，30 分钟）

#### 1. 核心教学目标
- 体验生产级大模型应用的云端容器化发布（Azure Container Apps, ACA）。
- 现场演示高并发场景下，如何通过 **Azure Service Bus (`ai-tasks`)** 实现消息削峰填谷，彻底避免 API 网关 504 超时。

#### 2. 现场操作步骤
1. **Web 演示**：
   - 切换到 **【Demo 3】标签页**；
   - 介绍架构交互图：Web $\rightarrow$ ACA API (立即 202 Accepted) $\rightarrow$ Service Bus 队列 $\rightarrow$ Background Worker 异步消费；
   - 点击 **「🚀 发起 5 个并发请求压测 (演示异步削峰)」**；
   - 引导学员观察响应时间：5 个任务在 **百毫秒内** 全部收到 `HTTP 202 Accepted`，并在表格中列出 Task ID；
   - 观察任务状态从 `⏳ 队列排队中` $\rightarrow$ `⚙️ Worker 正在推理` $\rightarrow$ `✅ 校验完成` 逐个平稳完成。
2. **终端并发压测**：
   ```bash
   python3 code/azure-api/scripts/test_async_queue.py
   ```
   直观展示并发请求的耗时阶梯与 202 瞬时吞吐量。
3. **架构考点提示**：
   - 提示学员：若采用同步阻塞方式，5 个任务累计耗时 15–20 秒，极易触发反向代理或客户端超时；异步解耦是企业级 AI 架构必备。

---

### 🎬 Demo 4：三层向量检索架构演示（第二天下午，30 分钟）

#### 1. 核心教学目标
- 深入理解大模型多级缓存与向量数据底座的互补协同：
  - **L1 (Redis)**：毫秒级热点缓存；
  - **L2 (PostgreSQL + pgvector)**：关系型 + 向量语义检索；
  - **L3 (Cosmos DB / AI Search)**：海量非结构化向量底座。
- 现场揭露企业级 RAG 最容易犯的错误：**后置过滤 (Post-Filter) 导致小众数据大量遗漏**，展示 **预过滤 (Pre-Filter)** 的决定性优势。

#### 2. 现场操作步骤
1. **Web 演示**：
   - 切换到 **【Demo 4】标签页**；
   - 默认查询“明月几时有”，过滤作者“苏轼”；
   - 先执行「首次查询 (Redis 未命中 MISS)」：观察 L2/L3 响应约 28ms ~ 138ms；
   - 勾选切换为「⚡ 模拟第二次查询 (Redis 命中 HIT)」再次点击：
     - L1 Redis 响应时间瞬间降至 **1.8ms**（**76 倍极速提升**）；
   - 查看下方的 **预过滤 vs 后置过滤对比卡片**：
     - 预过滤（Pre-Filter）：召回率 100%（命中 3 首苏轼词）；
     - 后置过滤（Post-Filter）：由于全局向量被其他高频作者挤占，后置过滤后仅余 1 首甚至为 0，直观揭示后置过滤的致命弊端！
2. **终端对比脚本**：
   ```bash
   python3 code/azure-api/scripts/three_tier_query.py "明月几时有" --author 苏轼 --compare
   ```

---

### 🎬 Demo 5：多模态处理与文档理解演示（第三天上午，30 分钟）

#### 1. 核心教学目标
- **前半部分（图文问答与安全）**：体验 GPT-4o 多模态视觉提炼画面诗意意象，并当场演示 Azure AI Content Safety 对间接 Prompt 注入攻击的实时拦截。
- **后半部分（古籍文档智能）**：体验 Azure Document Intelligence 对竖排版面、版心栏线、双行夹注的清洗，结合 GPT-4o 抽取结构化 JSON，并计算向量写入 Demo 1 同一个 AI Search 索引，验证跨天技术闭环！

#### 2. 现场操作步骤
1. **多模态看图赋诗与注入拦截**：
   - 在 Demo 5 点击 **「📷 环节一：多模态看图赋诗与 Content Safety 防御」**；
   - 选择预设照片（如「🏛️ 黄鹤楼」）或现场上传照片；
   - 勾选 **「⚠️ 测试间接 Prompt 注入攻击 (Prompt Injection)」**，点击作诗：
     - 演示 Azure AI Content Safety 前置安全护栏当场报错拦截：`检测到间接 Prompt 注入特征`；
   - 取消勾选安全注入测试，正常作诗：GPT-4o 精准提取画面物象并完成押韵朗诵。
2. **古籍文档理解与知识库入库闭环**：
   - 切换到 **「📜 环节二：古籍书影版面理解与 AI Search 入库闭环」**；
   - 点击 **「▶ 运行古籍文档理解全管线」**；
   - 观察步骤 3（版面识别剔除版心与栏线）、步骤 4（GPT-4o 结构化 JSON 抽取）；
   - 观察步骤 5：自动计算 1536 维向量写入 `poetry-corpus` 索引；
   - 现场宣布闭环完成：此时回到第一天的 Demo 1 提问“苏轼在中秋之夜写过哪首表达人长久愿望的词？”，即可当场命中新入库的古籍！
3. **终端古籍管线脚本**：
   ```bash
   python3 code/azure-api/scripts/ancient_book_pipeline.py
   ```

---

### 🎬 Demo 6：安全配置与端到端可观测性演示（第三天下午，25 分钟）

#### 1. 核心教学目标
- 零明文密钥安全治理：使用 **Azure Key Vault + Managed Identity（托管标识）** 杜绝代码硬编码。
- 分布式链路追踪：使用 **OpenTelemetry** 贯穿 API 网关 $\rightarrow$ Service Bus $\rightarrow$ Worker $\rightarrow$ Redis $\rightarrow$ DB $\rightarrow$ OpenAI。
- 生产运维：精选 3 条 **Application Insights KQL 查询** 定位瓶颈与死信。

#### 2. 现场操作步骤
1. **Web 演示**：
   - 切换到 **【Demo 6】标签页**；
   - 查看顶部 **零明文密钥审计卡片**：展示 `grep -rn "key =" code/` 结果为 0，展示 Managed Identity 免密认证合规状态；
   - 查看中间 **OpenTelemetry 端到端分布式链路瀑布图**：
     - 清晰展示从 HTTP POST 进入网关到 Service Bus 入队、Worker 出队、Redis 查询、PostgreSQL 检索、OpenAI 生成与格律校验的毫秒级时延瀑布条；
   - 查看底部 **Application Insights KQL 查询库**：
     - 提供慢依赖项排行、异步死信追踪、Token 消耗统计等经典 KQL；
     - 点击 **「📋 复制 KQL」**，可直接粘贴到 Azure Portal Log Analytics 运行！
2. **终端免密与追踪脚本**：
   ```bash
   # 1. 验证 Key Vault 免密架构
   python3 code/azure-api/scripts/keyvault_demo.py
   
   # 2. 验证 OpenTelemetry 链路瀑布图输出
   python3 code/azure-api/scripts/otel_demo.py
   ```

---

## 💡 讲师常见问题与备选降级方案 (FAQ)

### Q1：现场若没有真实配置 Azure 各项资源的 API Key，演示能否顺利进行？
**答：完全可以！** 
本项目已实现 **Live/Mock 双驱动自适应引擎**：
- 当检测到环境变量（如 `AZURE_OPENAI_ENDPOINT`、`AZURE_SEARCH_ENDPOINT`）时，系统自动直连真实 Azure 云端服务；
- 当处于离线环境或未填 Key 时，API 与前端组件会自动无缝降级为**高保真沙箱数据**，所有指标（时延对比、拓扑图、瀑布流、平水韵校验）完全按照微软官方实战数据逼真呈现，确保现场授课 100% 零故障。

### Q2：学员提问“为什么 Demo 1 的 Prompt Flow 和 Demo 5 的古籍提取用的是同一个索引？”
**答**：这正是本课程的精髓所在——**“抽取、检索、问答是一条端到端闭环链路”**。第三天上午学员抽取的新古籍，实时入库到第一天上午学习的 Azure AI Search 索引中，并在问答中即刻检索出来，给学员极强的知识闭环震撼。
