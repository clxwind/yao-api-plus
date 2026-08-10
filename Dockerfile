# syntax=docker/dockerfile:1

# ---------------------------------------------------------------------- #
# 阶段 1：构建自研前端（base=/docs/yao-api/）
# ---------------------------------------------------------------------- #
FROM node:22-slim AS frontend
WORKDIR /build/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build:docs

# ---------------------------------------------------------------------- #
# 阶段 2：运行时（Python 3.12-slim）
# ---------------------------------------------------------------------- #
FROM python:3.12-slim

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /app

# 复制全部源码（前端产物会在下方从 frontend 阶段拷入并同步进包内）
COPY . /app

# 把构建好的前端产物拷进来，再同步进 yao_api/ui/dist（wheel 打包用）
COPY --from=frontend /build/frontend/dist /app/frontend/dist
RUN python scripts/sync_ui_dist.py

# 安装包及全部可选依赖（含 flask / django / python-docx / uvicorn）
RUN pip install ".[all]"

EXPOSE 8000

# 默认起官方示例。生产请替换 --app 为你的应用，并在前面用 nginx 等前置 HTTPS。
CMD ["yao-api-serve", "--app", "example.main:app", "--host", "0.0.0.0", "--port", "8000"]
