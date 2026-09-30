# 小程序 CloudBase 迁移：个人账号 → 公司账号

**背景**：小程序的服务器端目前跑在**个人**腾讯云账号的 CloudBase 环境
`poetry-d1gtn4dqt7cf6c57b` 上，需要迁到**公司**账号下的新环境。

**这不是账号换绑，是重新搭建（re-provision）。** CloudBase 没有跨账号环境迁移能力；
官方的"换绑"要求源账号下**销毁全部环境**，而本环境与另一个项目共用（bucket
`706f-…`、云函数 `reads-security-check` 及一批 `reads_*` / `sys_*` / `relation_*` 集合），
不可能销毁。所以新环境要从零建起。

**TokenHub API Key 不参与迁移** —— 两个账号各自保留自己的 key（已确认）。因此本迁移
**不涉及 key 轮换或重签**。

**不涉及小程序主体变更** —— 客户端走 `@cloudbase/js-sdk` 的 HTTPS 调用，不走 `wx.cloud`，
所以 CloudBase 账号与微信小程序账号是解耦的。

---

## 1. 依赖清单（个人环境实测快照）

> 采集时间 2026-09-29，账号为**个人**账号。这份清单就是新环境要复刻的全部内容。

### 1.1 环境

| 项 | 值 |
|---|---|
| 环境 ID | `poetry-d1gtn4dqt7cf6c57b` |
| 环境名称 | `poetry` |
| 套餐 | 个人版 |
| 地域 | `ap-shanghai` |
| 类型 | `baas` |
| 付费模式 | `prepayment`（**预付费，会到期**） |
| 创建时间 | 2026-07-05 22:31:43 |
| **到期时间** | **2026-10-05 23:59:59** |

### 1.2 云函数（5 个，全部 `Nodejs18.15`）

配置与仓库 `cloudbaserc.json` **完全一致**（已逐项核对）：

| 函数 | 内存 | 超时 | handler | 环境变量 |
|---|---|---|---|---|
| `battle-generate` | 256 MB | 130 s | `index.main` | `TOKENHUB_API_KEY` |
| `battle-complete` | 256 MB | 130 s | `index.main` | `TOKENHUB_API_KEY` |
| `battle-retrieve` | 128 MB | 15 s | `index.main` | `TOKENHUB_API_KEY`（**2026-09-29 起改**，原为 `KB_API_KEY`/`KB_NAME`） |
| `battle-log` | 128 MB | 10 s | `index.main` | 无 |
| `battle-history` | 128 MB | 10 s | `index.main` | 无 |

**全部无触发器**（纯 SDK 调用，无需 HTTP 路由）。
`battle-retrieve` 的 `installDependency: false`（只用内建 `fetch`），其余为 `true`。

> ⚠️ `battle-generate` / `battle-complete` 的 `@cloudbase/node-sdk` 必须留在各自
> `package.json` 的 `dependencies` 里。本地能跑但漏声明，部署后每次冷启动都会
> `Cannot find module`。

### 1.3 数据库（2 个集合，本项目实际使用）

| 集合 | 文档数 | 权限（实测） | 用途 |
|---|---|---|---|
| `battle_poems` | 148 | `private` | HITL 日志，按 `battleId` 聚合成"我的诗" |
| `battle_rate_limits` | 32 | `private` | 每 clientId 每日 150 次的预算计数 |

**索引：无。** 两个集合都只有默认的 `_id_`。代码里的
`.where({openId}).orderBy('createdAt','desc')` 在 CloudBase 的文档型数据库
（MongoDB 底座）上走全表扫描即可，**不像 Firestore 那样需要复合索引**。
（`docs/DATA-INVENTORY.md` §1.2 提到的向量索引是 Firebase 侧 `poem_lines` 的，与此无关。）

> ⚠️ **`docs/deployment/SETUP.md` §2 写的是"权限：所有用户读写均拒绝"，实测不符**
> —— 两个集合实际是 `private`（"读取和修改本人数据"）。因为所有客户端共用同一个
> 注册用户，`private` 在这里并不比"拒绝"更宽松（云函数走管理端、绕过规则，
> 而客户端根本不直接读写这两个集合）。但文档描述应当改正。

### 1.4 知识库（**不再需要迁移**）

> **2026-09-29 改定：新环境不建知识库。** 小程序检索改为自建向量索引（随 `battle-retrieve`
> 打包），因此本节记录的知识库不再是迁移项 —— 但**旧环境的知识库别删**，线上 v1.02 还在读它
> （见 `docs/DATA-INVENTORY.md` §2）。

原个人环境的知识库快照，仅供理解旧实现：

| 项 | 值 |
|---|---|
| 知识库 ID（`collectionView` 要传这个） | `poetrycorpus_c2de` |
| 控制台显示名 | `poetry-corpus`（**传这个会 `KnowledgeSet_not_exist`**） |
| 语料 | 4 个 md / **978 首** |
| embedding | AI+ 平台托管（TCVDB），模型不可见不可选 |
| `KB_API_KEY` | **环境级**，跨环境不可用（`INVALID_CREDENTIALS ... does not match current EnvID`），且 CLI 签不出来（`tcb env apikey create` 只支持 `publish_key`），必须在控制台签发 —— 这也是弃用它的原因之一 |

**语料来源**：`code/miniprogram-api/kb/*.md`（**已提交进 git**，见 §2.3），
生成脚本 `npm run build:kb`（`code/miniprogram-api/scripts/buildKbFiles.ts`）。
切分契约是每个 chunk 的标题行 `## 标题 · 作者（朝代）`，改格式必须同步改
`code/miniprogram-api/scripts/corpusParse.ts` 并跑 `npm run test`。

### 1.5 用不到的资源（无需迁移）

逐项核过，以下都存在但**本项目一个都不用**：

- **对象存储** bucket `706f-…-1305558252` —— 属于另一个项目，且小程序不碰存储。
- **静态托管** `…tcloudbaseapp.com` —— 小程序不用（那是已退役的 CloudBase Web flavor 用的）。
- **HTTP 访问路由** —— `tcb routes list` 返回**空**。客户端走 SDK 的 `callFunction`。
- **网关鉴权策略** —— `tcb policy list` / `policy get` 均为**空**，无自建 Rego 策略。
- **CORS 域名** —— 仅存储相关，与小程序无关（小程序不受浏览器 CORS 约束）。

### 1.6 客户端硬编码（**改这 4 个常量是迁移的客户端全部代价**）

`code/miniprogram/src/services/battleService.ts`：

| 常量 | 原值（个人环境） | 现值（公司环境，2026-09-29 已切换） |
|---|---|---|
| `ENV_ID` | `poetry-d1gtn4dqt7cf6c57b` | `ruisitongda-d6geyeqwh9c6b45a1` |
| `ACCESS_KEY` | 旧环境 publish key | 新签发的 publish key（key 名 `poetry-miniprogram`，有效期至 2099） |
| `TCB_USER` | `poetry-app` | `poetry-app`（新环境重建的同名用户，uid `2076631538902396930`） |
| `TCB_PASSWORD` | —— | 重设的 28 字符随机密码 |

> 后两个值**只存在于 `battleService.ts` 里**（客户端常量，本就随包发布，这是既有设计）。
> 重新签发 publish key 用 `tcb env apikey create <名字> --type publish_key -e <envId>` ——
> 注意 `--type` 默认是 `api_key`，而 `api_key` 类型**尚未开放**，必须显式传 `publish_key`；
> 且 key 的值**只在创建时返回一次**，`tcb env apikey list` 只显示掩码，所以要当场存好。

`cloudbase.init()` 必须带 `timeout: 120000`（SDK 默认 15 s，远短于 LLM 生成耗时）。

---

## 2. 迁移步骤

### 2.1 前置：先续费，别赌

个人环境 **2026-10-05 23:59:59 到期**。迁移 + 微信审核（1–7 天）在 6 天内跑完不安全，
**先续费**（`tcb env renew --env-id poetry-d1gtn4dqt7cf6c57b --duration 1`，
不加 `--yes` 以便先看到价格），再从容迁移。续费期间旧环境保持线上可用，
新环境建好、验好再切客户端，可以做到**零停机**。

### 2.2 选定环境（公司账号）

```bash
tcb logout && tcb login          # 切到公司账号
tcb env list                     # 确认 envId
```

**实际决定（2026-09-29）：不新建，改用公司账号下已有的 `ruisitongda-d6geyeqwh9c6b45a1`。**
（曾短暂新建过一个 `poetry-*` 环境，已弃用。）`cloudbaserc.json` 的 `envId` 已指向它。

账号是否正确，用 AppId 判断，**不要靠 `env list` 的输出**：

| 账号 | AppId | OwnerUin |
|---|---|---|
| 个人（旧） | `1305558252` | `100017736756` |
| 公司（新） | `1453494094` | `100050660966` |

```bash
tcb api cam GetUserAppId        # 输出里的 AppId 就是当前登录账号
```

### 2.3 部署云函数

`cloudbaserc.json` 的 `envId` 已指向目标环境，但 **`battle-retrieve` 的向量索引是 gitignored
的构建产物，部署前必须先生成**（否则线上函数每次调用都静默返回空参照）：

```bash
set -a && . ./.env && set +a     # 必须！见下方警告
npm run build:index              # 生成 battle-retrieve/corpus/（约 3.8 MiB）
for f in battle-generate battle-complete battle-retrieve battle-log battle-history; do
  tcb fn deploy $f -e ruisitongda-d6geyeqwh9c6b45a1 --force
done
```

> ⚠️ **`cloudbaserc.json` 用 `{{env.TOKENHUB_API_KEY}}` 模板注入环境变量。**
> 如果部署时 shell 里没有这个变量，部署**不会报错**，但会把线上函数的环境变量
> 刷成空字符串 —— 表现为四个诗人全部报"API Key 未配置"。所以先 `source .env`。
> `battle-retrieve` 现在也依赖这个变量（用于算查询向量），同样受影响。

> ⚠️ `tcb fn detail <name>` 会**明文回显环境变量的值**。在共享终端里别直接跑，
> 或者跑完注意清屏。

部署后逐个验证（四个诗人都不能空召回）：

```bash
for a in 李白 白居易 苏轼 李清照; do
  tcb fn invoke battle-retrieve -e ruisitongda-d6geyeqwh9c6b45a1 \
    -d "{\"text\":\"秋夜思乡\",\"author\":\"$a\",\"topK\":3}"
done
```

期望：每位诗人 3 条，`distance` 在 0.3–0.5 之间。空数组说明索引没打包进去或
`TOKENHUB_API_KEY` 没注入。

### 2.4 建集合

```bash
E=<新环境ID>
tcb db nosql execute -e $E --command '[{"TableName":"battle_rate_limits","CommandType":"INSERT","Command":"{\"insert\":\"battle_rate_limits\",\"documents\":[{\"seed\":true}]}"}]'
tcb db nosql execute -e $E --command '[{"TableName":"battle_poems","CommandType":"INSERT","Command":"{\"insert\":\"battle_poems\",\"documents\":[{\"seed\":true}]}"}]'
```

**不需要建索引。** 权限设为 `private` 或"拒绝所有客户端"均可（两者在此等效）。

> 全空集合是不行的 —— `battle-log` 会返回 `Db or Table not exist`（客户端静默忽略），
> `battle-generate` 的 `checkBudget()` 是 fail-open（fail-open 意味着集合缺失时
> **每日预算直接失效且无任何日志**）。

### 2.5 ~~建知识库并上传语料~~（**已取消**）

原计划要在这里人工建知识库、上传 4 个 md、签发新的 `KB_API_KEY`。
2026-09-29 改为自建向量索引后，**这一步整个消失** —— 语料索引由 `npm run build:index`
生成并随 `battle-retrieve` 一起部署（见 §2.3），全程无控制台环节。

这正是改自建的收益之一：原方案每一步都依赖人工且无法在 CI 里复现。

### 2.6 建应用用户 + 签发新的发布密钥 ✅ 2026-09-29

新环境要重建那个固定注册用户，并重新生成 publishable key（`ACCESS_KEY`）。
（这是当年踩过的坑：网关默认拒绝匿名用户访问，所以必须有一个真实登录用户。）

**两步都是 CLI 可做的，不必开控制台**：

```bash
E=ruisitongda-d6geyeqwh9c6b45a1
tcb user create poetry-app --password '<密码>' -e $E
tcb env apikey create poetry-miniprogram --type publish_key -e $E
```

> ⚠️ 密码**不能以特殊字符开头** —— 否则报 `API_ERROR: Password cannot start with
> special character`（`exit_code: 5`，且提示只有一句"请检查参数是否正确"）。

验证签发结果是否属于目标环境（publish key 是 JWT，第二段可直接解出）：

```bash
node -e 'const k=process.argv[1];console.log(JSON.parse(Buffer.from(k.split(".")[1],"base64")))' "$KEY"
# 关注 project_id / meta.platform=PublishableKey / scope=anonymous
```

### 2.7 改客户端（4 个常量）✅ 2026-09-29

`code/miniprogram/src/services/battleService.ts` 的 `ENV_ID` / `ACCESS_KEY` /
`TCB_USER` / `TCB_PASSWORD` 换成新环境的。**这一步必须重新发布小程序。**

改完先本地验一遍，不要直接上传：

```bash
cd code/miniprogram && npm run build:weapp
grep -rl "ruisitongda-d6geyeqwh9c6b45a1" dist/     # 新 env 进包
grep -rl "poetry-d1gtn4dqt7cf6c57b" dist/          # 应为空 —— 否则有硬编码残留
grep -o "enableShareAppMessage=!0" dist/pages/index/index.js   # 分享开关别回归
```

更早一步还可以只验凭据本身（不必打包）：用 publish key + 用户名密码打鉴权接口，
期望返回 `access_token`：

```bash
curl -s -X POST "https://$E.api.tcloudbasegateway.com/auth/v1/signin" \
  -H "Content-Type: application/json" -H "Authorization: Bearer $KEY" \
  -d '{"username":"poetry-app","password":"<密码>"}'
```

这一步价值很高：**鉴权失败是最容易被误诊的故障**（见 §2.8 的域名警告），
先在这里排除掉，就不会把域名问题误当成账号问题。

### 2.8 微信后台配请求合法域名（**两个** host）

| 类型 | 域名 |
|---|---|
| request | `https://ruisitongda-d6geyeqwh9c6b45a1.api.tcloudbasegateway.com`（鉴权 `/auth/v1/signin`） |
| request | `https://ruisitongda-d6geyeqwh9c6b45a1.ap-shanghai.tcb-api.tencentcloudapi.com`（其余 API） |
| socket | `wss://tcb-ws.tencentcloudapi.com` |

TokenHub 域名**不要**加 —— 它只被云函数服务端调用。

> ⚠️ **旧环境的两个 host 现在不能删。** 线上 v1.02 的客户端解析的仍是
> `poetry-d1gtn4dqt7cf6c57b.*`，把它们从白名单里拿掉，等于立刻打断所有尚未更新的用户
> —— 表现与漏配新域名完全一样（`request:fail url not in domain list` → SDK 报成
> `[CloudBase Auth] 操作失败`）。控制台每月修改次数有限，值得批量，但**要批量的是新增、
> 不是删除**：旧 host 等新版发布、v1.02 长尾走完之后再单独删一次。

> 漏配 `tcloudbasegateway` 的表现极具误导性：`signInWithPassword` 报
> `[CloudBase Auth] 操作失败` / `category=UNKNOWN`，SDK 硬编码提示"检查认证配置"，
> 而真正的错误（`{"errMsg":"request:fail url not in domain list"}`）只有 patch
> `wx.request` 才看得到。**不要靠 grep 产物包来确认这两个域名** —— SDK 里两个字符串
> 都在，搜哪个中哪个；要看运行时真实 URL。

### 2.9 验证 & 切流

1. DevTools 关掉"不校验合法域名"，或直接真机预览。
2. 走一遍完整对局：4 位诗人是否都出诗、RAG 是否命中（`GenerationPanel` 有参照行）、
   "我的诗"是否能分组。
3. 全部通过后再上传审核发布。

---

## 3. 顺序与风险

**可以零停机**：旧环境续费后继续服务线上 v1.02；新环境建好并验证通过后，
才改客户端常量 + 重新发布。无需先下线。

**唯一的不可逆点是发布**：一旦新版小程序过审，用户的客户端就指向新环境了。
所以 §2.9 的验证必须在**提交审核之前**做完。

**发布之后才能做的事**（两件，都要等 v1.02 的长尾走完）：

1. 旧环境的知识库 `poetry-corpus` 至此再无读取方，可以删除 —— 在那之前删，只会让线上
   v1.02 静默失去 grounding（检索是 fail-open，不会报错），见 `docs/DATA-INVENTORY.md` §2。
2. 微信后台白名单里旧环境的两个 host 可以删（见 §2.8 的警告）。

**本次迁移不涉及**：TokenHub key、微信主体、Firestore、Firebase，
以及个人环境里另一个项目的资源（bucket `706f-…`、云函数 `reads-security-check`）。

---

## 4. 进度（2026-09-29）

| 步骤 | 状态 |
|---|---|
| §2.1 旧环境续费 | ⏸ 未做 —— 旧环境 **2026-10-05 23:59:59 到期**，线上 v1.02 还在跑它 |
| §2.2 选定公司环境 | ✅ `ruisitongda-d6geyeqwh9c6b45a1` |
| §2.3 部署 5 个云函数 | ✅ 配置与旧环境逐项核对一致；`battle-retrieve` 已切到自建向量索引并实测四位诗人零空召回 |
| §2.4 建集合 | ✅ `battle_poems` / `battle_rate_limits`，权限 `private` |
| §2.5 建知识库 | ✅ 已取消（改为自建索引） |
| §2.6 应用用户 + 发布密钥 | ✅ 用户 `poetry-app` + publish key `poetry-miniprogram`；已实测鉴权返回 `access_token` |
| §2.7 改客户端 4 个常量 | ✅ 已改；`npm run build:weapp` 通过，包内新 env 存在、旧 env 无残留，主包 1.67 MiB |
| §2.8 微信请求合法域名 | ✅ 2026-09-29 已加新 host；旧 host **保留中**（现在就删会打断线上 v1.02，见 §2.8 警告） |
| §2.9 验证 & 发布 | ❌ 未做 |
