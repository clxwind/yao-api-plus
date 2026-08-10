# Changelog

本项目遵循 [语义化版本](https://semver.org/lang/zh-CN/)。

## [0.1.0] - 2026-08-10

首个公开发布版本。

### 特性

- **一行接入**：FastAPI / Flask / Django 应用零改造业务代码即获本土化 API 文档（对标 Knife4j 体验）。
- **自研前端**：Vue 3 + Element Plus 构建的 SPA，随 wheel 打包进 `yao_api/ui/dist`，`pip install yao-api` 后**无需单独构建前端**即可使用。
- **文档密码鉴权**：`doc_username` 与 `doc_password` **成对设置**才开启登录；任一为空则文档公开，且无默认用户名。401 不带 `WWW-Authenticate`，由前端渲染登录页。
- **多服务聚合**：合并多个 OpenAPI 到统一入口（`aggregation`），CLI 通过 `--aggregation NAME=URL` 配置。
- **自定义文档 / 全局参数 / 离线导出**：支持 Markdown 文档页、全局请求头、接口搜索、Markdown/HTML/Word 导出。
- **CLI 一键起服务**：`yao-api-serve --app myapp:app` 给任意 ASGI 应用挂文档。

### 安全

- 成对鉴权，无默认弱凭据；校验用恒定时间比较，防时序侧信道。
- 失败登录尝试滑动窗口限速（默认 50/60s，单实例 in-memory，可关），超限返回 `429`。
- 统一安全响应头：`Content-Security-Policy` / `X-Content-Type-Options` / `Referrer-Policy` / `Permissions-Policy`。
- 密码绝不出现在下发的 `config.json`，前端仅拿到 `auth_enabled` 布尔。

### 质量

- 测试：冒烟（挂载/SPA/鉴权/聚合）+ Flask/Django 适配器 + 核心模块单测（auth/spec/aggregate/config/安全），共 30+ 用例。
- CI：GitHub Actions 串联 `ruff` → 多 Python 版本（3.9~3.13）`pytest` → `build` + `twine check`。
- 部署：提供 `Dockerfile`（多阶段构建）、`docker-compose.yml`（聚合演示）、nginx 反向代理片段。
- 已通过 `MIT` 协议开源。

### 已知限制

- 失败尝试限速为单实例；多副本水平扩展时需改为 Redis 等共享存储，否则限速效果被稀释。
- 文档密码为 HTTP Basic，生产必须前置 HTTPS。
