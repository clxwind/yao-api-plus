# yao-api-plus · Python 版 Knife4j

yao-api-plus 把 Knife4j 那套「本土化、开箱即用」的 API 文档体验带到 Python 生态（FastAPI 优先）。
**前端完全自研（Vue 3 + Element Plus）**，后端负责挂载构建产物、文档密码鉴权、可选的多服务聚合与在线调试。

> **项目来源**：yao-api-plus 基于开源项目 [yao-api](LICENSE)（MIT，Copyright (c) 2026 yao-api authors）0.1.2 版本演进而来的独立二次开发项目。
> 原项目的版权声明与 MIT 协议完整保留；本仓库的增强与修复由 yao-api-plus 维护者完成，原项目历史贡献归属于原作者。
>
> **第三方资源**：站点图标（favicon）的「yAo」字形轮廓取自开源字体 [Inter](https://github.com/rsms/inter)（Copyright The Inter Project Authors，SIL Open Font License 1.1），仅以内联矢量路径形式使用，不包含字体文件。
>
> **当前状态**：**内部使用版本 0.2.1，尚未发布到 PyPI**（未取得 PyPI 对应名称的发布资格），请通过本地 wheel 安装。
>
> **版本说明**：原 yao-api 的历史版本与 `v0.1.0` Tag 保留不变；yao-api-plus 的独立版本从 `0.2.0` 开始。

## 特性

- 一行接入：FastAPI / Flask / Django 应用零改造业务代码即获本土化文档
- 挂载自研前端 SPA 到任意子路径（默认 `/docs/yao-api`）；浏览器标签页标题跟随业务系统的文档标题
- 登录鉴权（可选）：`doc_username` 与 `doc_password` **成对设置**才开启；启用后前端先展示登录页，凭证正确才加载接口数据。二者任一为空则文档完全公开（无默认用户名）
- 多服务聚合：合并多个 OpenAPI 到统一入口
- 文档展示：请求参数按 Path / Query / Header / Cookie / 请求体分组；DTO 递归字段树（数组 / 字典 / 组合 Schema / `$ref` / 递归模型）；约束可读化（范围合并、排他边界、原始关键字悬停查看）；请求 / 响应示例 JSON 高亮并区分「OpenAPI 声明 / 自动生成 / 无法生成」
- 调试：默认发送真实请求（可按接口切换为模拟响应），非 JSON 参数默认留空（default / example 仅作辅助提示），JSON 请求体自动生成示例，全局 Header / Query 继承 + 局部覆盖（大小写不敏感合并），必填 Path 缺失阻止发送，慢请求可取消且切换标签不丢失状态
- 自定义 Markdown 文档页、全局参数、接口搜索、主题换肤、离线导出（Markdown / HTML / Word / 打印 PDF）、蓝白配色站点图标（SVG favicon，随挂载路径提供）
- 演示应用：企业管理系统 + 12 个「测试 · xxx」Schema 特性测试分组（约 100 个接口）与请求回显接口；Schema 覆盖矩阵见 [docs/schema-feature-matrix.md](docs/schema-feature-matrix.md)

## 安装（内部版本，通过本地 wheel）

构建产物：`dist/yao_api_plus-0.2.1-py3-none-any.whl`（见「构建与打包」）。安装后**无需 Node.js / 前端源码 / 原仓库**，内置前端随包提供。

**uv 项目（添加为项目依赖，写入 `pyproject.toml`）：**

```bash
# 在你的项目目录中（路径按实际位置调整；也可用 file:/// 绝对路径）
uv add "D:/projects/yao-api-plus/dist/yao_api_plus-0.2.1-py3-none-any.whl"
# 需要适配器时追加 extras：
uv add "D:/projects/yao-api-plus/dist/yao_api_plus-0.2.1-py3-none-any.whl[flask,django]"

# 或仅安装到当前虚拟环境（不改 pyproject）：
uv pip install "D:/projects/yao-api-plus/dist/yao_api_plus-0.2.1-py3-none-any.whl"
```

`uv add` 本地 wheel 会以 `yao-api-plus @ file:///...` 的直链形式写入依赖；若后续迁入私有索引，改为对应版本约束即可。

**pip：**

```bash
pip install "dist/yao_api_plus-0.2.1-py3-none-any.whl"
pip install "dist/yao_api_plus-0.2.1-py3-none-any.whl[flask,django]"
```

验证：`python -c "import yao_api_plus; print(yao_api_plus.__version__)"` → `0.2.1`。

可选功能依赖（按需安装）：`yao-api-plus[flask]`、`yao-api-plus[django]`、`yao-api-plus[docx]`、`yao-api-plus[all]`。

前端构建产物会随包一起打进 wheel（位于 `src/yao_api_plus/ui/dist`），安装后**无需单独构建前端**即可使用。仅当你要自定义前端时才需要自行 `vite build` 并传 `frontend_dist`。

```bash
cd frontend
npm ci
npm run build:docs   # 仅在自定义前端时才需要（base 已固为 /docs/yao-api/）
```

### 从原 yao-api 迁移

- Python 导入：`from yao_api import YaoAPI` → `from yao_api_plus import YaoAPI`（`YaoFlask` / `YaoDjango` / `order` 同理）；类名、函数签名、集成方式与功能行为不变。
- CLI：`yao-api-serve` → `yao-api-plus-serve`（参数不变）。**不保留**旧导入路径与旧命令的兼容别名，请一并卸载原 `yao-api` 包以免两者同时挂载。
- 前后端契约路径**未变**：`/docs/yao-api/`（默认挂载）、`/yao-api/openapi.json`、`/yao-api/config.json`、`/yao-api/auth.json`、`x-yao-api-order` 扩展键，无需修改前端代理、网关规则或已声明的排序注解。

## 用法（FastAPI）

```python
from fastapi import FastAPI
from yao_api_plus import YaoAPI

app = FastAPI(title="订单服务")

YaoAPI(
    app,
    mount_path="/docs/yao-api",
    title="订单服务 API",
    description="订单、支付、用户相关接口文档",
    version="1.0.0",
    group_order=["订单", "支付", "用户"],
    doc_username="admin",    # 可选：与 doc_password 成对设置才开启登录
    doc_password="yao123",   # 可选：与 doc_username 成对设置才开启登录
    aggregation=[{"name": "用户服务", "url": "http://user-svc/openapi.json"}],
)
```

启动后访问 `http://localhost:8000/docs/yao-api`：若成对设置了 `doc_username` 与 `doc_password`，会先进入登录页，输入正确凭证后才加载接口数据；二者任一为空则文档直接公开（无默认用户名）。

## 用法（Flask）

```python
from flask import Flask
from yao_api_plus import YaoFlask

app = Flask(__name__)
# 不传 frontend_dist 即使用包内置 SPA（pip install 后无需自行 build 前端）
YaoFlask(app, spec=my_openapi_dict, doc_username="admin", doc_password="yao123")
```

## 用法（Django）

```python
# urls.py
from yao_api_plus import YaoDjango
# 不传 frontend_dist 即使用包内置 SPA
yao = YaoDjango(spec=my_openapi_dict,
                 doc_username="admin", doc_password="yao123")
urlpatterns = [path("", include(yao.urlpatterns))]
```

## 命令行一键起服务

不想改业务代码、只想给已有的 ASGI 应用挂个文档？用 `yao-api-plus-serve`（安装后自带）直接拉起：

```bash
# 给任意 FastAPI/Starlette 应用挂文档（--app 为 'module:attr'）
yao-api-plus-serve --app myapp:app --port 8000

# 开启文档密码、自定义挂载路径与分组顺序
yao-api-plus-serve --app myapp:app --mount-path /docs --doc-password secret \
          --group-order 订单,支付,用户 --title "我的 API"

# 指定自定义前端构建产物
yao-api-plus-serve --app myapp:app --dist ./frontend/dist
```

参数说明：

| 参数 | 默认值 | 说明 |
| --- | --- | --- |
| `--app` | 必填 | 应用导入字符串，如 `myapp:app` |
| `--host` | `0.0.0.0` | 监听地址 |
| `--port` | `8000` | 监听端口 |
| `--mount-path` | `/docs/yao-api` | 文档挂载路径 |
| `--openapi-url` | `/openapi.json` | 应用原生 OpenAPI 地址 |
| `--title` | 取应用 title | 文档标题 |
| `--description` | 取应用 description | 文档简介，主页显示 |
| `--version` | 取应用 version | API 版本号，主页显示 |
| `--doc-password` | 关闭 | 文档登录密码；需与 `--doc-username` 同时设置才开启登录 |
| `--doc-username` | 关闭 | 文档登录用户名；需与 `--doc-password` 同时设置才开启登录 |
| `--group-order` | 无 | 逗号分隔的分组顺序 |
| `--dist` | 内置 `ui/dist` | 自定义前端构建产物目录 |
| `--reload` | 关 | 热重载（开发用） |

本地开发期可通过 `uv run` 运行：`uv run yao-api-plus-serve --app myapp:app` 或 `uv run python -m yao_api_plus.cli --app myapp:app`。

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
# 启动 CLI 演示应用（使用包内置前端，访问 http://localhost:8000/docs/yao-api）
uv run yao-api-plus-serve --app example.cli_demo:app --port 8000

# 或启动自带配置的演示应用（需先构建 frontend/dist）
uv run python run_example.py

# 前端独立开发（默认使用 public/yao-api/* Mock，访问 http://localhost:5173）
Set-Location frontend
npm ci
npm run dev

# 前端联调本地后端（http://localhost:8000）
$env:VITE_USE_BACKEND = "true"
npm run dev
```

**Linux / macOS：**

```bash
# 启动 CLI 演示应用（使用包内置前端，访问 http://localhost:8000/docs/yao-api）
uv run yao-api-plus-serve --app example.cli_demo:app --port 8000

# 或启动自带配置的演示应用（需先构建 frontend/dist）
uv run python run_example.py

# 前端独立开发（默认使用 public/yao-api/* Mock，访问 http://localhost:5173）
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

# 本地发布脚本预演（不上传 PyPI）
uv run python scripts/publish.py --dry-run
```

- CI：`.github/workflows/ci.yml` 基于 `uv`（`--frozen` 锁定依赖 + `uv lock --check`）：`ruff` 全仓库静态检查 → 前端 `typecheck` + `npm test` → 多 Python 版本（3.9~3.13）`pytest` & 冒烟测试 → 前端生产构建（不含开发 Mock）+ `sync_ui_dist.py` 完整性校验 + `uv build` + `twine check`。
- 自动发布：`.github/workflows/release.yml` 已保留 OIDC 发布机制，默认仅支持手动触发并需显式确认，避免独立仓库误触发原 PyPI 发布。

## 部署

### Docker（推荐）

```bash
# 构建并运行官方示例（文档挂在 /docs/yao-api）
docker build -t yao-api-plus .
docker run -p 8000:8000 yao-api-plus

# 生产：换成你自己的应用
docker run -p 8000:8000 yao-api-plus \
  yao-api-plus-serve --app your_pkg.your_module:app --host 0.0.0.0 --port 8000
```

### docker-compose（聚合演示）

`docker-compose.yml` 编排了 `docs`（挂示例 app + 聚合）与 `user-svc`（被聚合的第二个服务）：

```bash
docker compose up --build
# 访问 http://localhost:8000/docs/yao-api
```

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

## 安全说明与部署边界

### 已实现的防护

- **成对鉴权**：`doc_username` 与 `doc_password` 必须**同时设置**才开启登录；任一为空文档完全公开，且无默认用户名。
- **密码不下发**：前端只拿到 `auth_enabled` 布尔，明文密码绝不出现在 `config.json`；校验用恒定时间比较。
- **失败限速（防爆破）**：同一客户端 IP 在 60s 窗口内失败次数达到阈值（默认 50）后，该 IP 的请求**无论凭证是否正确**均返回 `429`（先判封禁再校验）；过期记录自动清理。多实例部署各实例独立计数，需自行替换为 Redis 等共享存储；可通过 `auth_rate_limit=False` 关闭。
- **受保护资源不缓存**：`/yao-api/openapi.json`、`/yao-api/config.json` 返回 `Cache-Control: no-store`（三个适配器一致），鉴权撤销后不会从浏览器缓存读取。
- **静态资源路径安全**：FastAPI/Flask 使用框架自带的安全静态文件服务；Django 适配器对解析后的真实路径做目录内校验，拒绝 `../`、绝对路径与符号链接逃逸。
- **前端渲染**：OpenAPI 描述 / Markdown 经 markdown-it 渲染且禁用原始 HTML；`info.contact/license/termsOfService` 仅放行 http(s)/mailto 链接（`javascript:`、`data:` 等降级为纯文本）；示例高亮以文本节点渲染，不使用 `innerHTML`；导出 HTML / 打印 PDF 同样禁用原始 HTML 并转义标题。
- **敏感值展示**：全局 Authorization / API Key 等在调试区仅显示「继承全局（已设置）」，不回显凭证值；演示回显接口对敏感 Header 仅返回掩码。
- **安全响应头**：SPA 与数据接口附带 `Content-Security-Policy` / `X-Content-Type-Options` / `Referrer-Policy` / `Permissions-Policy`（CSP 为兼容 Vite 注入允许 `'unsafe-inline'`，可在反向代理层收紧）。

### 部署时必须注意的边界

- **必须 HTTPS**：文档登录为 HTTP Basic，明文传输；任何对外服务都要在 nginx 等反代终止 TLS。
- **宿主应用原生文档不受保护**：yao-api-plus 的密码只保护 `/yao-api/*` 数据接口与文档页，宿主 FastAPI 自带的 `/openapi.json`、`/docs`、`/redoc` 仍然公开。生产环境请关闭原生文档：`FastAPI(docs_url=None, redoc_url=None, openapi_url=None)`。
- **访问限制**：文档密码是「防误访问」级别的轻量保护，不是强认证；请结合网关鉴权 / IP 白名单 / 内网部署。
- **演示账号**：`example/` 演示应用内置 `admin / yao123`，仅供本地验收，**不要用演示应用对外提供服务**。
- **全局参数存储**：调试区的全局 Header / Query 明文保存在浏览器 `localStorage`（跨会话保留），请勿在共用设备上保存真实长期凭证；文档登录凭证保存在 `sessionStorage`（关闭标签页即清除）。
- **跨域发送**：调试区可自由修改 Base URL，全局认证 Header 会随请求发送到目标域；目标与文档站点不同源时界面会提示，请确认目标可信。
- **浏览器 Cookie 限制**：脚本无法通过 XHR/fetch 设置 `Cookie` 请求头，调试区的 Cookie 参数在浏览器中**不会被发送**（界面已提示）；需要验证 Cookie 请在文档站点域下设置真实 Cookie 或使用 API 调试工具 / 后端代理。
- **X-Forwarded-For**：限速以直连客户端 IP 计数，反向代理场景需在宿主应用正确配置可信代理，否则所有请求可能被归为同一 IP。

## 已知功能限制

- 自动生成的示例不保证严格符合 Schema（循环引用截断为 `null`、`oneOf` 取首个分支、`any` 不生成），界面标注「自动生成 · 未校验」。
- 多命名 `examples` 仅取第一个；`components/examples` 的 Example Object `$ref` 暂不解析。
- `prefixItems` 元组仅展示首元素；`not` / `if-then-else` / `contains` 仅提示查看 Open 原始定义。
- 调试区无法区分「未填写」与「主动发送空字符串」；不支持「本次禁用全局 Header」；数组型 Query 参数为单输入框。
- Script 代码生成（cURL / Python / JS）未注入参数与全局 Header；离线导出（Markdown / Word）尚未迁移到统一 Schema 解析层。
- 内置前端以 `base=/docs/yao-api/` 固定构建；自定义 `mount_path` 需自行 `vite build` 并传入 `frontend_dist`。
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
├── scripts/                 # 版本自增 / 前端产物同步（含完整性校验）/ 本地发布预演
├── docs/                    # 技术设计与调研（如 schema-feature-matrix.md、mount-path-research.md）
├── .github/workflows/       # CI（ruff + 前端检查 + 多版本 pytest + 构建）与手动确认的发布流程
└── Dockerfile / docker-compose.yml
```

文档职责划分与更新日志写法见 [AGENTS.md](AGENTS.md)：使用者可感知的变更写 `CHANGELOG.md`，操作与配置写本 README，实现细节留在 Git 提交中，设计与调研写 `docs/`。
