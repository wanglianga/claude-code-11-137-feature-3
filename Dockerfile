# 正交瓦片场景编辑器 —— 多阶段构建
# 阶段 1：Node 22 安装依赖并构建静态产物
FROM node:22-alpine AS build
WORKDIR /app

# 优先拷贝依赖清单，利用 Docker 层缓存
COPY package.json package-lock.json .npmrc ./
# 国内镜像源已在 .npmrc 中配置；容器内同样可用
RUN npm ci --no-audit --no-fund

# 拷贝全部源码（含 test/，构建脚本会做严格类型检查）
COPY . .
RUN npm run build

# 阶段 2：nginx 托管纯静态产物
FROM nginx:1.27-alpine AS serve
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1/ >/dev/null 2>&1 || exit 1
CMD ["nginx", "-g", "daemon off;"]
