# 诗人大比拼 WeChat Port — Setup Guide

This guide details the steps to set up, deploy, and verify the WeChat Mini Program and CloudBase backend for **诗人大比拼 (Poets' Battle)**.

## Prerequisites

1. **WeChat Mini Program AppID**:
   - For local development, this project is configured to use the WeChat Tourist ID (`touristappid`).
   - For production, apply for an AppID on the [WeChat Mini Program Console](https://mp.weixin.qq.com). Update `appid` in [miniprogram/project.config.json](file:///Users/sheng/Developer/Poetry/miniprogram/project.config.json) when ready.

2. **CloudBase CLI**:
   - Installed globally: `npm install -g @cloudbase/cli`
   - Logged in to your Tencent Cloud account: `tcb login`

3. **CloudBase Environment**:
   - Shared environment ID: `poetry-d1gtn4dqt7cf6c57b`

---

## 1. Cloud Function Deployment

This port introduces 4 new cloud functions to relay LLM queries, retrieval calls, and logging server-side.

### Config Variables (Environment Keys)
Go to the CloudBase console or use local environment injection (gitignored `.env` at repo
root, injected into `cloudbaserc.json`'s `{{env.*}}` placeholders at deploy time). You need
to configure the following environment keys:
- `TOKENHUB_API_KEY`: Tencent Cloud **TokenHub** unified LLM gateway key — get it from
  [console.cloud.tencent.com/tokenhub/apikey](https://console.cloud.tencent.com/tokenhub/apikey).
  One key covers all 4 models below (`battle-generate`/`battle-complete` only).
- `TOKENHUB_BASE_URL`: optional override, defaults to `https://tokenhub.tencentmaas.com/v1`
  in code if unset.
- `KB_API_KEY`: CloudBase management API Key (for Knowledge Base retrieval)
- `KB_NAME`: CloudBase Knowledge Base ID (the existing `poetrycorpus_c2de`)

#### The 4 LLM suppliers

All 4 poets are driven by different models routed through the same TokenHub gateway. Model
IDs are **account-specific service names**, not each vendor's public model name — if you see
`不支持的模型` or a blanket 401 from all 4, the account's enabled model list has likely
changed; check
[console.cloud.tencent.com/tokenhub/inference](https://console.cloud.tencent.com/tokenhub/inference)
and update `MODEL_ROUTES` in both `cloudbase/functions/battle-generate/index.js` and
`battle-complete/index.js` (kept identical — update both), plus `ModelId`/`MODELS` in
`miniprogram/src/services/poets.ts` to match.

| Poet slot | Supplier | Model ID (as of 2026-07-11) | Reasoning-mode override |
|---|---|---|---|
| 混元 | Tencent Hunyuan | `hy3` | none needed (already fast) |
| 通义 | Alibaba Qwen | `qwen3.5-plus` | `enable_thinking: false` |
| DeepSeek | DeepSeek | `deepseek-v4-pro-202606` | none needed (already fast) |
| 智谱 | Zhipu GLM | `glm-5.2` | `thinking: { type: 'disabled' }` |

Qwen and GLM default to a "thinking"/reasoning mode that can add 50-100s+ of latency for no
quality benefit on this task — the overrides above cut that to roughly 10-25s. If a future
model swap adds a similarly slow "thinking" model, check that vendor's API docs for the
equivalent parameter before assuming it's just slow.

### Deployment Commands
Deploy the new functions from the root folder:

```bash
# Set active environment ID
E=poetry-d1gtn4dqt7cf6c57b

# Deploy battle functions (force updates any existing setup)
tcb fn deploy battle-generate -e $E --force
tcb fn deploy battle-complete -e $E --force
tcb fn deploy battle-retrieve -e $E --force
tcb fn deploy battle-log -e $E --force
```

---

## 2. Cloud Database Setup

Ensure the following collections are created in your CloudBase Nosql Database:

1. **`battle_rate_limits`**:
   - Tracks per-client daily budgets, keyed by a client-generated `clientId` (all installs
     share one CloudBase login, so `context.OPENID` can't distinguish real users — see
     `battleService.ts`'s `clientId()`).
   - Set permission: **All users read/write denied** (cloud functions bypass database permission rules).

2. **`battle_poems`**:
   - Stores logs of generated battle poems, `openId` field populated from the same `clientId`.
   - Set permission: **All users read/write denied**.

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
  `cloudbase/functions/*` are not live until you `tcb fn deploy <name> -e $E --force` again —
  there's no watch/auto-deploy for cloud functions.
