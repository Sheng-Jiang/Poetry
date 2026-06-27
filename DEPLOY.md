# 声律华章 - 静态托管与部署指南

当前版本为 **Milestone 1 (纯单机版格律校验网页应用)**。该应用完全在客户端浏览器中运行（零服务器 CPU 计算成本），因此可以使用静态网页托管服务进行**免费部署**。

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
