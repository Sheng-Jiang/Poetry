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
Go to the CloudBase console or use local environment injection. You need to configure the following environment keys:
- `HUNYUAN_API_KEY`: Tencent Cloud API secret key for Hunyuan models
- `HUNYUAN_BASE_URL`: Hunyuan API gateway endpoint (default: `https://api.hunyuan.cloud.tencent.com/v1`)
- `MAAS_API_KEY`: API key for model marketplace models (Qwen, DeepSeek, GLM)
- `MAAS_BASE_URL`: Endpoint for MaaS models (default: `https://api.lkeap.cloud.tencent.com/v1`)
- `KB_API_KEY`: CloudBase management API Key (for Knowledge Base retrieval)
- `KB_NAME`: CloudBase Knowledge Base ID (the existing `poetrycorpus_c2de`)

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
   - Tracks per-OPENID daily budgets.
   - Set permission: **All users read/write denied** (cloud functions bypass database permission rules).

2. **`battle_poems`**:
   - Stores logs of generated battle poems.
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
5. Open the console, verify Taro launches cleanly, and navigate to **诗人大比拼** via the view toggle navigation.
