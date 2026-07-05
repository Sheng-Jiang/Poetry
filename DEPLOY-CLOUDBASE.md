# CloudBase 部署指南（混元实验形态）

## 这是什么

同一个 SPA 的第二种构建形态：`vite --mode cloudbase` 读取 `.env.cloudbase`（`VITE_AI_PROVIDER=hunyuan`），
`src/services/aiProvider.ts` 据此在构建期切换到 `hunyuanService.ts` —— 浏览器端直连腾讯混元
（`hunyuan-exp` provider / `hunyuan-turbos-latest`，匿名登录 + publishable key，**无代理、无密钥**）。
Firebase/Gemini 仍是默认形态（`npm run build`），两者互不影响。

- 环境：`stock-d7gjiqgmqf3d3abde`（体验版，地域 ap-shanghai）
- 站点：https://stock-d7gjiqgmqf3d3abde-1305558252.tcloudbaseapp.com
- 本形态 RAG 有意返回空（CloudBase 侧无向量检索），生成走无参照路径；HITL 日志经
  `hitl-log` 云函数写入云数据库 `poems` 集合（客户端安全规则全拒，Admin SDK 绕过）。

## 一次性控制台设置（已完成，换环境时照做）

在 https://tcb.cloud.tencent.com/ 对目标环境：

1. 开通 **AI 能力**（混元；新账号有免费 token 额度，用尽后购买最小 token 资源包）。
2. 身份认证 → 开启**匿名登录**。
3. 环境配置/安全配置 → 访问凭证 → 创建 **publishable key**。
4. **WEB 安全域名**加入 `localhost:5173`（本地开发）与静态托管默认域名。
5. 开通**静态网站托管**。
6. 数据库创建 `poems` 集合，自定义安全规则 `{"read": false, "write": false}`。
7. 把环境 ID / publishable key 填入 `.env.cloudbase` 与 `cloudbaserc.json`
   （这两个值本就打进前端 bundle，属可公开配置，直接提交版本库）。

## 部署命令

```bash
npm i -g @cloudbase/cli && tcb login       # 一次性
npm run build:cloudbase                     # tsc -b && vite build --mode cloudbase
tcb hosting deploy dist / -e stock-d7gjiqgmqf3d3abde
tcb fn deploy hitl-log -e stock-d7gjiqgmqf3d3abde --force   # 云函数变更时
```

冒烟测试云函数：

```bash
tcb fn invoke hitl-log -e stock-d7gjiqgmqf3d3abde \
  --params '{"inputText":"冒烟测试","provider":"hunyuan","model":"hunyuan-turbos-latest","totalRounds":1,"isFullyValid":false}'
# 期望返回 {"ok":true}；tcb fn log hitl-log 可查
```

本地开发：`npm run dev:cloudbase`（需 `localhost:5173` 在安全域名内）。

## 排障（按命中率排序）

1. **安全域名**未含当前访问域名 → SDK 初始化/请求被拒。
2. **匿名登录**未开启 → `CloudBase 初始化失败: …`。
3. **AI 能力**未开通或 token 资源包耗尽 → 生成请求报错。
4. **accessKey 错误/失效** → 初始化失败。
5. 页面未更新 → CDN 缓存，数分钟内刷新，可无痕模式验证。
6. 云函数部署报 runtime 不支持 → `cloudbaserc.json` 的 `Nodejs18.15` 降级为 `Nodejs16.13`。
7. 若初始化在非上海地域环境报 endpoint 错误 → `hunyuanService.ts` 的 `cloudbase.init` 增加
   `region`（当前环境为默认的 ap-shanghai，故未传）。

## 维护注意

- `@cloudbase/js-sdk` 与 `@cloudbase/ai` 已**精确锁定同版本**（3.6.2）：后者仅为让 js-sdk 的
  AI 类型能被 tsc 解析（`skipLibCheck` 下缺失会静默降级为 `any`）。升级必须两个一起升。
- `hitl-log` 对任何持 publishable key 者可调、无频控（与 Firebase 侧 `/api/log` 同类敞口）。
  实验期可接受；若此形态转正，需加预算闸门。
- 体验版环境按资源点计费（每月 3000 点），混元 token 用量另计 —— 实验量级下成本可忽略。

## 混元 vs Gemini 对比评测协议

两个部署（Firebase 站点 = Gemini；CloudBase 站点 = 混元）上，用**同一组输入、同一诗体（五绝）**
各生成一次。指标直接读页面的迭代报告（或两侧 `poems` 集合，记录已带 `provider`/`model` 字段）：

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
