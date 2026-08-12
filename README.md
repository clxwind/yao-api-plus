# yao-api · Python 版 Knife4j

把 Knife4j 那套「本土化、开箱即用」的 API 文档体验搬到 Python 生态（FastAPI 优先）。
**前端完全自研（Vue 3 + Element Plus）**，后端只负责挂载构建产物、文档密码鉴权、可选的多服务聚合。

## 特性

- 一行接入：FastAPI / Flask / Django 应用零改造业务代码即获本土化文档
- 挂载自研前端 SPA 到任意子路径（默认 `/docs/yao-api`）
- 登录鉴权（可选）：`doc_username` 与 `doc_password` **成对设置**才开启；启用后前端先展示登录页，凭证正确才加载接口数据。二者任一为空则文档完全公开（无默认用户名）
- 多服务聚合：合并多个 OpenAPI 到统一入口
- 自定义 Markdown 文档页、全局参数、接口搜索、离线导出（Markdown/HTML/Word）

## 安装

```bash
pip install yao-api
# 或本地开发（含可选依赖：python-docx / flask / django / uvicorn）
pip install -e .[all]
```

前端构建产物会随包一起打进 wheel（位于 `yao_api/ui/dist`），因此 `pip install yao-api` 后**无需单独构建前端**即可使用：默认即挂载内置 SPA。仅当你要自定义前端时才需要自行 `vite build` 并传 `frontend_dist`。

```bash
cd frontend
npm run build:docs   # 仅在自定义前端时才需要（base 已固为 /docs/yao-api/）
```

## 用法（FastAPI）

```python
from fastapi import FastAPI
from yao_api import YaoAPI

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
from yao_api import YaoFlask

app = Flask(__name__)
# 不传 frontend_dist 即使用包内置 SPA（pip install 后无需自行 build 前端）
YaoFlask(app, spec=my_openapi_dict, doc_username="admin", doc_password="yao123")
```

## 用法（Django）

```python
# urls.py
from yao_api import YaoDjango
# 不传 frontend_dist 即使用包内置 SPA
yao = YaoDjango(spec=my_openapi_dict,
                 doc_username="admin", doc_password="yao123")
urlpatterns = [path("", include(yao.urlpatterns))]
```

## 命令行一键起服务

不想改业务代码、只想给已有的 ASGI 应用挂个文档？用 `yao-api-serve`（安装后自带）直接拉起：

```bash
# 给任意 FastAPI/Starlette 应用挂文档（--app 为 'module:attr'）
yao-api-serve --app myapp:app --port 8000

# 开启文档密码、自定义挂载路径与分组顺序
yao-api-serve --app myapp:app --mount-path /docs --doc-password secret \
          --group-order 订单,支付,用户 --title "我的 API"

# 指定自定义前端构建产物
yao-api-serve --app myapp:app --dist ./frontend/dist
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

本地开发期也可作为模块运行（等价于 console script）：`python -m yao_api.cli --app myapp:app`。

## 开发 / 测试

```bash
# 1) 安装含测试/适配器依赖
pip install -e ".[test,flask,django]"

# 2) 跑测试（任选其一）
pytest                                   # 推荐，跑全部
python tests/smoke.py                     # 冒烟：挂载/SPA/鉴权/聚合
python tests/test_adapters.py            # Flask/Django 适配器（缺依赖则跳过）
python tests/test_units.py               # 核心模块单测（auth/spec/aggregate/config/安全）

# 3) 本地前端联调（可选，仅自定义前端时需要）
cd frontend && npm install && npm run dev
```

- CI：`.github/workflows/ci.yml` 串联 `ruff` 静态检查 → 多 Python 版本（3.9~3.13）`pytest` → `build` + `twine check`。
- 仓库自带 `.venv`（managed python 3.13），离线环境下通过 `.venv/Lib/site-packages/yao-api-local.pth` 指向本地 `.deps` 与项目根，可直接 `python tests/*.py` 验证。

## 部署

### Docker（推荐）

```bash
# 构建并运行官方示例（文档挂在 /docs/yao-api）
docker build -t yao-api .
docker run -p 8000:8000 yao-api

# 生产：换成你自己的应用
docker run -p 8000:8000 yao-api \
  yao-api-serve --app your_pkg.your_module:app --host 0.0.0.0 --port 8000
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

进程管理可用 `gunicorn -k uvicorn.workers.UvicornWorker -w 4 your_app:app`，或用 `yao-api-serve` 配合 systemd/supervisor。

## 安全最佳实践

- **成对鉴权**：`doc_username` 与 `doc_password` 必须**同时设置**才开启登录；任一为空文档完全公开，且无默认用户名（避免弱默认凭据）。
- **必须 HTTPS**：Basic 凭证明文传输，任何暴露公网的服务都要前置 TLS（见部署），否则密码可被中间人截获。
- **安全响应头**：SPA 与数据接口自动附带 `Content-Security-Policy` / `X-Content-Type-Options` / `Referrer-Policy` / `Permissions-Policy`，降低 XSS、嗅探、referrer 泄漏风险。
- **失败尝试限速（防爆破）**：默认对同一客户端 IP 的失败登录计数，窗口 60s 内超过 50 次返回 `429`。多实例部署请改用 Redis 等共享存储（替换 `AuthRateLimiter._failures`），否则各实例独立计数、效果会被水平扩展稀释。可通过 `auth_rate_limit=False` 关闭。
- **密码不下发**：前端只拿到 `auth_enabled` 布尔，明文密码绝不出现在 `config.json`；校验在服务端用恒定时间比较，防时序侧信道。
- **无原生弹窗**：401 不带 `WWW-Authenticate`，由自研前端渲染登录页，避免浏览器原生登录框遮挡。

## 发布到 PyPI（本地 Token 流程）

仓库托管在 gitee，PyPI 的 Trusted Publisher（OIDC）只支持 GitHub/GitLab，因此采用**本地 Token 上传**。脚本已封装好版本校验、构建、上传全流程。

**前置（只需一次）：**
```bash
pip install build twine
```

**每次发版标准动作：**
```bash
# 1) 自增版本号（同步改 pyproject.toml 与 yao_api/__init__.py）
python scripts/bump_version.py patch          # 0.1.0 -> 0.1.1

# 2) 仅当改了前端时，重建并同步前端到包内（否则用已提交的 yao_api/ui/dist）
python scripts/publish.py --rebuild-ui

# 3) 配置令牌并上传（令牌只存在环境变量，不进仓库）
# PowerShell：
$env:TWINE_USERNAME="__token__"
$env:TWINE_PASSWORD="pypi-你的令牌"            # 含 pypi- 前缀
python scripts/publish.py
# 或单变量写法：
$env:PYPI_TOKEN="pypi-你的令牌"
python scripts/publish.py
```

`scripts/publish.py` 会在上传前：
- 校验 `pyproject.toml` 与 `__init__.py` 版本一致；
- 在线查询 PyPI，若该版本已存在会直接中止（PyPI 不允许重传同版本），提示先 `bump_version.py`；
- 执行 `python -m build` + `twine check`。

其它有用参数：`--dry-run`（仅构建+校验，不上传，无需令牌）、`--no-build`（跳过构建直接上传已有 `dist/`）、`--skip-version-check`（离线时跳过在线检查）。

> ⚠️ **PyPI 不允许上传重复版本号**，所以每次发版必须先 bump。`bump_version.py` 还支持 `minor`/`major`/`--set X.Y.Z`，以及 `--tag`（打 `vX.Y.Z` 标签）、`--commit`（提交改动）。

### 方案 A：自动发布（gitee 镜像 → GitHub Actions 免令牌）

在保留上方**本地发布**的前提下，可叠加一套「推 gitee 自动发 PyPI」的自动化。原理：gitee 镜像到 GitHub → 打 `v*` tag 触发 `.github/workflows/release.yml` → 通过 **PyPI Trusted Publisher（OIDC）免令牌**发布。本地发布与自动发布**并存，互不冲突**。

**一次性配置：**
1. 在 GitHub 新建**同名空仓库** `yao-api`（不要勾选初始化 README/LICENSE，避免首次推送冲突）。
2. gitee 仓库「**设置 → 仓库镜像推送管理 → 添加镜像**」：
   - 镜像方向：**推送**（gitee → GitHub）
   - 目标地址：`https://github.com/<你的GitHub用户名>/yao-api.git`
   - 认证：你的 GitHub 用户名 + 有 `repo` 权限的 Personal Access Token
   - **勾选「推送时同步标签」**（Tag 不镜像就不会触发发布）
3. PyPI 项目 `yao-api` 的「**Publishing**」配置 Trusted Publisher：
   - PyPI project name：`yao-api`
   - Publisher：`GitHub`
   - Owner：`<你的GitHub用户名>`
   - Repository name：`yao-api`
   - Workflow name：`release.yml`
   - Environment name：`release`
4.（建议）GitHub 仓库的默认分支设为 `master`（与 gitee 一致），避免后续混乱。

**以后自动发版：**
```bash
python scripts/bump_version.py patch --tag     # 自增并打 vX.Y.Z 标签
git push && git push --tags                    # 推 gitee → 自动镜像到 GitHub
# → GitHub Actions 检测到 v* tag → 构建 + OIDC 免令牌发 PyPI
```
> 说明：`.github/workflows/release.yml` 已写好（tag 触发、构建前端、打包、OIDC 发布，无需任何 Token/Secret）。它**只在 GitHub 上生效**；gitee 上不会运行，也不影响本地发布。如需在 gitee 直连自动发布，需改用付费的 Gitee Go（已放弃）。

## 目录结构

```
yao-api/
├── yao_api/            # Python 服务层（auth / spec / config / aggregate / core / 适配器）
├── frontend/           # 自研前端源码（Vue3）
├── example/            # 演示 FastAPI 应用
└── tests/              # 冒烟测试
```
