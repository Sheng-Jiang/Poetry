# ==============================================================================
# 声律华章 Azure 部署镜像 (对标 Google Cloud Run / Container Apps)
# 多阶段构建：前端 SPA + Node API 服务一体化托管
# ==============================================================================

# --- Stage 1: 构建前端 Web SPA ---
FROM node:22-slim AS web-builder
WORKDIR /build

# 复制依赖配置与前端源代码
COPY package.json package-lock.json ./
COPY packages/ ./packages/
COPY code/web/ ./code/web/
COPY tsconfig*.json vite.config.ts index.html ./

# 安装依赖并打包前端 (注入 Azure Flavor)
RUN npm install --ignore-scripts
ENV VITE_AI_PROVIDER=azure
RUN npm run build

# --- Stage 2: 编译后端 Node API ---
FROM node:22-slim AS api-builder
WORKDIR /build/code/azure-api

COPY packages/ /build/packages/
COPY code/azure-api/package*.json ./
RUN npm install

COPY code/azure-api/ ./
RUN npm run build

# --- Stage 3: 生产运行时镜像 ---
FROM node:22-slim AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=8080
ENV PUBLIC_DIR=/app/public

# 复制运行时依赖与构建产物
COPY --from=api-builder /build/code/azure-api/package.json ./package.json
COPY --from=api-builder /build/code/azure-api/node_modules ./node_modules
COPY --from=api-builder /build/code/azure-api/dist ./dist

# 复制前端 SPA 静态文件
COPY --from=web-builder /build/dist /app/public

# 暴露 Container Apps 默认端口
EXPOSE 8080

# 启动统一 Node 服务
CMD ["node", "dist/server.js"]
