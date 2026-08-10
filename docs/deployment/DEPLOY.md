# 声律华章 - 静态托管与部署指南

当前版本为 **Milestone 1 (纯单机版格律校验网页应用)**。该应用完全在客户端浏览器中运行（零服务器 CPU 计算成本），因此可以使用静态网页托管服务进行**免费部署**。

---

## 后端：Gemini 代理与 HITL 日志 (Cloud Functions)

> 自 Phase A 起，AI 赋诗不再要求用户自带 API Key——前端默认调用同源代理
> `/api/*`（由 Firebase Hosting 重写到 `asia-east1` 的 `api` 云函数），密钥保存在
> 服务端的 Secret Manager 中。每次生成的「输入 → AI 候选 → 最终结果」链路会写入
> Firestore `poems` 集合，作为后续数据飞轮的燃料。

### 1. 一次性：设置 Gemini 密钥（仅你本人可执行）
```bash
firebase functions:secrets:set GEMINI_KEY
# 按提示粘贴你的 Gemini API Key（来自 https://aistudio.google.com/）
```
密钥只存于 Secret Manager，永远不会下发到浏览器。轮换密钥时重复此命令即可。

### 2. 首次部署的前置条件
首次部署云函数时，需确保项目已启用相关 API，且部署所用的服务账号具备权限：
- 启用 API：Cloud Functions、Cloud Run、Cloud Build、Artifact Registry、
  Secret Manager、Firestore。
- 在 [Firestore 控制台](https://console.firebase.google.com/) 创建一个
  **Native 模式** 数据库（区域建议 `asia-east1` 就近）。
- 部署用的服务账号（`FIREBASE_SERVICE_ACCOUNT`）需包含
  `Cloud Functions Admin`、`Cloud Run Admin`、`Service Account User`、
  `Secret Manager Secret Accessor` 等角色。

### 3. 部署（CI 会自动执行，本地手动等价命令）
```bash
npm run build                         # 前端 → dist/
npm ci --prefix functions             # 安装云函数依赖
firebase deploy --only hosting,functions,firestore --project poetry-500709
```
推送到 `main` 时，GitHub Actions（`.github/workflows/deploy.yml`）会自动完成
以上 Hosting + Functions + Firestore 规则的整体部署。

### 4. 本地开发
`npm run dev` 不会启动云函数，此时 `/api/*` 不存在。本地调试 AI 赋诗有两种方式：
- 在前端「高级」入口填入自己的 Gemini API Key（走直连 Gemini 的回退路径）；或
- 运行 `firebase emulators:start --only functions,firestore` 并配合
  `firebase serve` 走同源代理。

### 5. 调整免费额度
公共额度默认 **每客户端每日 150 次模型调用（≈30 次生成）**，定义在
`code/web-api/src/index.ts` 的 `DAILY_CALL_LIMIT`。超额时前端会提示用户改用自带 Key。

### 6. CI 部署凭据（`FIREBASE_SERVICE_ACCOUNT` 仓库密钥）
GitHub Actions 的 `deploy` 任务通过 `google-github-actions/auth` 使用一个服务账号
进行部署，需把该账号的 JSON 密钥存入仓库密钥 `FIREBASE_SERVICE_ACCOUNT`（仅需配置一次）：
```bash
gcloud config set project poetry-500709
gcloud iam service-accounts create github-ci --display-name="GitHub Actions CI"
SA="github-ci@poetry-500709.iam.gserviceaccount.com"
for ROLE in \
  roles/firebasehosting.admin roles/cloudfunctions.admin roles/run.admin \
  roles/artifactregistry.admin roles/cloudbuild.builds.editor \
  roles/secretmanager.admin roles/datastore.owner \
  roles/iam.serviceAccountUser roles/serviceusage.serviceUsageConsumer ; do
  gcloud projects add-iam-policy-binding poetry-500709 \
    --member="serviceAccount:$SA" --role="$ROLE" --condition=None >/dev/null
done
gcloud iam service-accounts keys create /tmp/ci-key.json --iam-account="$SA"
gh secret set FIREBASE_SERVICE_ACCOUNT --repo Sheng-Jiang/Poetry < /tmp/ci-key.json
rm /tmp/ci-key.json
```
设置完成后，推送到 `main` 即会自动完成 Hosting + Functions + Firestore 的部署。

### 7. RAG 语料嵌入（Phase B，一次性）
RAG 接地生成依赖 Firestore `poem_lines` 集合中的向量：把《唐诗三百首》《宋词三百首》下载、
转简体、用 `gemini-embedding-001`（768 维）嵌入后写入。**推荐用服务端 ingest 接口**完成
（在云端运行，不依赖本机能否直连 Gemini）。任务幂等且可续跑：doc id 为内容哈希，已嵌入的
诗句会被跳过，超时后重跑可继续。

**方式 A（推荐）：服务端 ingest 接口**
1. 先设置管理令牌密钥（务必在部署前，否则函数因缺少 secret 部署失败）：
   ```bash
   firebase functions:secrets:set INGEST_TOKEN   # 粘贴一个随机长字符串
   ```
2. 合并到 `main` 触发部署（或手动 `firebase deploy --only functions`）。
3. 取函数的**直连 Cloud Run 地址**（Hosting 域名经过重写有 60s 超时，嵌入任务更久，必须直连）：
   ```bash
   RUN_URL=$(gcloud functions describe api --region=asia-east1 --gen2 \
     --format='value(serviceConfig.uri)')
   curl -X POST -H "X-Ingest-Token: <你设置的令牌>" --max-time 600 "$RUN_URL/ingest"
   ```
   返回形如 `{"ok":true,"total":...,"written":...,"skipped":...}` 即完成。

**方式 B（备用）：本地脚本**（仅当本机能直连 Gemini 时可用）：
```bash
cd functions && npm install
gcloud auth application-default login          # 提供 Firestore 写入的 ADC（或用 SA Key）
GEMINI_KEY="<你的 Gemini Key>" npm run embed
```
> 若本地报 `UND_ERR_CONNECT_TIMEOUT`（Node 直连 Gemini 被网络/代理拦截），请改用方式 A。

约 4000 条诗句，花费很小。扩充语料只需在 `code/web-api/src/ingest.ts` 的 `SOURCES` 中增配后重跑。

> **向量索引手动部署**：CI 只部署 `firestore:rules`，不部署 indexes —— firebase-tools
> 无法对已存在的*向量*索引做差异比较，会重复创建并返回 409 导致整个部署失败。
> `poem_lines` 的向量索引（定义在 `firestore.indexes.json`）属于一次性创建；如需更新索引，
> 手动执行 `firebase deploy --only firestore:indexes --project poetry-500709`。

---

## 选项一：Google Firebase Hosting (推荐)

Firebase Hosting 与 Google Cloud 生态无缝集成，提供免费的 CDN、自定义域名和 SSL 证书，非常适合作为本项目的云端发布方案。

### 1. 本地打包项目
在项目根目录运行以下命令进行生产环境打包：
```bash
npm run build
```
打包完成后会在项目根目录生成 `dist/` 文件夹。

### 2. 安装 Firebase CLI
如果本地尚未安装 Firebase 工具链，请运行：
```bash
npm install -g firebase-tools
```

### 3. 初始化 Firebase 项目
在项目根目录下运行初始化命令，并使用您的 Google 账号登录：
```bash
firebase login
firebase init hosting
```
在交互式设置中进行如下选择：
- **Select a project**: 选择 `Create a new project` 或绑定您现有的 Google Cloud 项目。
- **What do you want to use as your public directory?**: 输入 `dist` (指向 Vite 打包输出的目录)。
- **Configure as a single-page app (rewrite all urls to /index.html)?**: 输入 `y` (Yes)。
- **Set up automatic builds and deploys with GitHub?**: 输入 `n` (No, 后期可按需开启)。

### 4. 部署上线
配置完成后，运行以下命令即可一键发布到云端：
```bash
firebase deploy --only hosting
```

### 5. 绑定自定义域名 (Custom Domain)
如果您拥有自己的域名，并希望使用该域名访问此应用，可以按照以下步骤绑定：

1. **在 Firebase 控制台中添加域名**：
   - 登录 [Firebase 控制台](https://console.firebase.google.com/)。
   - 选择您的项目，在左侧导航栏中进入 **Hosting** (托管) 页面。
   - 在主面板中点击 **Add custom domain** (添加自定义域名) 按钮。
   - 输入您的域名（例如 `poetry.yourdomain.com` 或主域名 `yourdomain.com`），点击继续。

2. **配置 DNS 解析记录**：
   Firebase 会显示您需要在域名解析服务商处添加的 DNS 记录（通常为一条用于验证所有权的 `TXT` 记录，以及一到多条指向 Firebase 服务器的 `A` 记录）。
   - 登录您的域名注册商/解析商网站（如 GoDaddy, Namecheap, 腾讯云, 阿里云, Cloudflare 等）。
   - 进入域名的 **DNS 解析管理** 页面。
   - 添加 Firebase 控制台提供的记录：
     - **TXT 记录**：用于所有权验证（通常几分钟内通过）。
     - **A 记录**：将域名指向 Firebase 提供的 IP 地址。

3. **等待生效与 SSL 证书生成**：
   - DNS 修改生效一般需要几分钟至几小时。
   - 域名所有权验证通过后，Firebase 会自动为您生成免费的 SSL (HTTPS) 证书并完成部署（此过程可能需要几十分钟到 24 小时不等）。

---

## 选项二：Vercel / GitHub Pages 一键托管

如果您日常习惯使用 GitHub 联动托管：

### 1. Vercel 部署
1. 将本项目推送至您的 GitHub 私有或公开仓库。
2. 登录 [Vercel 官网](https://vercel.com/)，点击 **Add New Project**。
3. 导入该 GitHub 仓库，Vercel 会自动识别 Vite 项目并配置打包命令。
4. 点击 **Deploy**，大约 30 秒内即可完成全球 CDN 部署。

### 2. GitHub Pages 部署
1. 在项目中安装 `gh-pages` 依赖：
   ```bash
   npm install --save-dev gh-pages
   ```
2. 在 `vite.config.ts` 中配置 `base` 路径：
   ```typescript
   export default defineConfig({
     base: '/<YOUR-REPOSITORY-NAME>/', // 替换为你的 GitHub 仓库名称
     plugins: [react()],
   })
   ```
3. 在 `package.json` 的 `scripts` 中添加部署脚本：
   ```json
   "predeploy": "npm run build",
   "deploy": "gh-pages -d dist"
   ```
4. 运行以下命令即可编译并自动推送至 GitHub Pages：
   ```bash
   npm run deploy
   ```
