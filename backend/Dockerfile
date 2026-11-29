# 微信云托管部署镜像
# 后端依赖 mysql2（连接云托管 MySQL），Node 18+ 即可；沿用 node:22 保持一致
FROM node:22-alpine

# 时区设为东八区。Node 22 自带完整 ICU 时区数据，TZ=Asia/Shanghai 直接对 Node 生效；
# 应用的 nowStr() 也显式按 UTC+8 计算，不依赖 musl 的 /usr/share/zoneinfo。
# 故意不安装 tzdata：避免依赖 apk 镜像源（腾讯镜像未同步 Alpine 3.24，会导致构建失败）。
# 如将来容器内有 shell 脚本需要 date 的本地时区，再单独评估安装。
ENV TZ=Asia/Shanghai

# 生产模式：未配置 JWT_SECRET 环境变量时服务将拒绝启动（安全要求，P0-1）
ENV NODE_ENV=production

WORKDIR /app

# 先复制依赖清单并安装，充分利用镜像层缓存
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

# 再复制业务代码（.dockerignore 已排除 node_modules / data / uploads 等）
COPY . .

# 云托管会通过 PORT 环境变量注入监听端口，config.js 已读取该变量
# MySQL 连接信息由云托管自动注入：MYSQL_ADDRESS / MYSQL_USERNAME / MYSQL_PASSWORD
ENV PORT=3000
EXPOSE 3000

# 启动后端（db.js 自动建库建表；首个管理员需按 README 手动创建，不再有默认账号）
CMD ["node", "server.js"]
