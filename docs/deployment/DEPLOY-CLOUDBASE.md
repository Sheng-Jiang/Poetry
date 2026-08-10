# CloudBase 部署指南

> **⚠️ 2026-08-10 起，本文档的「Web flavor」部分已失效。**
> 混元 Web flavor **不再部署**；现在只有两个部署：**Google Cloud（Web）** 与 **小程序**。
> 静态托管站点、`rag-retrieve`、`hitl-log` 均已无调用方。
>
> **本文档仍然有效的部分**（小程序后端依赖它们）：
> - 「知识库 RAG」一节 —— 控制台入口、API 结构、**更新语料流程**。知识库
>   `poetry-corpus` 现在由 `battle-retrieve` **独家**读取，仍在线上服役。
> - 云函数部署命令 `tcb fn deploy <name> -e $E --force`（用于五个 `battle-*` 函数）。
> - 排障第 8～11 条（知识库相关）。
>
> 下面关于混元对话、`hy3-preview` 选型、应用账号登录、静态托管、混元-vs-Gemini
> 对比协议的内容，均为**历史记录**。

## 这是什么（历史）

同一个 SPA 的第二种构建形态：`vite --mode cloudbase` 读取 `.env.cloudbase`（`VITE_AI_PROVIDER=hunyuan`），
`code/web/src/services/aiProvider.ts` 据此在构建期切换到 `hunyuanService.ts` —— 浏览器端直连腾讯混元
（provider `cloudbase` / 模型 `hy3-preview`，实测默认不思考、首字约 2s）。
Firebase/Gemini 仍是默认形态（`npm run build`），两者互不影响。

- 环境：`poetry-d1gtn4dqt7cf6c57b`（个人版，地域 ap-shanghai）
- 站点：https://poetry-d1gtn4dqt7cf6c57b-1305558252.tcloudbaseapp.com
- RAG 经 `rag-retrieve` 云函数走知识库（见下文"知识库 RAG"节）；HITL 日志经
  `hitl-log` 云函数写入云数据库 `poems` 集合。

## 身份模型（为什么不是匿名登录）

**网关默认禁止匿名用户调用大模型 API**（资源标识 `ai`，默认权限表：注册用户 ✅ / 匿名 ❌，
见 https://docs.cloudbase.net/authentication-v2/auth/auth-gateway ），实测给匿名角色附加
allow-`ai` 网关策略（CLI `tcb role update`）返回成功但**并不生效**。因此客户端用一个固定的
**注册应用账号**（`poetry-app`）经 `signInWithPassword` 登录 —— 注册用户默认放行。
用户名/密码随 bundle 公开，等同配置值而非机密；花费由预付 token 资源包封顶。
（小程序阶段天然是微信登录的注册用户，与此模型一致。）

## 模型选择（为什么是 hy3-preview）

Token 资源包按 **provider/模型分桶**计费（官方 FAQ：各模型额度独立计算）。本环境购买的
资源包供给 `cloudbase` provider（HY3），而 `hunyuan-exp` provider 下所有模型
（turbos/lite/…）都会报 `EXCEED_TOKEN_QUOTA_LIMIT`。`hy3-preview` 是混元新旗舰（MoE），
默认非思考模式，与 Gemini 侧关闭 thinking 的选择对齐。

## 一次性环境设置

大部分可用 CLI 完成（`npm i -g @cloudbase/cli && tcb login` 后）：

```bash
E=poetry-d1gtn4dqt7cf6c57b
tcb env login set --username-login true --anonymous-login true -e $E --yes
tcb env apikey create poetry-web-pk --type publish_key -e $E --yes   # 客户端 accessKey
tcb env domain create "localhost:5173" -e $E --yes                    # 本地开发安全域名
# poems 集合（不存在时借 INSERT 自动建表，再删种子文档）
tcb db nosql execute -e $E --command '[{"TableName":"poems","CommandType":"INSERT","Command":"{\"insert\":\"poems\",\"documents\":[{\"seed\":true}]}"}]'
tcb db nosql execute -e $E --command '[{"TableName":"poems","CommandType":"DELETE","Command":"{\"delete\":\"poems\",\"deletes\":[{\"q\":{\"seed\":true},\"limit\":1}]}"}]'
```

仅控制台能做的三件事：
1. **AI 开发工具页 → 启用模型** 并确保 **token 资源包**落在本环境（按 provider 分桶！）。
2. **身份认证 → 用户管理 → 创建用户**：应用账号（如 `poetry-app`），填入 `.env.cloudbase`。
3. 静态托管开通（个人版默认已开）。

## 部署命令

```bash
npm run build:cloudbase                     # tsc -b && vite build --mode cloudbase
tcb hosting deploy dist / -e poetry-d1gtn4dqt7cf6c57b
tcb fn deploy hitl-log -e poetry-d1gtn4dqt7cf6c57b --force   # 云函数变更时
```

冒烟测试云函数（期望 `{"ok":true}`，`tcb fn log hitl-log` 可查）：

```bash
tcb fn invoke hitl-log -e poetry-d1gtn4dqt7cf6c57b \
  --params '{"inputText":"冒烟测试","provider":"hunyuan","model":"hy3-preview","totalRounds":1,"isFullyValid":false}'
```

本地开发：`npm run dev:cloudbase`（需 `localhost:5173` 在安全域名内）。

## 排障（按实际踩坑排序）

1. **`ACTION_FORBIDDEN`（403）** → 以匿名身份调用了大模型 API。网关默认拒绝匿名调用 `ai`
   资源；确认前端走的是 `signInWithPassword` 应用账号登录，且账号存在、密码正确。
2. **`EXCEED_TOKEN_QUOTA_LIMIT`（429）** → 当前 provider/模型的 token 桶没有额度。
   资源包按 provider 分桶：确认购买的包覆盖 `cloudbase` provider（hy3-preview），
   而不是只有 `hunyuan-exp`。换模型前先用管理 API Key 直接 curl 网关验证。
3. **`AI_MODEL_NOT_FOUND`（404）** → provider 或模型名不存在（如 `hunyuan-open`）。
4. **登录失败 / CloudBase 初始化失败** → 用户名登录方式未开启、安全域名缺失当前域名、
   或 accessKey（publishable key）失效。
5. 页面未更新 → CDN 缓存数分钟，`curl -H "Cache-Control: no-cache"` 或无痕模式验证。
6. 云函数部署报 runtime 不支持 → `cloudbaserc.json` 的 `Nodejs18.15` 降级 `Nodejs16.13`。
7. SDK 升级注意：`@cloudbase/js-sdk` 与 `@cloudbase/ai` 已精确锁定同版本（3.6.2），
   必须一起升级（后者仅为让 AI 类型能被 tsc 解析，缺失会静默降级为 `any`）。
8. `KnowledgeSet_not_exist` → `collectionView` 传的是控制台**显示名**（如 `poetry-corpus`），
   知识库 search API 只认**知识库 ID**（如 `poetrycorpus_c2de`，控制台知识库详情页可查，或
   建库时 CLI/API 返回值）。报错会把请求原样回显（`CollectionView:"poetry-corpus"
   Search:{Content:... Limit:...}`），据此可确认是名称传错而非请求体结构错。
9. 知识库 embedding/检索计费桶：**已确认（2026-07-06 Sheng 账单/用量核对）走 `cloudbase`
   provider 的 token 资源包** —— 与 hy3-preview 对话同桶扣减，无独立计费项。含义：
   检索也消耗对话额度，资源包耗尽时对话与 RAG 一起失效（对话报
   `EXCEED_TOKEN_QUOTA_LIMIT`，rag-retrieve 返回空 results 静默回退，见第 10 条）。
10. **rag-retrieve 返回空 results** → `tcb fn log rag-retrieve` 看 console.error：
    `ACTION_FORBIDDEN`=API Key 失效/被删；`KnowledgeSet_not_exist`=KB_NAME 传的不是知识库
    ID（见第 8 条）；环境变量是字面量 `{{env.KB_API_KEY}}`=部署时 CLI 没读到 `.env`
    （见知识库 RAG 节）。客户端对空 results 静默回退无参照生成 —— 页面不报错，
    只是没有"参考诗句"。
11. **知识库检索客户端直连 403** → 属预期：`knowledge` 资源对客户端（含注册用户）
    一律默认拒绝，必须走云函数中继。

## 知识库 RAG（rag-retrieve 中继）

CloudBase 侧检索走**知识库**（AI+ 平台托管 RAG，底层腾讯向量库 TCVDB）。
知识库控制台显示名 `poetry-corpus`，语料由 `npm run build:kb` 生成（一诗一节 md，标题行
`## 标题 · 作者（朝代）` 是 chunk 解析契约），控制台一次性上传两个 `.md` 文件
（`唐诗三百首.md`、`宋词三百首.md`）。

**名称 ≠ ID（踩坑）**：调 `/v1/knowledge/search` 时 `collectionView` 字段必须填**知识库
ID**（本环境为 `poetrycorpus_c2de`），传显示名 `poetry-corpus` 会返回
`KnowledgeSet_not_exist`（见排障第 8 条）。`.env` 里的 `KB_NAME` 存的就是这个 ID，命名
沿用历史习惯但取值是 ID，Task 4 的中继函数直接透传即可，不要按名称重新解析。

**为什么经云函数中继**：`knowledge` 资源对客户端（含注册用户）一律
`ACTION_FORBIDDEN`，仅管理端 API Key 可调 —— 与 `ai` 资源（注册用户放行）不同。
密钥经函数环境变量注入（cloudbaserc 的 `{{env.*}}` 读 gitignored `.env`），绝不入库。

### 已探明的 API 结构（2026-07-06 实测，`poetrycorpus_c2de`）

请求 `POST https://{env}.api.tcloudbasegateway.com/v1/knowledge/search`，
`Authorization: Bearer {管理端 API Key}`：

```json
{"collectionView": "poetrycorpus_c2de", "search": {"content": "秋夜", "limit": 3}}
```

响应 200（`思乡`/`秋夜`/`明月` 三次探针结构一致；下方为 `秋夜` 查询，截取第一个 chunk，
`documents` 数组本身另有 2 条同构结果省略）：

```json
{
  "data": {
    "documents": [
      {
        "score": 0.8837692,
        "data": {
          "text": "## 秋夜曲 · 王涯（唐）\n\n桂魄初生秋露微，轻罗已薄未更衣。\n银筝夜久殷勤弄，心怯空房不忍归。\n\n",
          "startPos": 18205,
          "endPos": 18256,
          "pre": ["...（上一个 chunk 全文，同 text 结构）"],
          "next": ["...（下一个 chunk 全文，同 text 结构）"],
          "paragraphTitle": "秋夜曲 · 王涯（唐）",
          "allParentParagraphTitles": ["唐诗三百首", "秋夜曲 · 王涯（唐）"]
        },
        "documentSet": {
          "documentSetId": "1523467440225918976",
          "documentSetName": "8zhdi7bfmsmm.md",
          "fileTitle": "唐诗三百首.md",
          "fileMetaData": "{}"
        }
      }
    ]
  },
  "requestId": "1c0d7ee8-97b0-47a0-b73f-7d4587d0483f"
}
```

**字段映射（Task 4 的响应解析以此为准）**：
- chunk 数组路径：`data.documents`（数组，长度 = 请求的 `limit`，可能更少）。
- 相似度分数：`documents[i].score`（浮点，越大越相似，未见归一化说明，观测范围
  0.7～0.88；不要假设 0～1 之外或余弦距离语义，按"越大越相关"的相对排序使用即可）。
- chunk 正文：`documents[i].data.text`（含 `## 标题 · 作者（朝代）` 标题行 + 正文，
  与语料 md 的一节原文一致，可直接注入生成 prompt）。
- 来源文件名：`documents[i].documentSet.fileTitle`（如 `唐诗三百首.md`，人类可读的原始
  文件名）—— **不要用** `documentSet.documentSetName`，那是控制台生成的内部随机文件名
  （如 `8zhdi7bfmsmm.md`），与上传时的文件名无关。
- 另有 `data.pre`/`data.next`（相邻 chunk 全文数组，未用于本项目，扩展上下文可用）、
  `data.paragraphTitle`（等于 text 首行标题，去掉 `## ` 前缀）、
  `data.allParentParagraphTitles`（层级路径：`[集名, 标题]`）、`documentSet.documentSetId`
  （内部 ID）、`documentSet.fileMetaData`（本次观测恒为 `"{}"`）。
- 失败响应结构（如传错 `collectionView`）：`{"requestId": "...", "code": "FAILED_OPERATION",
  "message": "rpc error: ... KnowledgeSet_not_exist ..."}`，HTTP 状态码仍是 200 —— 中继函数
  判断成功/失败要看 body 里的 `code`/`data` 字段，不能只看 HTTP status。

### 控制台入口（2026-08-10 核对）

知识库**不是**左侧独立菜单项，而是 **AI+ 页面下的一个 tab**（`#/ai?tab=knowledge`）——
这是它两次都很难找的原因。直达链接：

```
https://tcb.cloud.tencent.com/dev?envId=poetry-d1gtn4dqt7cf6c57b#/ai?tab=knowledge&knowledge=1&name=poetrycorpus_c2de
```

菜单路径：`tcb.cloud.tencent.com/dev` →（右上角选中环境 `poetry-d1gtn4dqt7cf6c57b`）→
左侧 **AI+** → **知识库** tab → `poetry-corpus`。

> 顺带一提：URL 里的 `name=poetrycorpus_c2de` 就是**知识库 ID**（不是显示名）。
> 万一 `.env` 里的 `KB_NAME` 丢了，从这个地址栏里就能捞回来 —— 比翻详情页快。
> 腾讯侧控制台改版不算罕见，若上面的链接失效，请顺手更新本节。

### 一次性建库步骤

1. `npm run build:kb` 生成 `code/miniprogram-api/kb/*.md`（gitignored，产物可随时重生成）。
2. AI+ 平台（入口见上节）创建知识库 `poetry-corpus`，上传 md，等解析
   完成，并记下**知识库 ID**（本环境为 `poetrycorpus_c2de`，API 只认它）。
3. `tcb env apikey create <名字> -e $E --json` 创建管理端 API Key，连同
   `KB_NAME=<知识库 ID>` 写入 gitignored `.env`（供 cloudbaserc `{{env.*}}` 部署注入）。
4. `tcb fn deploy rag-retrieve -e $E --force`，`tcb fn detail` 确认环境变量为真实值。

**计费**：知识库 embedding/检索走 `cloudbase` provider 的 token 资源包，与 hy3-preview
对话同桶（2026-07-06 账单/用量核对确认，见排障第 9 条）。

### 更新语料（重新上传）

语料更新是**纯手工**操作：`tcb` CLI 没有 knowledge 子命令，网关也只暴露
`/v1/knowledge/search`（2026-08-10 实测，其余 document 管理端点一律 404）。

1. `npm run build:kb` 重新生成 `code/miniprogram-api/kb/*.md`（当前 4 个文件：唐诗三百首、宋词三百首、
   全宋词、全唐诗；58+22 个分片要拉，约几分钟）。
2. **先把知识库里现有文档全部删掉**，再上传新文件。
   ⚠️ **上传是叠加不是替换** —— 漏删就会让重复 chunk 挤占那 100 条召回名额，
   而召回名额正是这套架构里最稀缺的资源（`battle-retrieve` 只能全局召回后再按作者过滤）。
   控制台列表显示的是内部随机文件名（如 `8zhdi7bfmsmm.md`），**要按 `fileTitle` 列辨认**。
3. 等**全部**文档解析完成再测。解析完成前 chunk 不可检索，早测会误判成上传失败。
4. **不需要**重新部署云函数：知识库 ID 没变，`KB_NAME` / `.env` / `rag-retrieve` /
   `battle-retrieve` 全都不用动。解析一完成即刻生效 —— **包括线上已发布的小程序**，
   无需发版。
5. 按下面的脚本验收。判据：**四位出场诗人都不能有空召回**
   （fail-open 会把空召回静默变成"无参照生成"，不会报错，所以必须主动测）。

```bash
set -a && . ./.env && set +a
for a in 李白 白居易 苏轼 李清照; do
  printf "%-8s" "$a"
  curl -s -m 40 -X POST "https://poetry-d1gtn4dqt7cf6c57b.api.tcloudbasegateway.com/v1/knowledge/search" \
    -H 'Content-Type: application/json' -H "Authorization: Bearer $KB_API_KEY" \
    -d "{\"collectionView\":\"$KB_NAME\",\"search\":{\"content\":\"秋夜思乡\",\"limit\":100}}" \
  | python3 -c "
import sys,json,re
docs=json.load(sys.stdin).get('data',{}).get('documents',[])
n=sum(1 for d in docs if (m:=re.match(r'^##\s*.+?\s*·\s*(.+?)(?:（|\()', d['data']['text'])) and m.group(1).strip()=='$a')
print(f'召回 {len(docs)} 条，命中 {n} 条', '❌ 空召回' if n==0 else '')"
done
```

> **别用 `grep -o "· 李白（" | wc -l` 数**（踩过）：每个 document 还带着
> `data.pre` / `data.next` 两个相邻 chunk 的全文，grep 会把它们一起数进去 ——
> 实测同一次查询 grep 给出 40，实际命中只有 8。必须按 `data.text` 逐条解析。

语料配比的来龙去脉、历次实测数据、以及"召回率随语料占比走、~5% 是零空召回下限"这个
结论，见 `DATA-INVENTORY.md` §2.1。**只加不减会把语料推偏，务必按诗人配平。**

## 维护注意

- 应用账号是公开凭据：任何人可提取并消耗 token，预付资源包封顶即为止损；若此形态转正，
  需换真实登录 + 预算闸门。HITL 的 `clientId` 在此形态下恒为同一 uid，实验期可接受。
- 调试用的管理 API Key（控制台/CLI 创建）绝不能进入前端代码或版本库；用完可删除轮换。

## 混元 vs Gemini 对比评测协议

> 注：两侧 RAG 检索源不同（Gemini=gemini-embedding-001+Firestore，混元=知识库/腾讯
> 向量库），参照句不会相同 —— 本对比是"技术栈 vs 技术栈"，而非纯模型对比。

两个部署（Firebase 站点 = Gemini `gemini-2.5-flash`；CloudBase 站点 = 混元 `hy3-preview`）
上，用**同一组输入、同一诗体（五绝）**各生成一次。指标读页面迭代报告（或两侧 `poems`
集合，记录带 `provider`/`model` 字段）：

- **首轮错误数**：第 1 轮引擎校验的错误条数（模型的裸格律能力）
- **totalRounds**：达到合格（或放弃）用的轮数
- **isFullyValid**：最终是否完全合格

### 固定输入集

1. 夜深了，窗外下着小雨，我想起了远方的家人。
2. 春天的公园里花开满地，孩子们在草地上奔跑嬉戏。
3. 加班到深夜，走出办公楼，城市的霓虹依旧闪烁，心里却空落落的。
4. 站在山顶看日出，云海翻腾，心胸豁然开朗。
5. 老朋友要出国了，我们在机场道别，不知何时再见。
6. 秋天的傍晚，落叶铺满小路，一个人散步，想起许多往事。
7. 江边的渔船在夕阳下缓缓归来，渔火点点。
8. 冬夜围炉煮茶，与家人闲话家常，温暖而满足。

### 结果记录

| # | Gemini 首轮错误 | Gemini 轮数 | Gemini 合格 | 混元 首轮错误 | 混元 轮数 | 混元 合格 |
|---|---|---|---|---|---|---|
| 1 |  |  |  |  |  |  |
| 2 |  |  |  |  |  |  |
| 3 |  |  |  |  |  |  |
| 4 |  |  |  |  |  |  |
| 5 |  |  |  |  |  |  |
| 6 |  |  |  |  |  |  |
| 7 |  |  |  |  |  |  |
| 8 |  |  |  |  |  |  |

结论（跑完后填写）：
