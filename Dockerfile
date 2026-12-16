# syntax=docker/dockerfile:1

# ---------------------------------------------------------------------- #
# 阶段 1：构建自研前端（相对 base ./，产物可挂载到任意 mount_path）
# ---------------------------------------------------------------------- #
FROM node:22-slim AS frontend
WORKDIR /build/frontend
# 可选：受限网络下指定 npm 镜像源（默认沿用 npm 官方源）
#   docker build --build-arg NPM_CONFIG_REGISTRY=https://registry.npmjs.org .
ARG NPM_CONFIG_REGISTRY
ENV NPM_CONFIG_REGISTRY=${NPM_CONFIG_REGISTRY}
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
    UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    PATH="/app/.venv/bin:$PATH"

COPY --from=ghcr.io/astral-sh/uv:0.11 /uv /uvx /bin/

WORKDIR /app

# 先安装第三方运行时依赖（不含 dev/test/lint/build 等开发依赖），利用 Docker 层缓存
COPY pyproject.toml uv.lock README.md LICENSE ./
RUN uv sync --frozen --no-dev --no-install-project --extra docx --extra flask --extra django --group demo

# 复制全部源码（前端产物从 frontend 阶段拷入并同步进包内）
COPY . /app

# 把构建好的前端产物拷进来，再同步进 src/yao_api_plus/ui/dist（wheel 打包用）
COPY --from=frontend /build/frontend/dist /app/frontend/dist
RUN python scripts/sync_ui_dist.py

# 非可编辑方式安装当前包（保留运行期可选功能依赖，不带入开发依赖）
RUN uv sync --frozen --no-dev --no-editable --extra docx --extra flask --extra django --group demo

EXPOSE 8000

# 默认起官方示例（example.main 已自行挂载文档，直接用 uvicorn 启动，避免 CLI 二次挂载）。
# 生产请替换为你的应用，并在前面用 nginx 等前置 HTTPS。
CMD ["uvicorn", "example.main:app", "--host", "0.0.0.0", "--port", "8000"]
