# 数据清单（Data Inventory）

本项目所有**持久化数据资产**的清单：它们从哪来、存在哪、谁在读、能不能删。
最后核对：**2026-08-10**（所有"线上状态"一栏均为当日实测，见文末「复核方法」）。

> **结论先行（2026-09-29 更新）：知识库 `poetry-corpus` 已被仓库代码弃用，但线上还离不了它。**
>
> 小程序的检索在 2026-09-29 改成了**自建向量索引**（随 `battle-retrieve` 打包，见
> [§1.3](#13-battle-retrieve-自建向量索引小程序当前的检索源)），不再读知识库，也不需要
> `KB_API_KEY`。**但已发布的 v1.02 仍运行在个人环境上**，那里的 `battle-retrieve` 还是旧版本，
> 依旧在读 `poetry-corpus`。所以在**新版小程序发布并通过审核之前**，知识库**仍是在线依赖，不能删**
> ——删了不会有任何报错，只会让线上 v1.02 的四位诗人悄悄失去 grounding。
> 发布完成、旧环境退役后，知识库（以及 §2 全节）即可一并处置。
> 详见 [§2](#2-cloudbase-ai-知识库-poetry-corpus剩余用途) 与 [§5 处置建议](#5-处置建议)。
>
> **现在只有两个部署：Google Cloud（Web）与小程序。**

---

## 0. 总览

| # | 数据资产 | 位置 | 类型 | 读取方 | 状态 |
|---|---|---|---|---|---|
| 1 | `poem_lines` | Firestore（`poetry-500709`） | RAG 向量库 | Web/Firebase flavor | **在用** ✅ |
| 2 | 知识库 `poetry-corpus` | CloudBase AI+（`poetry-d1gtn4dqt7cf6c57b`） | RAG 托管库 | **仅线上 v1.02（旧 `battle-retrieve`）** | ⚠️ 代码已弃用，**等新版发布后才能删** |
| 3 | `PINGSHUI_DICT` | 仓库内 `packages/core/src/pingshui.ts` | 生成的静态数据 | 两个部署都用（浏览器/小程序内） | **在用** ✅ |
| 4 | `poems`（Firestore） | Firestore | HITL 日志 | 无程序读取（人工分析） | 累积中 |
| 5 | `poems`（CloudBase） | CloudBase 数据库 | HITL 日志 | 无程序读取（人工分析） | 累积中 |
| 6 | `battle_poems` | CloudBase 数据库 | HITL 日志 **＋** 「我的诗」功能数据 | `battle-history` 云函数 | **在用** ✅ |
| 7 | `rate_limits` / `battle_rate_limits` | Firestore / CloudBase | 运行时配额计数 | 各自的生成接口 | **在用** ✅ |
| 8 | `code/miniprogram-api/kb/*.md` | 仓库内（**已提交**） | 检索语料源文件（978 首） | `npm run build:index` | **在用** ✅ |
| 8b | `battle-retrieve/corpus/` | 仓库内（gitignored，约 3.8 MiB） | 自建向量索引（`corpus.json` + `vectors.bin`） | `battle-retrieve` 云函数 | **在用** ✅ —— 由 `npm run build:index` 生成，**部署前必须重新生成** |
| 9 | `7715-static-…` 存储桶 | CloudBase 静态托管 | 已退役的 CloudBase Web flavor 站点文件 | 无 | ⚠️ 已停用，站点仍可访问（见 §2.2） |
| 10 | `706f-…` 存储桶 | CloudBase 云存储 | **不属于本项目**（见 §3.4） | 同环境下的另一个项目 | ⚠️ **勿删** |

---

## 1. RAG 语料：同一个上游，两条互不相通的管线

两个 flavor 的 RAG **语料源头相同**（GitHub `chinese-poetry` + 繁→简 OpenCC 转换），
但**切分粒度、向量模型、存储、检索方式全部不同**，因此**两份数据必须各自独立维护，
不能互相替代**。

```
                     chinese-poetry (GitHub, 上游唯一真源)
                 唐诗三百首 / 宋词三百首 / 全宋词 / 全唐诗
                                  │
              ┌───────────────────┴───────────────────┐
              │                                       │
   code/web-api/src/ingest.ts                 code/miniprogram-api/scripts/buildKbFiles.ts
   （云函数内跑，POST /api/ingest）           （本地跑，npm run build:kb → kb/*.md）
              │                                       │
     按「段/行」切分                          按「整首诗」切分
     gemini-embedding-001 (768d)              scripts/buildVectorIndex.ts（npm run build:index）
              │                                kinfra-text-embedding-0.6b (1024d)
              │                                       │
              ▼                                       ▼
   Firestore `poem_lines`                  battle-retrieve/corpus/
   （findNearest / COSINE，服务端）          （corpus.json + vectors.bin，随函数打包）
              │                                       │
              ▼                                       ▼
   /api/retrieve                            函数内余弦检索（作者先过滤再打分）
   （Google Cloud Web）                               │
                                                      ▼
                                                  battle-retrieve
                                                  （小程序）
```

（右列 2026-09-29 之前是「kb/*.md → 人工上传 → CloudBase 知识库 → /v1/knowledge/search」。
弃用理由见 [§1.3](#13-battle-retrieve-自建向量索引小程序当前的检索源)。）

### 1.1 上游语料（四个源）

| 源 | URL 路径（`chinese-poetry` 仓库） | 规模（实测 2026-08-10） |
|---|---|---|
| 唐诗三百首 | `全唐诗/唐诗三百首.json` | 366 首 / 1,751 段 / 86 位作者 |
| 宋词三百首 | `宋词/宋词三百首.json` | 280 首 / 2,512 段 / 83 位作者 |
| 全宋词（**仅筛 苏轼 + 李清照**） | `宋词/ci.song.{0..21000}.json`（22 个分片） | 苏轼 362 首 / 2,528 段；李清照 52 首 / 343 段 |
| 全唐诗（**仅筛 李白 + 白居易**，只有知识库侧用） | `全唐诗/poet.tang.{0..57000}.json`（58 个分片） | 李白 1,129 首候选；白居易 2,979 首候选 |

繁→简统一走 `opencc-js`（`{ from: 't', to: 'cn' }`），两条管线用的是同一套转换配置。

### 1.2 Firestore `poem_lines`（Firebase flavor）

- **生成脚本**：`code/web-api/src/ingest.ts`，经 token 保护的 `POST /api/ingest` 在云函数内执行
  （Gemini 从函数侧可达）。本地兜底跑法 `code/web-api/scripts/embedCorpus.ts`（`npm run embed`）。
- **切分粒度**：**一段（通常是一行/一联）一条文档**。
- **文档 ID**：`sha1("<源名>|<正文>")` —— 内容哈希，所以**任务幂等可续跑**，超时后重跑会跳过
  已写入的部分。注意去重键含源名，所以 宋词三百首 与 全宋词 之间的重复词条**不会**互相去重。
- **字段**：`text` / `title` / `author` / `dynasty` / `source` / `embedding`。
- **向量**：`gemini-embedding-001`，**768 维**（刻意压到 Firestore 向量索引 2048 维上限之下）。
  索引声明在 `firestore.indexes.json`。
- **规模**：三源合计约 **7,134 段**（1,751 + 2,512 + 2,528 + 343，扣除少量源内重复）。
- **检索**：`code/web-api/src/index.ts` 的 `handleRetrieve()` —— 可选 `where('author','==',…)`
  **先过滤再** `findNearest`（COSINE），因此指定作者时召回质量有保证。
- **谁在读**：`code/web/src/services/geminiService.ts` 与 `code/web/src/services/poetsBattle.ts`（Web 版诗人大比拼）。

### 1.3 `battle-retrieve` 自建向量索引（小程序当前的检索源）

**2026-09-29 起，小程序不再使用知识库。** 语料索引改为随云函数打包，检索在函数内完成。

- **管线（全自动，无控制台环节）**：
  `buildKbFiles.ts`（`npm run build:kb`）→ `code/miniprogram-api/kb/*.md`（4 个文件 / 978 首，
  **已提交进 git**，不是 gitignored）→ `buildVectorIndex.ts`（`npm run build:index`）
  → `functions/battle-retrieve/corpus/{corpus.json,vectors.bin}`（**gitignored**）。
- **切分粒度**：**一整首诗一个 `## 标题 · 作者（朝代）` 小节**。这行标题是**格式契约** ——
  读取方是 `scripts/corpusParse.ts`（`buildVectorIndex.ts` 用它建索引），改格式必须同步改它，
  并跑 `npm run test`（内含 `testCorpusParse.ts`）。
- **向量**：TokenHub `kinfra-text-embedding-0.6b`（**1024 维**）。查询向量在函数内实时计算，
  **必须与建索引时同模型**，换模型要两边同时换，否则相似度无意义（函数内有维度断言兜底）。
  选 0.6b 而非 4b（2560 维）是因为索引要随函数打包，而实测两者在作者内 top-3 上无可见差距。
- **检索**：**先按作者过滤，再算余弦** —— 这一点是对知识库的**关键修正**。知识库 search API
  没有 metadata filter（作者只存在于 chunk 正文），只能全局召回 100 条再后过滤，
  而 `limit: 100` 已是接口硬上限；语料占比低的诗人（实测白居易 0.57%）因此**静默空召回**。
  自建后每位诗人都有自己的候选池，占比不再影响召回正确性。
- **规模与耗时**：978 首 × 1024 维 = **3.82 MiB**。实测冷启动 **1.97 s**、热启动约 200 ms，
  内存占用 34 MB（配额 128 MB / 超时 15 s）。
- **失败一律 fail-open**：返回空数组，检索只是参照，不该让整场对局失败。
- **旧方案（知识库）**：已从代码中移除，但**线上 v1.02 仍在用** —— 见 §2。
  `rag-retrieve` 随 CloudBase Web flavor 于 2026-08-10 退役（§2.2），仓库里已无代码。

---

## 2. CloudBase AI 知识库 `poetry-corpus`：剩余用途

**核查结论（2026-09-29）：仓库代码已无读取方，但线上 v1.02 仍在读 —— 新版发布前不能删。**

| 读取方 | 调用链 | 是否线上 |
|---|---|---|
| **线上 v1.02（个人环境 `poetry-d1gtn4dqt7cf6c57b`）** | `battleService.ts` → 云函数 `battle-retrieve`（**旧版**）→ 知识库 | ✅ **运行中 —— 唯一读取方** |
| ~~仓库代码 / 新版 `battle-retrieve`~~ | ~~已改为自建向量索引（§1.3）~~ | ❌ **2026-09-29 弃用，不再读知识库** |
| ~~CloudBase/混元 Web flavor~~ | ~~`hunyuanService.ts` → `rag-retrieve` → 知识库~~ | ❌ **2026-08-10 退役**（见 §2.2） |

**这是一段有时间窗的状态**：新版小程序发布过审后，线上 v1.02 被替换，知识库就彻底没有读取方了。
在那之前删它，效果是让**线上用户**失去 grounding，而且**不会有任何报错**（下一段的 fail-open）。

关键点：**小程序 flavor 完全不碰 Firestore。** 它跑在腾讯云一侧，`poem_lines` 对它不可达；
这也是当初必须自建一份语料的原因 —— 只不过那份语料现在直接随函数打包，而不再托管在知识库里。

**实测证据（2026-08-10）**：直接打知识库 search API，返回正常数据（如查「秋夜思乡」命中
`## 章台夜思 · 韦庄（唐）`，score 0.7526，`documentSet.fileTitle = 唐诗三百首.md`）。
知识库存在、已解析、检索可用。

**降级行为（为什么删了不会立刻报错）**：`battle-retrieve` 与 `battleService.retrieveSimilar()`
两层都是 **fail-open** —— 任何失败都返回 `{ results: [] }`，客户端静默回退到「无参照生成」。
所以**删掉知识库不会有任何报错**，只会让四位诗人失去生平诗作的 grounding，诗的质量悄悄下滑。
这正是它容易被误判为"已无用"的原因。

### 2.1 顺带查出的真实缺口：小程序两位宋代诗人语料极薄

> **已解决（2026-09-29）。** 下面记录的测量是**迁移到自建向量索引的直接动因**，保留为决策依据。
> 两处缺口都已修掉：源头上 `buildKbFiles.ts` 补入了 全宋词 与 全唐诗 并按诗人配平；
> 检索上「作者先过滤再打分」取代了「全局召回再后过滤」，占比不再决定召回成败。
> 迁移后实测四位诗人**均零空召回**（§1.3）。**但这只对新版生效** —— 线上 v1.02 仍是旧行为。

知识库**没有 全宋词**，而 Firestore 有。而小程序的四位诗人里恰好有两位宋人：

| 诗人 | Firestore（`poem_lines`）实测召回 | 知识库实测召回（`limit=100` 全局召回后过滤） |
|---|---|---|
| 李白 | 3/3，源 唐诗三百首 | 100 条里命中 **6** 条 |
| 白居易 | 3/3，源 唐诗三百首 | 100 条里命中 **2** 条 |
| 苏轼 | 3/3，源 **全宋词** + 宋词三百首 | 100 条里命中 **2** 条 |
| 李清照 | 3/3，源 **全宋词** + 宋词三百首 | 100 条里命中 **1** 条 |

原因是双重的：

1. **语料缺失** —— `buildKbFiles.ts` 的 `SOURCES` 只有两个源，没有 `ingest.ts` 里那段
   全宋词 苏轼/李清照 筛选逻辑（2,528 + 343 段全部缺席）。
2. **无法按元数据过滤** —— 知识库 search API 不支持 metadata filter（作者只存在于 chunk 正文的
   `##` 标题里），只能**全局召回后再过滤**。`limit` 硬上限 100，语料 ~646 篇、上百位作者，
   某位作者能挤进全局 top-100 纯靠运气。`battle-retrieve` 指定作者时已经顶格用 `limit: 100`，
   没有进一步优化空间。

**这不是待修 bug，是当前架构的已知上限**，但如果要提升小程序的诗作质量，
往 `buildKbFiles.ts` 补上全宋词筛选、重新生成并上传语料，是投入产出比最高的一步。

#### 进展：语料已补齐，待上传（2026-08-10）

`buildKbFiles.ts` 已补上与 `ingest.ts` 同口径的 全宋词 筛选，`npm run build:kb` 现在多产出一个
`code/miniprogram-api/kb/全宋词.md`。同时**按正文去重**（抹掉空白后比对），剔除了与 宋词三百首 重复的
10 首 —— 知识库只能全局召回、`limit` 硬顶 100，重复 chunk 会白白挤占召回名额。

| 语料 | 上传前 | 上传后 |
|---|---|---|
| 总篇数 | 646 | **1,050** |
| 苏轼 | 10 | **366** |
| 李清照 | 5 | **53** |
| 李白 | 51 | 51 |
| 白居易 | 6 | 6 |

已用两个 retrieve 云函数各自的正则**逐条校验全部 1,050 个 chunk**：解析零失败，
两者对 title/author 的切分结果完全一致（标题里的 `・` 是 U+30FB，与分隔符 `·` U+00B7 不同码位，
不会误切）。

#### 第一次上传的实测结果（2026-08-10，6 组查询）

上传后按 §6 复测，苏轼/李清照如期修好，**白居易如预警一样退化，且比预估更糟**：

| 诗人 | 语料占比 | 每 100 条召回命中 | 可用参照（topK=5 × 6 组） | 空召回 |
|---|---|---|---|---|
| 苏轼 | 35% | 16–43 | 30/30 | 0/6 |
| 李清照 | 5.0% | 1–10 | 23/30 | 0/6 |
| 李白 | 4.9% | 1–14 | 20/30 | 0/6 |
| **白居易** | **0.57%** | **0–1** | **4/30** | **2/6** |

结论：**召回率基本随语料占比走**。~5%（李白）是"从不空召回"的经验下限；0.57%（白居易）
则有三分之一的查询完全召不回，此时生成静默退化为无参照 —— 而且不报任何错。

#### 第二次调整：按诗人配平（2026-08-10）

只加不减会把语料越推越偏，故改为**配平**：`POET_TARGET = 120`，四位出场诗人各占约 12%
（李清照存世作品只有 53 首，已是上限）。新增 `全唐诗.md`，同时把苏轼从 366 首**压回** 120。

| 语料 | 初始 | 第一次上传后 | **现在（待上传）** |
|---|---|---|---|
| 总篇数 | 646 | 1,050 | **978** |
| 苏轼 | 10 | 366 | **120**（12.3%） |
| 李白 | 51 | 51 | **120**（12.3%） |
| 白居易 | 6 | 6 | **120**（12.3%） |
| 李清照 | 5 | 53 | **53**（5.4%，上限） |

选篇规则（`buildKbFiles.ts`）：

- **优先选应用支持的近体诗形制**（20/28/40/56 字，与 `intentDetector.ts` 的 `FORM_BY_COUNT`
  一致）—— 参照要和模型被要求写的东西同构才有用。不足再用其余作品补足（苏轼/李清照是词，
  基本走后者）。
- **等距抽样**而非截断，覆盖创作全期；先按正文排序，保证与抓取顺序无关、重跑可复现。
- **全语料去重**。顺带发现 唐诗三百首 **自身**就有 14 首重复：乐府异名重出
  （`杂曲歌辞 清平调 一` vs `清平调 一`）、同诗异归属（`登楼 · 朱斌` vs `登鹳雀楼 · 王之涣`）。
  这是上游数据问题，脚本只去重不校订，**保留先出现的那条**，故个别作品留下的可能是存疑归属。

校验：978 个 chunk 用两个 retrieve 云函数各自的正则逐条解析，**零失败、零重复正文**，
两者对 title/author 的切分完全一致。

#### 第二次上传的实测结果（2026-08-10）：四人全部达标 ✅

同样的 6 组查询复测，**四位诗人零空召回**，验收通过：

| 诗人 | 语料占比 | 配平前 | **配平后** | 空召回 |
|---|---|---|---|---|
| 苏轼 | 12.3% | 30/30 | 29/30 | **0/6** |
| 李白 | 12.3% | 20/30 | **28/30** | **0/6** |
| 白居易 | 12.3% | **4/30** ⚠️ | **27/30** | **0/6** |
| 李清照 | 5.4% | 23/30 | 23/30 | **0/6** |

三点值得记下来：

- **白居易从「三分之一查询无参照」变成 27/30。** 这是本次要解决的问题。
- **李白顺带受益**（20→28）：配平压低了苏轼的占比，等于把召回名额还给了其他人。
- **苏轼从 366 首砍到 120 首几乎没有代价**（30→29）—— 印证了「远超饱和点」的判断：
  每次最多只用 5 条参照，多出来的占比纯属浪费，还挤占别人。
- 李清照维持 23/30 不变（语料没动），5.4% 的占比够用，可作为该架构下的下限参考。

召回来源分布（600 chunk 合计）：唐诗三百首 192 / 宋词三百首 276 / 全宋词 73 / 全唐诗 59。

⚠️ **今后再更新语料时注意**：

1. **先删光知识库里现有的全部文档，再传 4 个新文件**
   （`唐诗三百首.md`／`宋词三百首.md`／`全宋词.md`／`全唐诗.md`）。上传是**叠加**不是替换，
   漏删就会让重复 chunk 挤占那 100 条召回名额 —— 正是本次要解决的问题。
   控制台列表里的文件名是内部随机名（`8zhdi7bfmsmm.md`），要按 **`fileTitle`** 列辨认。
2. 等三份文档**解析完成**再测；解析完成前 chunk 不可检索，早测会误判成上传失败。
3. 上传后按 §6 复测四位诗人，验收标准：**四人都零空召回**。

### 2.2 CloudBase Web flavor 退役（2026-08-10）—— 知识库反而更关键了

混元 Web flavor 不再部署。现在全项目只有**两个部署**：**Google Cloud（Web）** 与 **小程序**。

随之失去调用方的东西：

| 资产 | 状态 |
|---|---|
| 云函数 `rag-retrieve` | **已删除** —— 仓库与线上均已移除（`tcb fn delete`，2026-08-10） |
| 云函数 `hitl-log` | **已删除** —— 同上 |
| CloudBase `poems` 集合 | 不再有新写入；存量是混元实验期的 HITL 记录，**未删除** |
| 静态托管站点 + `7715-static-…` 桶 | 不再有访客 |
| `hunyuanService.ts` / `aiProvider` 的 hunyuan 分支 / `.env.cloudbase` / `build:cloudbase` | **已从仓库删除**（2026-08-10） |

**但这恰恰提高了知识库的重要性，而不是降低。** `poetry-corpus` 从「两个读取方」变成
**只有 `battle-retrieve` 一个**，而它服务的是**已发布的线上小程序**。

**CloudBase 环境内现存云函数（2026-08-10 实测 `tcb fn list`）**：

| 函数 | 归属 |
|---|---|
| `battle-generate` / `battle-complete` / `battle-retrieve` / `battle-log` / `battle-history` | 本项目（小程序后端），**全部在用** |
| `reads-security-check` | ⚠️ **不属于本项目** —— 与 §3.4 的 `706f-…` 桶同源，是同环境下另一个项目的函数。**勿动** |

⚠️ **最容易犯的错误**：看到「CloudBase 上的 App 下线了」就顺手清理 CloudBase 资源。
知识库 `poetry-corpus`、五个 `battle-*` 云函数、`battle_poems` 与 `battle_rate_limits`
集合**全部仍在服役**，删掉任何一个都会影响线上小程序 —— 而且由于检索层 fail-open，
**不会有任何报错**，只会让四位诗人悄悄失去参照。

---

## 3. 其余数据资产

### 3.1 `PINGSHUI_DICT` — 《平水韵》韵部数据

- **位置**：`packages/core/src/pingshui.ts`（**生成数据，禁止手改、禁止重排版**）。
- **格式**：每行一个韵部 `[韵部名, 原始声调, 该韵部全部收录字]`，模块加载时解码为 `PINGSHUI_DICT`。
- **用途**：格律引擎 `checkPoem()` 的全部声调/韵部判定来源。**两个部署共用**，
  随 bundle 发到客户端，不涉及任何服务端存储。
- **注意**：文件体积很大，读取/编辑成本高，避免整文件读入。

### 3.2 HITL 日志（数据飞轮）

| 集合 | 位置 | 写入方 | 内容 |
|---|---|---|---|
| `poems` | Firestore | `POST /api/log` | 输入 → `iterations[]` 修正链 → 终稿，含 `provider`/`model` |
| `poems` | CloudBase | ~~云函数 `hitl-log`~~ | 混元侧历史记录；`hitl-log` 已删除，**不再有新写入** |
| `battle_poems` | CloudBase | 云函数 `battle-log` | 每位诗人一条，靠 `battleId` 归组成一场比拼 |

- 两侧记录都打了 `provider` / `model` 戳，所以混元-vs-Gemini 的对比可以从任一侧读。
- 客户端一律无读写权限（`firestore.rules` deny all；CloudBase 侧同样 deny all），只有 Admin SDK 写。
- `poems`（两侧）目前**没有任何程序读取**，纯粹是给未来微调/分析攒的语料 —— 只增不减。
- `battle_poems` 不同：它同时是「我的诗」功能的**在线数据源**。
  - 每个 `clientId` 只保留**最近 30 场**，`battle-log` 每次写入时 `trimOldBattles()` 修剪最旧的。
  - `trimOldBattles` 与 `battle-history` 的列表查询都**先 `.orderBy('createdAt','desc')` 再
    `.limit(200)`** —— 刻意为之，先截断再排序有可能采样到错误的 200 条。
  - 「我的诗」按客户端自生成的 `clientId` 隔离，**不是真实用户鉴权**（本 flavor 全体共用一个
    注册账号登录，`context.OPENID` 无法区分用户）。
  - 该功能上线前写入的记录没有 `battleId`，在历史列表里**不可见，且未做回填**。

### 3.3 配额计数

| 集合 | 位置 | 用途 | 失败策略 |
|---|---|---|---|
| `rate_limits` | Firestore | `DAILY_CALL_LIMIT` 按 client/天，Firestore 事务 | — |
| `battle_rate_limits` | CloudBase | `battle-generate` / `battle-complete` 的 150/天预算 | **fail-open** |

⚠️ `battle_rate_limits` 与 `battle_poems` **两个集合必须在环境里预先存在**，否则会**静默**出问题：
`checkBudget()` 的每条 catch 路径都返回 `true`，集合不存在 ＝ 预算完全失效且无任何日志；
`battle_poems` 缺失则每次 `battle-log` 都返回 `Db or Table not exist` 而客户端直接忽略。
建表命令见 `docs/deployment/SETUP.md` §2。

### 3.4 CloudBase 的两个对象存储桶（别搞混）

同一个 CloudBase 环境下挂着**两个名字相似但用途完全不同**的桶：

| 存储桶 | 类型 | 内容 | 与本项目的关系 |
|---|---|---|---|
| `7715-static-poetry-d1gtn4dqt7cf6c57b-1305558252` | 静态托管 | CloudBase/混元 Web flavor 的 `dist/`（`tcb hosting deploy` 的目标） | **在用**，站点 `https://poetry-d1gtn4dqt7cf6c57b-1305558252.tcloudbaseapp.com`（实测 HTTP 200） |
| `706f-poetry-d1gtn4dqt7cf6c57b-1305558252` | 云存储（COS） | 见下 | **本项目从不读写** |

**本项目的两个部署都不使用云存储。** 全仓库搜不到任何 `uploadFile` /
`getTempFileURL` / `downloadFile` / `cloud://` 调用。唯一涉及图片的功能——小程序的分享海报
——是**纯本地**链路：`shareImage.ts:273` `canvasToTempFilePath()` 生成设备临时文件，
交给 `wx.showShareImageMenu()`（低版本降级 `saveImageToPhotosAlbum`），全程不上云。

⚠️ **但 `706f-…` 桶并非空闲，不要因为"诗歌项目用不到"就删。** 实测（2026-08-10）里面有
**17 个文件，全部属于同环境下的另一个项目**——工程招投标文档（商务标 / 技术标 / 经济标），
涉及 秦淮数据、灵丘七小市政、环首都太行山七期 等标段，两个前缀 `product/aiKnowledge/`（14 个）
与 `holdout/aiKnowledge/`（3 个），**上传于 2026-08-06，是活跃数据**。

从 `aiKnowledge/` 这个前缀命名推断，它们很可能是**另一个知识库的源文档**
（未经证实——知识库 API 没有暴露"列出全部知识库"的接口，无法从命令行核实）。
结论不变：**这个桶归属另一个项目，本项目无权处置。**

### 3.5 `code/miniprogram-api/kb/*.md` — 一次性中间产物

`npm run build:kb` 的输出，gitignored。上传进知识库之后就没用了，**可随时删除、随时重生成**。
唯一约束：`## 标题 · 作者（朝代）` 的行格式是解析契约，改了要同步改两个 retrieve 云函数。

---

## 4. 凭据与配置一览

| 名称 | 存放位置 | 用途 |
|---|---|---|
| `GEMINI_KEY` | GCP Secret Manager（`firebase functions:secrets:set`） | 生成 + embedding，仅服务端 |
| ~~`KB_API_KEY` / `KB_NAME`~~ | ~~gitignored `.env`~~ | **2026-09-29 起小程序不再使用**（改自建向量索引，§1.3）。线上 v1.02 的旧 `battle-retrieve` 仍依赖，所以 `.env` 与个人环境的注入**暂时保留**，等新版发布后再清理 |
| `TOKENHUB_API_KEY` | gitignored `.env` → `cloudbaserc.json` 的 `{{env.*}}` 部署注入 | 小程序四个模型的统一网关，**以及 `battle-retrieve` 算查询向量** |
| ~~`VITE_TCB_ENV_ID` 等~~ | ~~`.env.cloudbase`~~ | 随混元 Web flavor 一并删除（2026-08-10）。小程序的环境 ID 硬编码在 `battleService.ts` |
| `FIREBASE_SERVICE_ACCOUNT` | GitHub repo secret | CI 部署 |

环境 ID：Firebase `poetry-500709`；CloudBase **`ruisitongda-d6geyeqwh9c6b45a1`（公司账号，当前部署目标）**
与 `poetry-d1gtn4dqt7cf6c57b`（个人账号，仍在服务已发布的 v1.02）。

---

## 5. 处置建议

| 数据 | 能删吗 | 说明 |
|---|---|---|
| 知识库 `poetry-corpus` | ❌ **不能** | 线上小程序（v1.02）唯一 RAG 源。删除**不报错**，只会静默降级为无参照生成 |
| Firestore `poem_lines` | ❌ 不能 | Firebase Web flavor 唯一 RAG 源 |
| `code/miniprogram-api/kb/*.md`（本地） | ✅ 能 | 一次性产物，`npm run build:kb` 随时重生成 |
| `poems`（两侧） | ⚠️ 保留 | 无程序读取，但这是数据飞轮的全部积累，删了不可恢复 |
| `battle_poems` | ❌ 不能 | 「我的诗」的在线数据源；已自动限额 30 场/客户端 |
| `rate_limits` / `battle_rate_limits` | ❌ 不能 | 集合缺失会**静默**关闭配额保护 |
| `7715-static-…` 桶 | ⚠️ 可以，但需确认 | 已退役的 CloudBase Web flavor 站点。不再有访客，删除前请确认没有对外分发过该域名 |
| `706f-…` 桶 | ❌ **不能** | 本项目确实不读它，但里面是**另一个项目的活跃数据**（招投标文档，2026-08-06 上传），不归本项目处置 |

**唯一真正冗余的只有本地 `code/miniprogram-api/kb/`。** 两套 RAG 数据看着像重复，实际上分属两朵互不连通的
云，各自服务不同的线上入口，都是必需的。

**建议动作（按性价比排序）**

1. 给 `buildKbFiles.ts` 补上 全宋词 苏轼/李清照 筛选（复用 `ingest.ts:73-93` 的逻辑），
   重新生成并上传语料 —— 直接改善小程序两位宋代诗人的诗作质量（见 §2.1）。
2. 把知识库语料的上传步骤脚本化。目前是人工在控制台点，没有任何版本记录，
   语料内容与仓库代码之间没有可追溯的对应关系。
3. 给 `battle-retrieve` 的空召回加一条 `console.warn`。当前 fail-open 完全静默，
   RAG 整体失效可以数月无人察觉 —— 2026-07-17 修好 `SCF_NAMESPACE` 那个 bug 之前就是如此。

---

## 6. 复核方法

本文所有「线上状态」均由以下命令实测得出，可随时重跑：

```bash
# 1) Firebase RAG —— 应返回 3 条唐诗
curl -s -X POST https://poetry-500709.web.app/api/retrieve \
  -H 'Content-Type: application/json' \
  -d '{"text":"秋夜思乡","topK":3}'

# 2) CloudBase 知识库 —— 应返回带 "## 标题 · 作者（朝代）" 的 chunk
set -a && . ./.env && set +a
curl -s -X POST \
  "https://poetry-d1gtn4dqt7cf6c57b.api.tcloudbasegateway.com/v1/knowledge/search" \
  -H 'Content-Type: application/json' \
  -H "Authorization: Bearer $KB_API_KEY" \
  -d "{\"collectionView\":\"$KB_NAME\",\"search\":{\"content\":\"秋夜思乡\",\"limit\":3}}"

# 3) 按作者核对（把 $A 换成 李白/白居易/李清照/苏轼）
curl -s -X POST https://poetry-500709.web.app/api/retrieve \
  -H 'Content-Type: application/json' \
  -d '{"text":"秋夜思乡","author":"苏轼","topK":3}'
```

判读标准：任何一侧返回 `{"results":[]}` 都说明该侧 RAG 已失效 —— **两侧都不会主动报错**。

```bash
# 4) 分清两个存储桶（静态托管 vs 云存储）
tcb hosting detail -e poetry-d1gtn4dqt7cf6c57b        # → 存储桶：7715-static-…
tcb storage list / -e poetry-d1gtn4dqt7cf6c57b        # → 706f-… 桶的内容（当前全是别的项目的）
```

