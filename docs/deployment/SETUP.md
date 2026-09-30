# 诗人大比拼 WeChat Port — Setup Guide

This guide details the steps to set up, deploy, and verify the WeChat Mini Program and CloudBase backend for **诗人大比拼 (Poets' Battle)**.

## Prerequisites

1. **WeChat Mini Program AppID**:
   - Registered as 「为你赋诗一首」, AppID `wx07f6812199ba3045` — already set in
     [miniprogram/project.config.json](file:///Users/sheng/Developer/Poetry/miniprogram/project.config.json).
   - Publishing steps (console setup, domain whitelist, review, release): see
     [PUBLISH.md](../release/PUBLISH.md).

2. **CloudBase CLI**:
   - Installed globally: `npm install -g @cloudbase/cli`
   - Logged in to your Tencent Cloud account: `tcb login`

3. **CloudBase Environment**:
   - Current environment ID: `ruisitongda-d6geyeqwh9c6b45a1` (company account `1453494094`).
   - The previous one, `poetry-d1gtn4dqt7cf6c57b` (personal account `1305558252`), still serves
     the published v1.02 but is no longer the deploy target. Migration state and the remaining
     client-side steps: [CLOUDBASE-MIGRATION.md](./CLOUDBASE-MIGRATION.md).

---

## 1. Cloud Function Deployment

This port introduces 4 new cloud functions to relay LLM queries, retrieval calls, and logging server-side.

### Config Variables (Environment Keys)
Go to the CloudBase console or use local environment injection (gitignored `.env` at repo
root, injected into `cloudbaserc.json`'s `{{env.*}}` placeholders at deploy time). You need
to configure the following environment keys:
- `TOKENHUB_API_KEY`: Tencent Cloud **TokenHub** unified LLM gateway key — get it from
  [console.cloud.tencent.com/tokenhub/apikey](https://console.cloud.tencent.com/tokenhub/apikey).
  One key covers all 4 models below, and is also used by `battle-retrieve` to embed the query
  (`battle-generate` / `battle-complete` / `battle-retrieve`).
- `TOKENHUB_BASE_URL`: optional override, defaults to `https://tokenhub.tencentmaas.com/v1`
  in code if unset.

> `KB_API_KEY` / `KB_NAME` are **no longer used**. Until 2026-09-29 `battle-retrieve` searched
> the CloudBase 知识库; it now scores against a vector index built into the function by
> `npm run build:index`. That index is gitignored — regenerate it before deploying
> `battle-retrieve`, or the function fails open to "no references" on every call.

#### The 4 LLM suppliers

All 4 poets are driven by different models routed through the same TokenHub gateway. Model
IDs are **account-specific service names**, not each vendor's public model name — if you see
`不支持的模型` or a blanket 401 from all 4, the account's enabled model list has likely
changed; check
[console.cloud.tencent.com/tokenhub/inference](https://console.cloud.tencent.com/tokenhub/inference)
and update `MODEL_ROUTES` in both `code/miniprogram-api/functions/battle-generate/index.js` and
`battle-complete/index.js` (kept identical — update both), plus `ModelId`/`MODELS` in
`code/miniprogram/src/services/poets.ts` to match.

| Poet slot | Supplier | Model ID (as of 2026-09-29) | Reasoning-mode override |
|---|---|---|---|
| 混元 | Tencent Hunyuan | `hy3` | `thinking: { type: 'disabled' }` |
| 通义 | Alibaba Qwen | `qwen3.5-plus` | `enable_thinking: false` |
| DeepSeek | DeepSeek | `deepseek-v4-pro-202606` | `thinking: { type: 'disabled' }` |
| 智谱 | Zhipu GLM | `glm-5.2` | `thinking: { type: 'disabled' }` |

**All four default to a reasoning mode, and the off-switch differs per model.** Measured
2026-09-29 on this gateway, same 七绝 prompt: `hy3` 47.0s → 2.2s, `deepseek` 37.7s → 2.9s,
and roughly 40× the tokens with reasoning left on.

Only `qwen3.5-plus` takes `enable_thinking`; the other three take `thinking: { type:
'disabled' }`. **The two spellings are not interchangeable, and failing over is asymmetric:**
`hy3` merely *ignores* `enable_thinking` (so it stays slow), whereas `deepseek` given
`enable_thinking: false` reasons **harder** — 188.6s / 11,109 chars in the same test. So when
adding a model, measure both spellings rather than assuming either generalises.

### Deployment Commands
Deploy the new functions from the root folder:

```bash
# Set active environment ID
E=ruisitongda-d6geyeqwh9c6b45a1

# 必须！cloudbaserc.json 用 {{env.TOKENHUB_API_KEY}} 模板注入；
# 缺这个变量不会报错，但会把线上环境变量刷成空字符串。
set -a && . ./.env && set +a

# battle-retrieve 的向量索引是 gitignored 构建产物，部署前必须先生成
npm run build:index

# Deploy battle functions (force updates any existing setup)
tcb fn deploy battle-generate -e $E --force
tcb fn deploy battle-complete -e $E --force
tcb fn deploy battle-retrieve -e $E --force
tcb fn deploy battle-log -e $E --force
tcb fn deploy battle-history -e $E --force
```

---

## 2. Cloud Database Setup

Ensure the following collections are created in your CloudBase Nosql Database:

1. **`battle_rate_limits`**:
   - Tracks per-client daily budgets, keyed by a client-generated `clientId` (all installs
     share one CloudBase login, so `context.OPENID` can't distinguish real users — see
     `battleService.ts`'s `clientId()`).
   - Set permission: **`private`**（"读取和修改本人数据"）. Cloud functions bypass database
     permission rules, and all installs share one CloudBase login, so `private` is not looser
     than "deny all" here — the client never reads these collections directly.

2. **`battle_poems`**:
   - Stores logs of generated battle poems, `openId` field populated from the same `clientId`.
   - Set permission: **`private`**（同上）.

Creation commands (optional if using console):
```bash
tcb db nosql execute -e $E --command '[{"TableName":"battle_rate_limits","CommandType":"INSERT","Command":"{\"insert\":\"battle_rate_limits\",\"documents\":[{\"seed\":true}]}"}]'
tcb db nosql execute -e $E --command '[{"TableName":"battle_poems","CommandType":"INSERT","Command":"{\"insert\":\"battle_poems\",\"documents\":[{\"seed\":true}]}"}]'
```

---

## 3. Mini Program Development

Run local compilation and preview in WeChat Developer Tools.

### Commands

```bash
cd miniprogram
npm install           # Install all Taro & React compilation dependencies
npm run dev:weapp     # Compiles in watch mode for development
npm run build:weapp   # Produces production optimized build in dist/
```

### Steps to Preview
1. Download and open the [WeChat Developer Tools](https://developers.weixin.qq.com/miniprogram/dev/devtools/download.html).
2. Click **Import Project** (导入项目).
3. Select the `dist/` directory or the `miniprogram` root directory (the project configuration points to `./dist`).
4. Set AppID to `touristappid` (or your real AppID).
5. **Under a tourist AppID, open 详情 (Details) → 本地设置 (Local Settings) and check
   "不校验合法域名、web-view（业务域名）、TLS 版本以及 HTTPS 证书"** — a tourist AppID has
   no console access to whitelist CloudBase's domains, so without this every
   cloud call fails opaquely (`CloudBase 初始化失败` with no detail, or a blanket auth
   failure). Real devices need a real AppID with the CloudBase endpoints registered in
   the MP console (开发管理 → 开发设置 → 服务器域名): 请求合法域名
   `https://<envId>.<region>.tcb-api.tencentcloudapi.com`, socket 合法域名
   `wss://tcb-ws.tencentcloudapi.com`. TokenHub is only called server-side by the cloud
   functions — its domain does not belong in the client whitelist. This DevTools toggle
   only affects the local simulator.
6. Open the console, verify Taro launches cleanly. 诗人大比拼 is the app's only page — it
   loads directly, no navigation needed.

### Troubleshooting

- **Blank page on launch**: check the console for a `TypeError` at module load — most likely
  cause is `cloudbase.useAdapters` (plural) being miscalled as `useAdapter`, which throws
  before any UI renders.
- **All 4 poets fail with a generic message despite the cloud function logs
  (`tcb fn log battle-generate -e $E`) showing success**: the client gave up before the
  server responded. Check that `cloudbase.init()` in `battleService.ts` sets an explicit
  `timeout` — the SDK's undocumented default is **15 seconds**, far shorter than LLM
  generation latency.
- **A cloud function throws `Cannot find module '@cloudbase/node-sdk'` on cold start**: its
  `package.json` is missing the dependency declaration (`installDependency: true` in
  `cloudbaserc.json` runs `npm install` against exactly what's declared there, independent of
  what's installed locally).
- **Deployed function changes don't seem to take effect**: local edits to
  `code/miniprogram-api/functions/*` are not live until you `tcb fn deploy <name> -e $E --force` again —
  there's no watch/auto-deploy for cloud functions.
