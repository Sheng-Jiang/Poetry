# CloudBase 部署指南（混元实验形态）

## 这是什么

同一个 SPA 的第二种构建形态：`vite --mode cloudbase` 读取 `.env.cloudbase`（`VITE_AI_PROVIDER=hunyuan`），
`src/services/aiProvider.ts` 据此在构建期切换到 `hunyuanService.ts` —— 浏览器端直连腾讯混元
（provider `cloudbase` / 模型 `hy3-preview`，实测默认不思考、首字约 2s）。
Firebase/Gemini 仍是默认形态（`npm run build`），两者互不影响。

- 环境：`poetry-d1gtn4dqt7cf6c57b`（个人版，地域 ap-shanghai）
- 站点：https://poetry-d1gtn4dqt7cf6c57b-1305558252.tcloudbaseapp.com
- 本形态 RAG 有意返回空（CloudBase 侧无向量检索），生成走无参照路径；HITL 日志经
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

## 维护注意

- 应用账号是公开凭据：任何人可提取并消耗 token，预付资源包封顶即为止损；若此形态转正，
  需换真实登录 + 预算闸门。HITL 的 `clientId` 在此形态下恒为同一 uid，实验期可接受。
- 调试用的管理 API Key（控制台/CLI 创建）绝不能进入前端代码或版本库；用完可删除轮换。

## 混元 vs Gemini 对比评测协议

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
