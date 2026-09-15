# Azure 检索层设计：预过滤 vs 后置过滤

**日期**：2026-09-15
**状态**：实施中

---

## 背景

本仓两个既有 flavor 对 RAG 检索中的「按作者过滤」采用了**相反**的做法：

| Flavor | 存储 | 过滤方式 | 实际效果 |
|---|---|---|---|
| Web (Firebase) | Firestore `poem_lines` | `where('author','==',…)` + `findNearest` → **预过滤** | 永远返回该作者的最近邻 |
| 小程序 (CloudBase) | CloudBase 知识库 `poetry-corpus` | 搜索 API 无元数据过滤，`limit: 100` 全局召回 → 后置过滤 | 苏轼/李清照/白居易 经常返回空 |

Azure 版要做成**预过滤**为默认路径，同时保留后置过滤作为可切换的对比（Demo 4 的全部内容）。

---

## 四层向量存储的过滤实现

### Azure AI Search

- **预过滤**：`filter: "author eq '李白'"` 配合 `vectorSearchOptions`
  - AI Search 在向量搜索前执行 filter，减少搜索空间
  - 索引字段 `author` 配置为 `filterable: true`
- **后置过滤**：不传 filter，全局 top-N 向量搜索，在应用层过滤
  - 与 CloudBase 知识库行为一致

### Cosmos DB for NoSQL

- `VectorDistance()` 函数 + `WHERE c.author = '李白'`
- 分区键设为 `author`，跨分区查询使用 `enable_cross_partition_query`
- 向量索引策略：`quantizedFlat`（适合 <10k 文档的场景）

### PostgreSQL + pgvector

- **预过滤**：`WHERE author = $1 ORDER BY embedding <=> $2 LIMIT $3`
  - B-tree 索引 `idx_poem_lines_author` 先缩小范围
  - HNSW 向量索引 `idx_poem_lines_embedding`
- 原生 SQL 的 WHERE + ORDER BY 天然就是预过滤

### Redis (RediSearch)

- **预过滤**：`@author:{李白} => [KNN 5 @embedding $vec]`
  - `author` 定义为 `TAG` 字段（精确匹配）
  - RediSearch 在 KNN 搜索前应用 TAG 过滤

---

## 语料均衡（不可省略）

`buildKbFiles.ts` 的均衡逻辑在 Azure 版**完整保留**：

- `POET_TARGET = 120`（每位战斗诗人约占语料 12%）
- 实测数据（2026-08-10）：白居易占 0.57% 时，三分之一查询返回空
- ~5% 是「永不返空」的经验下限
- 等距抽样，结果可复现

Python 装载脚本 `embed_corpus.py` 与 TypeScript 版 `buildKbFiles.ts` + `ingest.ts` 使用**相同的源数据、相同的均衡参数、相同的去重逻辑**。

---

## Demo 4 演示方法

1. 运行 `three_tier_query.py "春风得意马蹄疾" --author 白居易 --compare`
2. 终端显示四层存储各自的命中/耗时
3. 预过滤路径全部命中；后置过滤路径可能返回空
4. 讲师指出后置过滤就是 CloudBase 知识库的行为
5. 运行第二次（相同查询）→ 缓存层（Redis）响应时间显著缩短

---

## 文件清单

| 文件 | 用途 |
|---|---|
| `code/azure-api/src/lib/ai-search.ts` | AI Search 双路径检索客户端 |
| `code/azure-api/src/functions/retrieve.ts` | HTTP 触发，`filterMode` 参数切换 |
| `code/azure-api/scripts/embed_corpus.py` | 语料 embedding + AI Search 灌入 |
| `code/azure-api/scripts/load_cosmos.py` | Cosmos DB 灌入 |
| `code/azure-api/scripts/load_pgvector.py` | pgvector 灌入 |
| `code/azure-api/scripts/load_redis.py` | Redis 灌入 |
| `code/azure-api/scripts/three_tier_query.py` | Demo 4 对比脚本 |
