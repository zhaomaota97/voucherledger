# 账账包（voucherledger）——单容器：FastAPI 同时托管 API 与前端 dist
# 前端：React 17 + Arco Design Pro + Vite（构建产物 dist/）
# 后端：FastAPI + SQLAlchemy + Alembic

# ---------- 1) 前端构建 ----------
FROM node:20-bookworm-slim AS web
WORKDIR /app
# HUSKY=0 + --ignore-scripts：容器里没有 .git，prepare 里的 husky install 会失败
ENV HUSKY=0 CI=1 npm_config_ignore_scripts=true
COPY package.json package-lock.json ./
RUN npm ci --legacy-peer-deps --no-audit --no-fund --ignore-scripts \
    || npm install --legacy-peer-deps --no-audit --no-fund --ignore-scripts
COPY . .
RUN npm run build

# ---------- 2) 运行时 ----------
FROM python:3.12-slim
WORKDIR /app

ENV PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1

COPY api/requirements.txt /app/api/requirements.txt
RUN pip install --no-cache-dir -r /app/api/requirements.txt

COPY api/ /app/api/
COPY --from=web /app/dist /app/dist

WORKDIR /app/api
EXPOSE 8080

# 启动时先跑迁移（幂等），再起服务
CMD ["sh", "-c", "alembic upgrade head && exec uvicorn app.main:app --host 0.0.0.0 --port 8080 --proxy-headers --forwarded-allow-ips '*'"]
