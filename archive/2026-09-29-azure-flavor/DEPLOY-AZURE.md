# 声律华章 Azure 部署与实战演示指南

> 适用场景：三天企业内训课《Azure AI 应用开发与云架构实战》贯穿演示应用  
> 架构对标：**Azure Container Apps (ACA)** 对标 **Google Cloud Run**；**Service Bus + Functions** 实现 AI 事件驱动削峰解耦。  
> 生产隔离：本部署为本仓第四个 flavor，完全独立于生产中的 Firebase 与微信小程序部署。

---

## 0. 核心架构与对标体系

| 架构分层 | Google Cloud 模式 (既有部署) | Azure AI-Native 模式 (课堂演示) | 对应课堂 Demo |
|---|---|---|---|
| **Serverless 容器** | Google Cloud Run | **Azure Container Apps (ACA)** | **Demo 3** 步骤 1–2 |
| **云端镜像构建** | `gcloud builds submit` | **`az acr build`**（免本地 Docker） | **Demo 3** 步骤 1 |
| **异步削峰解耦** | Cloud Tasks / PubSub | **Azure Service Bus (`ai-tasks`)** | **Demo 3** 步骤 4–5 |
| **三层向量检索** | 单一向量存储 | **Redis (L1) → pgvector (L2) → AI Search (L3)** | **Demo 4** 全流程 |
| **多模态与安全** | Gemini 统一多模态 | **Content Safety + GPT-4o 视觉** | **Demo 5** 步骤 1–2 |
| **文档版面理解** | - | **Document Intelligence → AI Search 闭环** | **Demo 5** 步骤 3–5 |
| **零信任密钥管理** | Secret Manager | **Azure Key Vault + 托管标识** | **Demo 6** 步骤 1 |
| **端到端可观测性** | Cloud Trace | **OpenTelemetry + Application Insights** | **Demo 6** 步骤 2–4 |

---

## 1. 课前资源准备清单

所有资源建议统一置于同一资源组内（例如 `agent-course`），区域推荐选择 **East US 2 (`eastus2`)**：

```bash
# 1. 登录 Azure 并设定默认订阅与资源组
az login
az group create --name agent-course --location eastus2

# 2. 创建 Azure Container Registry (ACR)
az acr create --resource-group agent-course --name <acr_name> --sku Basic --admin-enabled true

# 3. 创建 Container Apps 托管环境
az containerapp env create --name poetry-env --resource-group agent-course --location eastus2

# 4. 创建 Azure Service Bus 命名空间与 ai-tasks 队列 (Demo 3)
az servicebus namespace create --resource-group agent-course --name <sb_namespace> --location eastus2 --sku Standard
az servicebus queue create --resource-group agent-course --namespace-name <sb_namespace> --name ai-tasks

# 5. 创建 Azure Key Vault (Demo 6)
az keyvault create --resource-group agent-course --name <kv_name> --location eastus2
```

---

## 2. 容器化部署（对标 Google Cloud Run）

### 步骤 2.1：ACR 云原生构建镜像（对标 `gcloud builds submit`）
无需在本机安装或启动 Docker 守护进程，直接通过 Azure CLI 执行云端多阶段构建：

```bash
# 在 Poetry 仓库根目录执行
az acr build --registry <acr_name> --image poetry-azure:v1 .
```

*构建过程将自动完成：1) Web 前端 SPA 编译；2) Node 中继服务编译；3) 打包极轻量 Node 20 运行时镜像。*

### 步骤 2.2：部署到 Azure Container Apps（对标 `gcloud run deploy`）
从 ACR 拉取镜像并启动全托管 Serverless 容器，开放外部 8080 端口访问：

```bash
# 获取 ACR 凭据
ACR_SERVER="<acr_name>.azurecr.io"
ACR_USER=$(az acr credential show --name <acr_name> --query username -o tsv)
ACR_PWD=$(az acr credential show --name <acr_name> --query "passwords[0].value" -o tsv)

# 创建并启动容器应用
az containerapp create \
  --name poetry-app \
  --resource-group agent-course \
  --environment poetry-env \
  --image $ACR_SERVER/poetry-azure:v1 \
  --registry-server $ACR_SERVER \
  --registry-username $ACR_USER \
  --registry-password $ACR_PWD \
  --target-port 8080 \
  --ingress external \
  --env-vars \
    AZURE_OPENAI_ENDPOINT="https://<aoai_name>.openai.azure.com/" \
    AZURE_OPENAI_API_KEY="<your_openai_key>" \
    AZURE_OPENAI_DEPLOYMENT="gpt-4o" \
    AZURE_SEARCH_ENDPOINT="https://<search_name>.search.windows.net" \
    AZURE_SEARCH_API_KEY="<your_search_key>" \
    AZURE_SEARCH_INDEX_NAME="poetry-corpus" \
    AZURE_SERVICE_BUS_CONNECTION_STRING="<your_sb_conn_str>" \
  --query properties.configuration.ingress.fqdn -o tsv
```

终端将输出公开 HTTPS 域名（形如 `poetry-app.<unique-id>.eastus2.azurecontainerapps.io`），直接访问即可体验：
1. **健康检查**：访问 `/api/health` 验证探针状态；
2. **完整前端**：访问 `/` 即可体验格律写诗、四诗人大比拼与多模态看图赋诗。

---

## 3. 六大课堂 Demo 逐步演练与脚本指南

### 🎬 Demo 1：Prompt Flow + RAG 全流程（第一天上午）
- **数据准备**：预先运行 `python3 code/azure-api/scripts/embed_corpus.py` 装载 978 条语料至 Azure AI Search 索引 `poetry-corpus`；
- **操作重点**：
  1. 在 Foundry Portal 中展示 `gpt-4o` 部署；
  2. 构建 RAG 节点注入 Azure AI Search 检索结果；
  3. 对比断开搜索节点与连接搜索节点时的作诗接地精准度。

### 🎬 Demo 2：Agent 创建与工具调用（第一天下午）
- **操作重点**：
  1. 在 Agent Service 创建 Agent，挂载 AI Search 作为知识库；
  2. 注册 Function Tool（如 `get_system_status`）；
  3. 演示指令解析 → 工具选择 → 调用闭环。

### 🎬 Demo 3：容器化部署 + 事件驱动工作流（第二天上午）
- **步骤 1–2**：展示根目录 [Dockerfile](file:///Users/sheng/Developer/Poetry/Dockerfile)，执行 `az acr build` 并部署 Container Apps；
- **步骤 4–5（异步削峰压测）**：
  运行并发压测演练脚本：
  ```bash
  python3 code/azure-api/scripts/test_async_queue.py --endpoint https://<your-app-fqdn>
  ```
  - 观察 5 个任务在百毫秒内全部返回 `HTTP 202 Accepted`；
  - 观察后台 Worker 逐个消费、调用 `@poetry/core` 逐字校验与 Agentic 纠错；
  - 在 Azure Portal 的 Service Bus 队列中展示即时消息削峰曲线。

### 🎬 Demo 4：三层向量检索协同架构（第二天下午）
- **核心道具**：运行三层协同检索对比脚本：
  ```bash
  python3 code/azure-api/scripts/three_tier_query.py "明月几时有"
  ```
  - **第一次查询**：Redis 未命中 (MISS) → pgvector / AI Search 返回 (耗时 ~150ms) → 写入 Redis；
  - **第二次相同查询**：Redis 直接命中 (HIT) 返回，耗时仅需 **2ms**（数十倍性能提升）；
  - **预过滤 vs 后置过滤对比**：对比 `searchWithPreFilter` 与 `searchWithPostFilter` 对白居易/苏轼等语料的召回率差异。

### 🎬 Demo 5：多模态处理与文档理解（第三天上午）
- **前半：学员照片赋诗与 Content Safety**：
  1. 投屏展示演示应用「看图赋诗」界面；
  2. 学员手机扫码上传风景/合影照片（或点击 3 张预设兜底素材）；
  3. 勾选「测试间接注入」演示 Azure AI Content Safety 当场阻断恶意 Prompt 注入；
  4. GPT-4o 提炼意象 → 驱动作诗 → 引擎平仄判定与朗读。
- **后半：古籍书影版面解析与知识库入库闭环**：
  运行古籍书影处理管线脚本：
  ```bash
  python3 code/azure-api/scripts/ancient_book_pipeline.py
  ```
  - **步骤 3**：Document Intelligence 版面解析，指出异体字、双行夹注与版心栏线干扰；
  - **步骤 4**：GPT-4o 结构化抽取 JSON；
  - **步骤 5**：自动计算 1536 维向量写入 Demo 1 的同一个 AI Search 索引，回到 Demo 1 问答界面即刻检索命中，完成全链路闭环！

### 🎬 Demo 6：安全配置与端到端可观测性（第三天下午）
- **步骤 1（Key Vault 零明文密钥）**：
  ```bash
  python3 code/azure-api/scripts/keyvault_demo.py
  ```
  - 当场执行 `grep -rn "key =" code/`，证明代码库无明文硬编码；
  - 展示 `DefaultAzureCredential` 配合 Managed Identity 免密拉取配置。
- **步骤 2–4（OpenTelemetry 分布式链路与 KQL）**：
  ```bash
  python3 code/azure-api/scripts/otel_demo.py
  ```
  - 终端直观展示完整的调用链瀑布图；
  - 在 Application Insights Logs 中演示两条排障必备 KQL 查询：
    ```kql
    // 场景 A：Top 10 慢请求
    requests | where duration > 3000 | project timestamp, name, duration, resultCode | order by duration desc

    // 场景 B：下游依赖报错统计
    dependencies | where success == false | summarize count() by target, type | order by count_ desc
    ```

---

## 4. 课后一键销毁与成本控制

### 4.1 临时停课暂停（零成本休眠，推荐）
如果未来 2–3 周仍需使用，避免删除 OpenAI 额度、模型部署与已建好的 978 条向量索引，可仅清理计费资源：
```bash
# 1. 删除容器实例与镜像仓库 (停掉日常 $0.167/天 基础开销)
az containerapp delete --name poetry-app --resource-group agent-course --yes
az acr delete --name poetrycourseacr --yes
```
**重新恢复部署（一键执行）：**
```bash
./code/azure-api/scripts/redeploy-azure.sh
```

### 4.2 彻底销毁
课程结束后如彻底不再需要该资源组，执行单条命令清理全部资源：

```bash
az group delete --name agent-course --yes --no-wait
```
*提示：PostgreSQL 与 Redis 是主要计费项，可在第二天下午课前创建，第三天课后立即随资源组销毁。*
