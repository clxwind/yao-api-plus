# yao-api-plus · Python 版 Knife4j

[![CI](https://github.com/clxwind/yao-api-plus/actions/workflows/ci.yml/badge.svg)](https://github.com/clxwind/yao-api-plus/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

yao-api-plus 把 Knife4j 那套「本土化、开箱即用」的 API 文档体验带到 Python 生态（FastAPI 优先）。
**前端采用自研的 Vue 3 + Element Plus 界面**，后端负责挂载构建产物、文档密码鉴权、可选的多服务聚合与在线调试。

> **项目来源**：yao-api-plus 基于开源项目 [yao-api](LICENSE)（MIT，Copyright (c) 2026 yao-api authors）0.1.2 版本演进而来的独立二次开发项目。
> 原项目的版权声明与 MIT 协议完整保留；本仓库的增强与修复由 yao-api-plus 维护者完成，原项目历史贡献归属于原作者。
>
> **维护者**：GitHub [@clxwind](https://github.com/clxwind)
>
> **第三方资源**：站点图标（favicon）的「yAo」字形轮廓取自开源字体 [Inter](https://github.com/rsms/inter)（Copyright The Inter Project Authors，SIL Open Font License 1.1），仅以内联矢量路径形式使用，不包含字体文件。
> 完整第三方许可文本见 [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md)。
>
> **当前状态**：项目尚未发布到 PyPI。仓库公开后，在首次发布到 PyPI 前可从 GitHub 源码安装；正式发布后可按 PyPI 名称安装。
>
> **版本说明**：原 yao-api 的历史版本与 `v0.1.0` Tag 保留不变；yao-api-plus 的独立版本从 `0.2.0` 开始。

## 特性

- 一行接入：FastAPI / Flask / Django 应用零改造业务代码即获本土化文档
- 挂载自研前端 SPA 到任意子路径（默认 `/docs/yao-api-plus`）：文档页面、静态资源与内部数据接口统一位于同一挂载路径下，同一份内置前端无需重新构建即可挂到任意路径；浏览器标签页标题跟随业务系统的文档标题
- 登录鉴权（可选）：用户名与密码（FastAPI `doc_username`、Flask / Django `auth_username`；密码参数统一为 `doc_password`）**成对设置**才开启；启用后前端先展示登录页，凭证正确才加载接口数据。两项都未设置（`None` 或空字符串）时公开，只设置其中一项会直接报错，不会静默关闭认证
- 多服务聚合：合并多个 OpenAPI 到统一入口
- 文档展示：请求参数按 Path / Query / Header / Cookie / 请求体分组；DTO 递归字段树（数组 / 字典 / 组合 Schema / `$ref` / 递归模型）；约束可读化（范围合并、排他边界、原始关键字悬停查看）；请求 / 响应示例 JSON 高亮并区分「OpenAPI 声明 / 自动生成 / 无法生成」
- 调试：默认发送真实请求（可按接口切换为模拟响应），非 JSON 参数默认留空（default / example 仅作辅助提示），JSON 请求体自动生成示例，全局 Header / Query 继承 + 局部覆盖（大小写不敏感合并），必填 Path 缺失阻止发送，重复发送或关闭接口标签时会中止前一次请求，切换标签不丢失状态
- 自定义 Markdown 文档页、全局参数、接口搜索、主题换肤、离线导出（Markdown / HTML / Word / 打印 PDF）、蓝白配色站点图标（SVG favicon，随挂载路径提供）
- 演示应用：企业管理系统 + 12 个「测试 · xxx」Schema 特性测试分组（约 100 个接口）与请求回显接口；Schema 覆盖矩阵见 [docs/schema-feature-matrix.md](docs/schema-feature-matrix.md)

## 安装

**项目尚未发布到 PyPI。** 仓库公开后、PyPI 发布前，可通过 GitHub 源码安装；若仓库尚未公开，需要等待公开或由维护者提供访问权限。以下命令以已获得仓库访问权限为前提：

### 从 GitHub 源码安装

```bash
git clone https://github.com/clxwind/yao-api-plus.git
cd yao-api-plus
pip install .

# 需要 Flask / Django 适配器或 Word 导出时追加 extras：
pip install ".[flask,django,docx]"
```

使用 uv 的项目可以直接添加为依赖：

```bash
uv add "yao-api-plus @ git+https://github.com/clxwind/yao-api-plus.git"
```

安装后**无需 Node.js、前端源码或原仓库**，内置前端随包提供。验证：

```bash
python -c "import yao_api_plus; print(yao_api_plus.__version__)"
```

正式发布到 PyPI 后，将支持 `pip install yao-api-plus` 与对应的 extras 写法。

可选功能依赖（按需安装）：`yao-api-plus[flask]`、`yao-api-plus[django]`、`yao-api-plus[docx]`、`yao-api-plus[all]`。

前端构建产物会随包一起打进 wheel（位于 `src/yao_api_plus/ui/dist`），安装后**无需单独构建前端**即可使用。仅当你要自定义前端时才需要自行 `vite build` 并传 `frontend_dist`。

```bash
cd frontend
npm ci
npm run build:docs   # 仅在自定义前端时才需要（相对 base ./，产物可挂载到任意 mount_path）
```

### 从原 yao-api 迁移

- Python 导入：`from yao_api import YaoAPI` → `from yao_api_plus import YaoAPI`（`YaoFlask` / `YaoDjango` / `order` 同理）；类名、主要函数签名和接入方式保持一致，行为差异见下文兼容性说明与 CHANGELOG。
- CLI：`yao-api-serve` → `yao-api-plus-serve`（常用参数保持一致；`--reload` 已移除，见下文）。**不保留**旧导入路径与旧命令的兼容别名，请一并卸载原 `yao-api` 包以免两者同时挂载。
- 访问路径已统一为挂载路径体系（见下文「路径契约」）：默认页面为 `/docs/yao-api-plus/`，内部数据接口位于同一挂载路径下，原 `/yao-api/*` 前缀不再使用；反向代理 / 网关白名单需同步放行新路径。`x-yao-api-order` 排序扩展键保持不变。

### 从 0.2.1 升级（兼容性变更）

| 0.2.1 | 现在 |
| --- | --- |
| 页面 `/docs/yao-api/`，数据接口 `/yao-api/*.json` | 页面、静态资源与数据接口统一位于 `mount_path` 下，默认 `/docs/yao-api-plus/` |
| 自定义 `mount_path` 需重新构建前端并传 `frontend_dist` | 内置前端采用相对路径，自定义 `mount_path` 直接可用，无需重新构建 |
| 自行构建并传入 `frontend_dist` 的自定义前端 | 需用相对 base（`./`）重新构建，旧的绝对 base 产物在非 `/docs/yao-api/` 路径下会白屏 |

- 升级后默认访问地址变为 `/docs/yao-api-plus/`；如需保持旧页面地址可显式设置 `mount_path="/docs/yao-api"`，但数据接口仍迁移至 `/docs/yao-api/*.json`（不再提供 `/yao-api/*` 兼容别名）。
- 前端代理、网关白名单、书签与自动化脚本若引用了 `/yao-api/openapi.json` 等旧地址，请改为 `{mount_path}/openapi.json`。
- CLI 的 `--reload` 已移除；需要在开发期热重载时，请在业务应用中初始化 `YaoAPI`，再使用原生 `uvicorn` 的 `--reload` 启动该应用。直接对普通应用运行 `uvicorn --reload` 不会自动获得 CLI 注入的聚合、认证等配置。
- 文档认证配置必须成对：只设置用户名或只设置密码现在会在初始化 / CLI 启动时报错，不再静默按公开文档处理。两项都不设置（`None` 或空字符串）仍保持公开；非空字符串（包括含空白的字符串）按原样视为有效配置，不会被自动裁剪。
- 直接调用 `YaoAPI` 时也会校验宿主应用类型：仅接受 FastAPI 及其子类，纯 Starlette 或其他 ASGI 应用会在注册路由、修改宿主应用之前明确报错。

### 路径契约

`mount_path` 是文档工具**独占的路由命名空间**：其下的全部子路径由文档工具接管（页面、静态资源与内部数据接口），业务路由不应注册在该路径之下——初始化时已存在的冲突路由会直接报错，初始化后才注册到该路径下的业务路由将被文档静态挂载覆盖而无法访问（日志会给出警告）。

```text
{mount_path}/                      文档页面（无末尾斜杠访问时重定向到此：FastAPI 307 / Flask 308 / Django 302，保留查询参数）
{mount_path}/assets/*              内置前端静态资源（JS / CSS / favicon，相对路径引用）
{mount_path}/auth.json             是否需要登录（公开）
{mount_path}/openapi.json          聚合后的 OpenAPI 文档（受文档密码保护）
{mount_path}/config.json           文档配置（受文档密码保护）
```

- `mount_path` 允许有无末尾斜杠；拒绝根路径 `/`、完整 URL、查询参数 / 片段、空白、`..` 等存在安全歧义的写法（抛出 `ValueError`）。
- 无末尾斜杠访问页面时，FastAPI 返回 `307`、Flask 返回 `308`、Django 返回 `302`，均使用相对 `Location` 并保留查询参数。
- 挂载前检测宿主应用中与 `mount_path` 冲突的已有路由（位于其下，或会吞掉它的父级子应用挂载），冲突时明确报错而非静默覆盖。
- OpenAPI 文档只精确剔除文档工具自身注册的三个内部数据接口（FastAPI 下它们本身以 `include_in_schema=False` 注册），不按前缀过滤：业务接口即使位于挂载路径之下或旧前缀 `/yao-api/` 下也不会被删除。若业务路由在 `YaoAPI(...)` 之后才注册且位于挂载路径之下，它会被文档静态挂载覆盖而无法访问，日志会给出警告（Flask / Django 的匹配规则不受此影响或取决于 URL 配置顺序）。
- 宿主应用自身的 `/docs`、`/redoc`、`/openapi.json` 等原生文档路由不受影响；`openapi_url` 参数仅用于指明宿主 OpenAPI 文档地址。
- 与原版 yao-api 的默认路由不再冲突（原版占用 `/yao-api/*`）；浏览器存储按文档实例隔离（键前缀 `yao-api-plus:`，见「安全说明」），与原版 yao-api 的存储键互不干扰。

## 用法（FastAPI）

```python
from fastapi import FastAPI
from yao_api_plus import YaoAPI

app = FastAPI(title="订单服务")

YaoAPI(
    app,
    mount_path="/docs/yao-api-plus",   # 可省略；自定义挂载路径如 mount_path="/api-reference"
    title="订单服务 API",
    description="订单、支付、用户相关接口文档",
    version="1.0.0",
    group_order=["订单", "支付", "用户"],
    doc_username="admin",    # 可选：与 doc_password 成对设置才开启登录
    doc_password="yao123",   # 可选：与 doc_username 成对设置才开启登录
    aggregation=[{"name": "用户服务", "url": "http://user-svc/openapi.json"}],
)
```

启动后访问 `http://localhost:8000/docs/yao-api-plus/`（自定义挂载路径时相应变化）：若成对设置了 `doc_username` 与 `doc_password`，会先进入登录页，输入正确凭证后才加载接口数据；两项都未设置时文档直接公开（无默认用户名），只设置其中一项会直接报错。

`YaoAPI` 仅支持 FastAPI 应用（含 FastAPI 子类）；传入纯 Starlette 或其他 ASGI 应用会在初始化时明确报错，不会尝试注册路由或修改宿主应用。Flask / Django 请使用各自的适配器。

## 用法（Flask）

```python
from flask import Flask
from yao_api_plus import YaoFlask

app = Flask(__name__)
# 不传 frontend_dist 即使用包内置 SPA（pip install 后无需自行 build 前端）
YaoFlask(app, spec=my_openapi_dict, auth_username="admin", doc_password="yao123")
```

## 用法（Django）

```python
# urls.py
from yao_api_plus import YaoDjango
# 不传 frontend_dist 即使用包内置 SPA
yao = YaoDjango(spec=my_openapi_dict,
                 auth_username="admin", doc_password="yao123")
urlpatterns = [path("", include(yao.urlpatterns))]
```

## 命令行一键起服务

不想改业务代码、只想给已有的 FastAPI 应用挂个文档？用 `yao-api-plus-serve`（安装后自带）直接拉起：

```bash
# 给 FastAPI 应用挂文档（--app 为 'module:attr'；仅支持 FastAPI 及其子类）
yao-api-plus-serve --app myapp:app --port 8000

# 开启文档密码、自定义挂载路径（页面、静态资源与数据接口统一位于该路径下）与分组顺序
yao-api-plus-serve --app myapp:app --mount-path /api-reference --doc-username admin --doc-password secret \
          --group-order 订单,支付,用户 --title "我的 API"

# 指定自定义前端构建产物
yao-api-plus-serve --app myapp:app --dist ./frontend/dist

# 聚合其他服务的 OpenAPI（可重复；格式 NAME=URL）
yao-api-plus-serve --app myapp:app --aggregation 用户服务=http://user-svc:8001/openapi.json
```

参数说明：

| 参数 | 默认值 | 说明 |
| --- | --- | --- |
| `--app` | 必填 | FastAPI 应用导入字符串（含 FastAPI 子类），如 `myapp:app` |
| `--host` | `0.0.0.0` | 监听地址 |
| `--port` | `8000` | 监听端口 |
| `--mount-path` | `/docs/yao-api-plus` | 文档挂载路径（页面、静态资源与内部数据接口统一位于该路径下） |
| `--openapi-url` | `/openapi.json` | 应用原生 OpenAPI 地址 |
| `--title` | 取应用 title | 文档标题 |
| `--description` | 取应用 description | 文档简介，主页显示 |
| `--version` | 取应用 version | API 版本号，主页显示 |
| `--doc-password` | 关闭 | 文档登录密码；必须与 `--doc-username` 同时设置，只设置其中一项会报错 |
| `--doc-username` | 关闭 | 文档登录用户名；必须与 `--doc-password` 同时设置，只设置其中一项会报错 |
| `--group-order` | 无 | 逗号分隔的分组顺序 |
| `--aggregation` | 无 | 聚合的远程 OpenAPI，可重复；格式 `NAME=URL`（仅传 URL 时以 URL 作为名称） |
| `--dist` | 内置 `ui/dist` | 自定义前端构建产物目录 |
| `--allow-origin` | 同源 | 允许在线调试跨源请求的目标源（可重复；仅接受 http(s) Origin，见「跨源调试白名单」） |

本地开发期可通过 `uv run` 运行：`uv run yao-api-plus-serve --app myapp:app` 或 `uv run python -m yao_api_plus.cli --app myapp:app`。

CLI 只为 **FastAPI 应用**挂载文档（包含 FastAPI 子类）；纯 Starlette 或其他 ASGI 应用会在注册路由前收到明确错误。Flask / Django 请使用各自的 `YaoFlask` / `YaoDjango` 适配器。

CLI 的 `--reload` 已移除。需要开发期热重载时，请在业务应用中初始化 `YaoAPI`，再使用原生 `uvicorn --reload` 启动该应用；直接对未初始化 YaoAPI 的普通应用运行 `uvicorn --reload`，不会自动获得 CLI 注入的聚合、认证等配置。

## 示例应用、Compose 聚合演示与 CLI

- **普通示例**：`example.main:app` 已在应用内完整初始化 `YaoAPI`，包含演示账号 `admin / yao123`、分组顺序、全局 Header 与自定义文档「更新日志」。使用 `uvicorn example.main:app`、`run_example.py` 或 Docker 默认命令启动；默认不聚合其他服务。
- **Compose 聚合演示**：`docker-compose.yml` 同样用原生 Uvicorn 启动 `example.main:app`，只额外通过示例专用环境变量 `YAO_API_PLUS_EXAMPLE_AGGREGATION` 启用聚合。变量值为 JSON 数组，结构与 `YaoAPI(aggregation=...)` 一致，例如：

  ```bash
  YAO_API_PLUS_EXAMPLE_AGGREGATION='[{"name":"用户服务","url":"http://user-svc:8001/openapi.json"}]'
  ```

  因此文档只初始化一次，并保留普通示例的全部配置；被聚合的 `user-svc` 仅在 Compose 内网可达。
- **CLI**：面向尚未自行初始化 `YaoAPI` 的 FastAPI 应用，`--aggregation` 只配置 CLI 自己创建的文档实例。不要对已经自行挂载文档的 `example.main:app` 再运行 CLI，否则会重复挂载。

普通示例与 Compose 聚合演示都使用演示凭证 `admin / yao123`，仅供本地和验收使用，**不可用于生产环境**；对外部署前必须替换凭证或关闭示例文档。

## 开发 / 测试

面向**项目开发者**，Python 侧统一使用 [uv](https://docs.astral.sh/uv/) 管理开发环境与依赖（默认 Python 3.12，见 `.python-version`，依赖锁定在 `uv.lock`，运行兼容范围保持 `Python >= 3.9`）；前端继续使用 `npm`。

### 1. 初始化开发环境

```bash
# 同步 Python 3.12 虚拟环境与全部开发依赖（含 pytest / ruff / twine / flask / django）
uv sync

# 添加依赖示例（按需使用）
# uv add <pkg>                # 添加运行时依赖
# uv add --group dev <pkg>    # 添加开发依赖
```

### 2. 启动本地示例与前端联调

**Windows PowerShell：**

```powershell
# 启动 CLI 演示应用（使用包内置前端，访问 http://localhost:8000/docs/yao-api-plus/）
uv run yao-api-plus-serve --app example.cli_demo:app --port 8000

# 或启动自带配置的演示应用（需先构建 frontend/dist）
uv run python run_example.py

# 前端独立开发（默认使用 public/*.json Mock，访问 http://localhost:5173/docs/yao-api-plus/）
Set-Location frontend
npm ci
npm run dev

# 前端联调本地后端（http://localhost:8000）
$env:VITE_USE_BACKEND = "true"
npm run dev
```

**Linux / macOS：**

```bash
# 启动 CLI 演示应用（使用包内置前端，访问 http://localhost:8000/docs/yao-api-plus/）
uv run yao-api-plus-serve --app example.cli_demo:app --port 8000

# 或启动自带配置的演示应用（需先构建 frontend/dist）
uv run python run_example.py

# 前端独立开发（默认使用 public/*.json Mock，访问 http://localhost:5173/docs/yao-api-plus/）
cd frontend && npm ci && npm run dev

# 前端联调本地后端（http://localhost:8000）
VITE_USE_BACKEND=true npm run dev
```

### 3. 代码检查与测试

```bash
# 代码静态检查（全仓库，CI 同口径）
uv run ruff check .

# 运行单元测试与适配器测试
uv run pytest

# 运行端到端冒烟测试（挂载/SPA/鉴权/聚合）
uv run python tests/smoke.py

# 前端：类型检查 + 单元/组件测试（vitest）
cd frontend && npm ci
npm run typecheck
npm test
cd ..

# 校验 uv.lock 与 pyproject.toml 一致性
uv lock --check
```

### 4. 构建与打包

```bash
# 1) 若修改了前端源码，先构建并同步到内置目录 src/yao_api_plus/ui/dist
cd frontend && npm ci && npm run build:docs
cd ..
uv run python scripts/sync_ui_dist.py

# 2) 构建 wheel 与 sdist，并校验元数据
uv build
uv run twine check dist/*.whl dist/*.tar.gz

# 本地发布预检（构建到 dist-preflight/ + twine check，不上传 PyPI）
uv run python scripts/publish.py
```

- CI：`.github/workflows/ci.yml` 基于 `uv`（`--frozen` 锁定依赖 + `uv lock --check`）：`ruff` 全仓库静态检查 → 前端 `typecheck` + `npm test` → 多 Python 版本（3.9~3.13）`pytest` & 冒烟测试 → 前端生产构建（不含开发 Mock）+ `sync_ui_dist.py` 完整性校验 + `uv build` + `twine check`。
- 版本管理：`uv run python scripts/bump_version.py --check` 校验版本声明一致性；`scripts/bump_version.py` 会同步 `pyproject.toml`、`src/yao_api_plus/__init__.py`、`frontend/package.json`、`frontend/package-lock.json` 与 `uv.lock` 中属于本项目自身的版本字段。
- 发布：`.github/workflows/release.yml` 仅由人工 `workflow_dispatch` 触发，需提供已有 `vX.Y.Z` Tag 并显式确认；构建 Job 校验 Tag 指向当前提交、源码版本与最终 wheel/sdist 元数据版本一致。构建与发布分属两个 Job，只有发布 Job 使用 `release` Environment 与 OIDC 权限。正式发布前需由维护者在 GitHub 和 PyPI 侧配置 Trusted Publisher；普通 push 或创建 Tag 不会自动发布。

## 部署

### Docker（推荐）

```bash
# 构建并运行官方示例（文档挂在 /docs/yao-api-plus/）
docker build -t yao-api-plus .
docker run -p 8000:8000 yao-api-plus

# 生产：换成你自己的应用
docker run -p 8000:8000 yao-api-plus \
  yao-api-plus-serve --app your_pkg.your_module:app --host 0.0.0.0 --port 8000
```

### docker-compose（聚合演示）

`docker-compose.yml` 编排了 `docs`（用原生 Uvicorn 启动完整配置的 `example.main:app`，并通过示例专用环境变量额外聚合）与 `user-svc`（被聚合的第二个服务）。`user-svc` 带有健康检查，`docs` 会在其 OpenAPI 真正可用后再启动，避免启动期聚合拿到连接失败：

```bash
docker compose up --build
# 访问 http://localhost:8000/docs/yao-api-plus/
```

Compose 保留普通示例的文档登录 `admin / yao123`、分组顺序、全局 Header 与自定义文档；`user-svc` 仅在 Compose 内网可达，不额外暴露到宿主机。演示凭证仅用于本地验收，不可用于生产环境。普通示例、Compose 与 CLI 的职责区别见「示例应用、Compose 聚合演示与 CLI」。

### 反向代理（必须前置 HTTPS）

文档密码是 HTTP Basic，**生产环境务必在前面用 nginx 等终止 TLS**，并加安全头：

```nginx
server {
    listen 443 ssl;
    server_name api.example.com;

    location / {
        proxy_pass http://127.0.0.1:8000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

进程管理可用 `gunicorn -k uvicorn.workers.UvicornWorker -w 4 your_app:app`，或用 `yao-api-plus-serve` 配合 systemd/supervisor。

### 反向代理带部署前缀（如 `/backend`）

文档挂载路径与宿主应用的部署前缀是两个独立概念：`mount_path` 只负责文档工具自身的页面 / 静态资源 / 数据接口；部署前缀由**框架提供的标准信息**告知应用，再由 `config.json` 的 `root_path` 字段下发给前端，用于回退解析业务请求地址。不要从文档 URL 结构猜测前缀，也不要直接信任 `X-Forwarded-Prefix` 之类的请求头。

nginx（剥离前缀转发，TLS 终止于代理）：

```nginx
location /backend/ {
    proxy_pass http://127.0.0.1:8000/;           # 末尾 / 表示剥离 /backend 前缀
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-Host $host;
}
```

应用侧按框架标准方式声明部署前缀（无需修改 yao-api-plus 的任何参数）：

| 框架 | 配置方式 | 前缀来源 |
| --- | --- | --- |
| FastAPI / ASGI | `uvicorn app:app --root-path /backend --proxy-headers`（或 `FastAPI(root_path="/backend")`） | 请求的 ASGI `root_path` |
| Flask / WSGI | WSGI 服务器设置 `SCRIPT_NAME=/backend`（或 `ProxyFix(app, x_prefix=1)` 并由代理传 `X-Forwarded-Prefix`） | `request.script_root` |
| Django | `FORCE_SCRIPT_NAME = "/backend"`（或 WSGI 服务器设置 `SCRIPT_NAME`） | 请求的脚本前缀 |

配置正确后：文档页面、静态资源与数据接口均在外部前缀下可用；无末尾斜杠访问时返回**相对** `Location`（保留前缀与查询参数，不会被重定向到内部 http 地址）；`config.json` 按当前请求返回 `root_path`（`Cache-Control: no-store`，不同前缀之间不会互相污染）。未声明前缀时代理会丢失前缀、业务请求会打到错误的根路径——这是部署配置问题，本工具不做自动兼容。

**跨源调试白名单 `allowed_connect_origins`**：文档页默认 CSP 为 `connect-src 'self'`，在线调试只能请求同源；OpenAPI `servers` 或手动 Base URL 指向其他源时，需在初始化时精确放行目标源（三端适配器参数一致，CLI 为可重复的 `--allow-origin https://api.example.com`）：

```python
YaoAPI(app, allowed_connect_origins=["https://api.example.com", "http://localhost:9000"])
```

白名单只接受明确的 `http(s)://host[:port]` Origin——通配符、路径、查询参数、用户名密码、空值或其他 CSP 语法一律报错（`ValueError`）；仅加入 `connect-src`，`script-src` 等其他指令不放宽，也不绕过目标服务的 CORS 或浏览器混合内容限制。放行后跨源请求在发送前会弹出确认并展示实际目标地址（所有跨源请求均需确认：Query / 请求体 / 自定义 Header 同样可能包含敏感数据）。注意**多个 CSP 响应头会同时生效（取交集）**：若要在反向代理层调整策略，必须 `proxy_hide_header Content-Security-Policy` 隐藏应用下发的头后再 `add_header` 完整策略，仅追加一个更宽松的头不会生效；优先使用应用层白名单而不是修改 CSP。

### 调试业务请求地址（Base URL）解析

在线调试的业务请求地址与文档挂载路径无关，按以下优先级解析（挂载路径不参与拼接）：

1. 用户手动填写的有效 Base URL（完整 http(s) 地址或以 `/` 开头的路径；清空后恢复自动解析，按接口独立保留）；
2. 当前 Operation 声明的 `servers` → 3. Path Item 声明的 `servers` → 4. OpenAPI 全局 `servers`（多个时稳定取第一个）；
5. 未声明服务器时：浏览器 Origin + 宿主应用部署前缀（`root_path`）；
6. 无部署前缀时：浏览器 Origin。

以业务接口 `/api/v1/users` 为例：

| 场景 | 请求目标 |
| --- | --- |
| 本地直接访问 `http://localhost:8000`，未声明 servers | `http://localhost:8000/api/v1/users` |
| 部署前缀 `/backend`，未声明 servers | `https://example.com/backend/api/v1/users` |
| 部署前缀 `/backend`，servers 声明 `/backend` | `https://example.com/backend/api/v1/users`（不重复拼接） |
| servers 声明 `/v2` | `https://example.com/v2/api/v1/users` |
| servers 声明 `https://api.example.com/v3` | `https://api.example.com/v3/api/v1/users` |
| 手动 Base URL `http://localhost:9000/custom` | `http://localhost:9000/custom/api/v1/users` |
| servers 含变量 `{scheme}://{host}/v3` | 按 `variables` 的 `default`（缺省取枚举首项）替换后请求 |

规则细节：服务器地址可以是绝对地址、以 `/` 开头的根相对地址或普通相对地址，相对地址按**所属 OpenAPI 文档的来源**解析（主文档 = 宿主 `openapi_url`，即 Origin + 部署前缀；聚合的远程文档 = 拉取地址，发生重定向时以最终地址为准），而不是文档页面地址或内部转发地址；已声明部署路径的 servers 不会再拼接部署前缀；追加接口路径时保留服务器 URL 中的路径部分，避免重复斜杠；Server Variable 必须声明 `default`（缺少即视为无效声明，不会改用其他服务器或枚举值）；非 http(s)、嵌入用户名密码、含查询参数 / 片段的地址会**阻止发送并明确提示**。多服务聚合时，远程服务的全局 `servers` 会下沉到其 Path Item，并标记来源（`x-yao-api-source`，已脱敏去除凭证与查询参数），因此聚合接口同样按远程文档来源解析；远程文档未声明 servers 时**不会**继承主文档的全局 servers，而是阻止发送并提示手动设置 Base URL（拉取地址通常是内网地址）。同一 Path Item 来自多个服务时整体采用后者（Operation 与来源标记保持一致）。远程 servers 指向内网地址时浏览器通常无法直达，请手动填写 Base URL。

## 安全说明与部署边界

### 已实现的防护

- **成对鉴权**：用户名与密码（FastAPI `doc_username`、Flask / Django `auth_username`；密码参数统一为 `doc_password`）必须**同时设置**才开启登录；两项都未设置（`None` 或空字符串）时公开且无默认用户名；只设置其中一项会在初始化时直接报错，不会静默关闭认证。
- **密码不下发**：前端只拿到 `auth_enabled` 布尔，明文密码绝不出现在 `config.json`；校验用恒定时间比较。
- **失败限速（防爆破）**：同一客户端 IP 在 60s 窗口内失败次数达到阈值（默认 50）后，该 IP 的请求**无论凭证是否正确**均返回 `429`（先判封禁再校验）；过期记录自动清理。多实例部署各实例独立计数，需自行替换为 Redis 等共享存储；可通过 `auth_rate_limit=False` 关闭。
- **受保护资源不缓存**：`{mount_path}/openapi.json`、`{mount_path}/config.json` 返回 `Cache-Control: no-store`（三个适配器一致），鉴权撤销后不会从浏览器缓存读取。
- **静态资源路径安全**：FastAPI/Flask 使用框架自带的安全静态文件服务；Django 适配器对解析后的真实路径做目录内校验，拒绝 `../`、绝对路径与符号链接逃逸。
- **前端渲染**：OpenAPI 描述 / Markdown 经 markdown-it 渲染且禁用原始 HTML；`info.contact/license/termsOfService` 仅放行 http(s)/mailto 链接（`javascript:`、`data:` 等降级为纯文本）；示例高亮以文本节点渲染，不使用 `innerHTML`；导出 HTML / 打印 PDF 同样禁用原始 HTML 并转义标题。
- **敏感值展示**：全局 Authorization / API Key 等在调试区仅显示「继承全局（已设置）」，不回显凭证值；演示回显接口对敏感 Header 仅返回掩码。
- **安全响应头**：SPA 与数据接口附带 `Content-Security-Policy` / `X-Content-Type-Options` / `Referrer-Policy` / `Permissions-Policy`（CSP 为兼容 Vite 注入允许 `'unsafe-inline'`，可在反向代理层收紧）。

### 部署时必须注意的边界

- **必须 HTTPS**：文档登录为 HTTP Basic，明文传输；任何对外服务都要在 nginx 等反代终止 TLS。
- **宿主应用原生文档不受保护**：yao-api-plus 的密码只保护挂载路径下的数据接口与文档页，宿主 FastAPI 自带的 `/openapi.json`、`/docs`、`/redoc` 仍然公开。生产环境请关闭原生文档：`FastAPI(docs_url=None, redoc_url=None, openapi_url=None)`。
- **访问限制**：文档密码是「防误访问」级别的轻量保护，不是强认证；请结合网关鉴权 / IP 白名单 / 内网部署。
- **演示账号**：`example/` 演示应用内置 `admin / yao123`，仅供本地验收，**不要用演示应用对外提供服务**。
- **浏览器存储按文档实例隔离**：调试区的全局 Header / Query 明文保存在浏览器 `localStorage`（跨会话保留），请勿在共用设备上保存真实长期凭证；文档登录凭证保存在 `sessionStorage`（关闭标签页即清除）。两者均以文档页面地址（协议 + 主机 + 完整部署路径，忽略 query / hash）作为实例标识，键格式为 `yao-api-plus:{实例标识}:{数据键}`：同源下不同挂载路径 / 反向代理路径的文档实例互不读取对方的凭证与全局参数；登出只清除当前实例的凭证。界面偏好（主题、侧栏折叠）同样按实例保存。
- **文档凭证仅用于当前实例的内部数据请求**：登录凭证只会附加到当前实例的 `openapi.json` / `config.json` 请求，不会附加到在线调试的业务 API 请求，也不会发送给其他文档实例；业务请求的 `Authorization` 等头完全由用户在「全局参数设置」或接口参数中配置。未启用文档密码的实例不会发送任何文档认证信息。
- **升级说明**：旧版本使用的无实例归属存储键（`yao-api-auth`、`yao-api-global-params`、`yao-api-ui-theme` 等）不会被读取、迁移或删除；升级后需重新登录并重新配置全局参数。
- **跨域发送**：跨源判断基于最终解析出的实际请求 URL（含 servers 自动选中的外部服务器与手动 Base URL）。目标与文档站点不同源时界面持续提示，且**所有跨源业务请求发送前都会弹出确认并展示实际目标地址**（Query、请求体、自定义 Header 同样可能包含敏感数据），取消则不发送。非 http(s)、嵌入用户名密码的目标一律拒绝。
- **业务请求不跟随重定向**：在线调试以 `redirect: 'manual'` 发送，目标返回重定向时立即阻止并提示（浏览器只暴露 opaqueredirect，不披露 Location / 状态码 / 响应体），不会向下一跳发送任何请求或凭证，不自动重试，也不依赖浏览器移除 `Authorization`。文档页面自身的末尾斜杠重定向不受影响。
- **跨源调试白名单**：文档页默认 `Content-Security-Policy` 为 `connect-src 'self'`，跨源调试请求会被浏览器拦截（无论目标服务的 CORS 配置如何）。需要时通过 `allowed_connect_origins` 精确放行目标源（仅接受 http(s) Origin，规范化与浏览器 `URL.origin` 一致：主机小写、省略默认端口 80 / 443、保留 IPv6 方括号；仅加入 `connect-src`，见「反向代理带部署前缀」）；前端在发送前检查目标源是否已放行，未放行时给出明确提示。本工具不新增后端请求代理，也不绕过 CORS / 混合内容限制。
- **业务请求的 Cookie 与请求头**：在线调试对同源请求携带浏览器 Cookie 并接受 `Set-Cookie`（可直接调试 Cookie / Session 认证的同源接口）；跨源请求（含白名单目标）不携带浏览器 Cookie、不保存 `Set-Cookie`。用户在「全局参数设置」或接口参数中配置的 `Authorization` 等头始终按配置发送；未配置 `Accept` 时自动补充 `application/json, text/plain, */*`，用户配置的 `Accept` 优先。浏览器不支持 GET / HEAD 携带请求体，调试此类接口时会在发送前明确提示（不会显示为网络错误）。
- **浏览器 Cookie 限制**：脚本无法通过 XHR/fetch 设置 `Cookie` 请求头，调试区的 Cookie 参数在浏览器中**不会被发送**（界面已提示）；需要验证 Cookie 请在文档站点域下设置真实 Cookie 或使用 API 调试工具 / 后端代理。
- **X-Forwarded-For**：限速以直连客户端 IP 计数，反向代理场景需在宿主应用正确配置可信代理，否则所有请求可能被归为同一 IP。

## 已知功能限制

- 自动生成的示例不保证严格符合 Schema（循环引用截断为 `null`、`oneOf` 取首个分支、`any` 不生成），界面标注「自动生成 · 未校验」。
- 多命名 `examples` 仅取第一个；`components/examples` 的 Example Object `$ref` 暂不解析。
- `prefixItems` 元组仅展示首元素；`not` / `if-then-else` / `contains` 仅提示查看 Open 原始定义。
- 调试区无法区分「未填写」与「主动发送空字符串」；不支持「本次禁用全局 Header」；数组型 Query 参数为单输入框。
- 调试区不提供独立的请求取消按钮；重复发送同一接口或关闭其标签时会中止未完成请求。
- Script 代码生成（cURL / Python / JS）未注入参数与全局 Header；离线导出（Markdown / Word）尚未迁移到统一 Schema 解析层。
- 实例级存储隔离只是命名空间隔离，**不是**同源页面之间的安全沙箱：同一源下的任何页面仍可读取整个 `localStorage` / `sessionStorage`（含其他实例的凭证与全局参数）；未新增凭证加密。
- 跨源调试默认被文档页 CSP `connect-src 'self'` 拦截，需通过 `allowed_connect_origins` 放行（代理层追加更宽松的 CSP 头无效，多个 CSP 头取交集）；跨源目标还需自身允许 CORS。重定向响应不披露 Location / 状态码，用户需手动调整 Base URL。GET / HEAD 无法携带请求体（浏览器限制，界面会提示）。
- 多服务聚合时若多个来源（含主文档）声明了同一个 Path Item，整体采用后者，前者该路径下的所有 Operation 会从文档中消失（不会产生错误的请求目标）；按方法合并需改造聚合结构，暂未实现。
- 部署前缀必须按框架标准方式配置（见「反向代理带部署前缀」），代理剥离前缀但未告知应用的部署无法自动识别；原版 yao-api 同进程共存已通过 Flask 适配器验证，详见 `docs/mount-path-research.md`。
- 开发工具链（vite 5 / vitest 2 / happy-dom 15 / vue-tsc 2）存在需跨大版本升级才能修复的 npm 安全公告，仅影响开发期，不进入发布产物。

完整的 Schema 特性支持矩阵见 [docs/schema-feature-matrix.md](docs/schema-feature-matrix.md)。

## 目录结构

```
 yao-api-plus/
├── AGENTS.md                # 开发协作规范：文档职责、更新日志写法与常用约定
├── CHANGELOG.md             # 各版本的新增、优化与修复
├── src/yao_api_plus/        # Python 包（标准 src 布局）：auth / spec / config / aggregate / security / core / 适配器 / ui/dist 内置前端
├── frontend/                # 自研前端源码（Vue 3 + TS + Element Plus），含 vitest 测试与 OpenAPI 测试夹具
├── example/                 # 演示应用：企业管理系统业务分组 + schema_tests/ 特性测试分组
├── tests/                   # pytest 单测 / 适配器测试 / 冒烟测试
├── scripts/                 # 版本自增 / 前端产物同步（含完整性校验）/ 本地发布预检
├── docs/                    # 技术设计与调研（如 schema-feature-matrix.md、mount-path-research.md）
├── .github/workflows/       # CI（ruff + 前端检查 + 多版本 pytest + 构建）与手动确认的发布流程
├── LICENSE / THIRD_PARTY_LICENSES.md  # 项目与第三方许可声明
└── Dockerfile / docker-compose.yml
```

文档职责划分与更新日志写法见 [AGENTS.md](AGENTS.md)：使用者可感知的变更写 `CHANGELOG.md`，操作与配置写本 README，实现细节留在 Git 提交中，设计与调研写 `docs/`。

## 许可证

yao-api-plus 以 MIT 许可证发布，完整文本见 [LICENSE](LICENSE)；原 yao-api 项目的版权声明与许可一并保留。当前维护者信息见本仓库 `pyproject.toml` 与 GitHub 项目主页。

内置前端使用的第三方组件及站点图标字体轮廓的许可见 [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md)。
