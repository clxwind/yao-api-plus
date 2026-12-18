# YaoDoc — Python API 文档与在线调试工具

[![CI](https://github.com/clxwind/yaodoc/actions/workflows/ci.yml/badge.svg)](https://github.com/clxwind/yaodoc/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://github.com/clxwind/yaodoc/blob/main/LICENSE)

YaoDoc 借鉴 Knife4j 的本土化、开箱即用体验，为 Python 提供自研界面的 OpenAPI 文档与在线调试工具，支持 FastAPI、Flask 和 Django。它不是 Knife4j 官方项目，也不代表其维护方。

前端采用自研的 Vue 3 + Element Plus 界面，后端负责挂载构建产物、文档密码鉴权、可选的多服务聚合与在线调试。内置前端随包分发，可挂载到任意子路径，无需重新构建。

> **项目来源**：YaoDoc 是 yao-api-plus 的后续项目名称，基于原版 yao-api 0.1.2（MIT，Copyright (c) 2026 yao-api authors）持续开发。原项目的版权声明与 MIT 协议完整保留；本仓库的增强与修复由 YaoDoc 维护者完成，原项目历史贡献归属于原作者。
>
> **维护者**：GitHub [@clxwind](https://github.com/clxwind)
>
> **当前发行版本**：`0.4.0`
>
> **PyPI**：[yaodoc](https://pypi.org/project/yaodoc/)

## 核心功能

- **多框架接入**：FastAPI 自动读取应用 OpenAPI；Flask 和 Django 适配器接收项目提供的 OpenAPI spec。
- **任意路径挂载**：页面、静态资源与内部数据接口统一位于 `mount_path` 下；内置前端使用相对路径，改变挂载路径无需重新构建。
- **可选文档鉴权**：用户名与密码成对设置后启用；页面提供登录态，数据接口按鉴权开关保护。
- **多服务聚合**：合并多个远程 OpenAPI 到统一入口，并保留来源信息。
- **Schema 文档**：递归 DTO 字段、组合 Schema、`$ref`、约束与示例展示；支持自定义 Markdown 文档、分组顺序、接口搜索、主题换肤与离线导出。
- **在线调试**：默认发送真实请求，也可切换模拟响应；支持全局与局部 Header / Query、Path / Query / Header / Cookie / 请求体参数、示例生成和请求中止；响应体支持 Pretty / Raw 切换、JSON 语法高亮、逐层展开折叠与完整原文复制，JSON 请求体格式化不改变数字 / 字符串写法与重复键。
- **命令行与演示**：提供 `yaodoc` CLI，以及包含企业管理系统示例和 Schema 特性测试分组的演示应用。

Schema 覆盖矩阵见 [docs/schema-feature-matrix.md](https://github.com/clxwind/yaodoc/blob/main/docs/schema-feature-matrix.md)。
响应查看器的数据保真方式、性能阈值与限制见 [docs/json-response-viewer.md](https://github.com/clxwind/yaodoc/blob/main/docs/json-response-viewer.md)。

## 安装

### 从 PyPI 安装

```bash
pip install yaodoc

# 需要 Flask / Django 适配器或 Word 导出时追加 extras：
pip install "yaodoc[flask,django,docx]"
```

使用 uv 的项目可以直接添加为依赖：

```bash
uv add yaodoc
uv add "yaodoc[flask,django,docx]"
```

按需选择可选功能依赖：`yaodoc[flask]`、`yaodoc[django]`、`yaodoc[docx]`、`yaodoc[all]`。

### 从 GitHub 源码安装

```bash
git clone https://github.com/clxwind/yaodoc.git
cd yaodoc
pip install .

# 需要 Flask / Django 适配器或 Word 导出时追加 extras：
pip install ".[flask,django,docx]"
```

使用 uv 的项目也可以直接从源码添加：

```bash
uv add "yaodoc @ git+https://github.com/clxwind/yaodoc.git"
```

安装后无需 Node.js、前端源码或原仓库，内置前端随包提供。验证：

```bash
python -c "import yaodoc; print(yaodoc.__version__)"
```

前端构建产物已随 wheel 分发（位于 `src/yaodoc/ui/dist`），普通使用和自带示例均无需预先构建 `frontend/dist`。只有需要自定义前端时，才需要自行构建并传入 `frontend_dist`。

## 快速开始（FastAPI）

```python
from fastapi import FastAPI
from yaodoc import YaoDoc

app = FastAPI(title="订单服务")


@app.get("/hello")
def hello():
    return {"message": "hello"}


YaoDoc(app)
```

保存为 `main.py` 后启动：

```bash
uvicorn main:app --reload
```

访问 `http://localhost:8000/yaodoc/`。在页面中可以看到 `/hello` 接口，并在在线调试区直接发送请求。默认挂载路径可省略，也可通过 `mount_path` 自定义。

`YaoDoc` 仅支持 FastAPI 及其子类；传入纯 Starlette 或其他 ASGI 应用会在初始化时明确报错，不会注册路由或修改宿主应用。Flask / Django 请使用对应的 `YaoFlask` / `YaoDjango` 适配器。

需要标题、分组、鉴权与聚合等配置时，使用后续「FastAPI 常用配置」；文档鉴权规则见「鉴权」章节。

## 使用指南

### FastAPI 常用配置

```python
from fastapi import FastAPI
from yaodoc import YaoDoc

app = FastAPI(title="订单服务")

YaoDoc(
    app,
    mount_path="/yaodoc",   # 可省略；也可改为 /api-reference 等路径
    title="订单服务 API",
    description="订单、支付、用户相关接口文档",
    version="1.0.0",
    group_order=["订单", "支付", "用户"],
    doc_username="admin",              # 可选：与 doc_password 成对设置才开启登录
    doc_password="yao123",             # 可选：与 doc_username 成对设置才开启登录
    aggregation=[{"name": "用户服务", "url": "http://user-svc/openapi.json"}],
)
```

- `title`、`description`、`version` 不传时从 FastAPI 应用读取。
- `group_order` 只影响展示顺序，不修改 API 分组。
- 鉴权开启后页面先显示登录页，凭证正确才加载受保护数据；只设置用户名或密码会报错。
- `allowed_connect_origins`、`global_headers`、`custom_docs`、`frontend_dist` 等参数见后续对应章节或类签名。

### Flask

Flask 适配器本身不会从 Flask 路由自动生成 OpenAPI。需要传入项目现有的 OpenAPI spec，或通过 `openapi_url` 提供可访问的 OpenAPI JSON 地址：

```python
from flask import Flask
from yaodoc import YaoFlask

app = Flask(__name__)
spec = {...}  # 项目自己的 OpenAPI 生成或 JSON 导出结果

YaoFlask(
    app,
    spec=spec,
    auth_username="admin",
    doc_password="yao123",
)
```

- `spec` 是 OpenAPI 字典；`openapi_url` 是完整 URL，由适配器通过 HTTP 拉取。
- 两者都未提供时，文档使用空的 `paths`；拉取失败也会回退为空 spec。
- 不传 `frontend_dist` 时使用包内置 SPA。

### Django

```python
# urls.py
from django.urls import include, path
from yaodoc import YaoDjango

spec = {...}  # 同上：项目自己的 OpenAPI 生成或 JSON 导出结果

yao = YaoDjango(
    spec=spec,
    auth_username="admin",
    doc_password="yao123",
)
urlpatterns = [
    path("", include(yao.urlpatterns)),
]
```

Django 适配器同样不会自动生成 OpenAPI；请传入 `spec` 或设置 `openapi_url`。`YaoDjango.urlpatterns` 中的规则顺序为：数据接口（精确）→ 无末尾斜杠重定向 → 页面 / 静态资源（前缀）。

### 命令行

CLI 适合尚未自行初始化 `YaoDoc` 的 FastAPI 应用：

```bash
# APP 为 'module:attr'；仅支持 FastAPI 及其子类
yaodoc myapp:app --port 8000

# 开启文档密码、自定义挂载路径与分组顺序
yaodoc myapp:app --mount-path /api-reference \
  --doc-username admin --doc-password secret \
  --group-order 订单,支付,用户 --title "我的 API"

# 指定自定义前端构建产物
yaodoc myapp:app --dist ./frontend/dist

# 聚合其他服务的 OpenAPI（可重复；格式 NAME=URL）
yaodoc myapp:app --aggregation 用户服务=http://user-svc:8001/openapi.json
```

| 参数 | 默认值 | 说明 |
| --- | --- | --- |
| `app` / `--app` | 必填 | FastAPI 应用导入字符串（含 FastAPI 子类），如 `yaodoc myapp:app` |
| `--host` | `0.0.0.0` | 监听地址 |
| `--port` | `8000` | 监听端口 |
| `--mount-path` | `/yaodoc` | 文档挂载路径 |
| `--openapi-url` | `/openapi.json` | 应用原生 OpenAPI 地址 |
| `--title` | 取应用 title | 文档标题 |
| `--description` | 取应用 description | 文档简介 |
| `--version` | 取应用 version | API 版本号 |
| `--doc-password` | 关闭 | 文档登录密码；必须与 `--doc-username` 同时设置 |
| `--doc-username` | 关闭 | 文档登录用户名；必须与 `--doc-password` 同时设置 |
| `--group-order` | 无 | 逗号分隔的分组顺序 |
| `--aggregation` | 无 | 聚合的远程 OpenAPI，可重复；格式 `NAME=URL`（仅传 URL 时以 URL 作为名称） |
| `--dist` | 内置 `ui/dist` | 自定义前端构建产物目录 |
| `--allow-origin` | 同源 | 允许在线调试跨源请求的目标源（可重复） |

本地开发期可通过 `uv run yaodoc myapp:app` 或 `uv run python -m yaodoc.cli myapp:app` 运行；`--app myapp:app` 写法仍然支持。

CLI 的 `--reload` 已移除。需要开发期热重载时，请在业务应用中初始化 `YaoDoc`，再使用原生 `uvicorn --reload` 启动该应用；直接对未初始化 `YaoDoc` 的普通应用运行 `uvicorn --reload`，不会自动获得 CLI 注入的聚合、认证等配置。

CLI 只为 FastAPI 应用挂载文档；不要对已经自行初始化 `YaoDoc` 的应用（如 `example.main:app`）再运行 CLI，否则会重复挂载。

### 示例应用与 Compose

- **普通示例**：`example.main:app` 已在应用内完整初始化 `YaoDoc`，包含演示账号 `admin / yao123`、分组顺序、全局 Header 与自定义文档「更新日志」。使用 `uvicorn example.main:app`、`run_example.py` 或 Docker 默认命令启动，默认不聚合其他服务。它使用包内置前端，无需预先构建 `frontend/dist`。
- **Compose 聚合演示**：`docker-compose.yml` 用原生 Uvicorn 启动 `example.main:app`，并通过示例专用环境变量启用聚合：

  ```bash
  YAODOC_EXAMPLE_AGGREGATION='[{"name":"用户服务","url":"http://user-svc:8001/openapi.json"}]'
  ```

  变量值为 JSON 数组，结构与 `YaoDoc(aggregation=...)` 一致。被聚合的 `user-svc` 仅在 Compose 内网可达。
- **英文展示应用**：`example.showcase:app` 是面向英文 README 与新用户快速体验的「Store Management API」（用户 / 商品 / 订单 / 文件 / 系统 5 个分组、14 个接口），全部为内存数据、无需登录，重启即复位：`uv run uvicorn example.showcase:app --host 127.0.0.1 --port 8000`，访问 `http://127.0.0.1:8000/yaodoc/`。
- **CLI 演示应用**：`example.cli_demo:app` 供 `yaodoc` 使用；它与 `example.main:app` 是两种独立启动方式，不要混用。

普通示例与 Compose 聚合演示都使用演示凭证 `admin / yao123`，仅供本地和验收使用，**不可用于生产环境**；对外部署前必须替换凭证或关闭示例文档。

### 路径与访问边界

`mount_path` 是文档工具使用的保留路由命名空间。默认路径与其他元素如下：

| 路径 | 内容 | 鉴权开启时的访问 |
| --- | --- | --- |
| `{mount_path}/` | 文档页面；无末尾斜杠访问会重定向至此 | 公开（登录页需要先加载静态资源） |
| `{mount_path}/assets/*` | 内置前端 JS / CSS / favicon | 公开 |
| `{mount_path}/auth.json` | 是否启用登录及认证类型，不含密码 | 公开 |
| `{mount_path}/openapi.json` | 聚合后的 OpenAPI 文档 | 需要文档凭证 |
| `{mount_path}/config.json` | 页面配置、全局参数与部署前缀 | 需要文档凭证 |

鉴权未启用时，以上数据接口同样公开。文档密码只保护挂载路径下的 `openapi.json` / `config.json` 数据接口；页面与静态资源仍需公开以加载登录流程，宿主应用自带的 `/docs`、`/redoc`、`/openapi.json` 也不受保护。

其他规则：

- 无末尾斜杠访问页面时，FastAPI 返回 `307`、Flask 返回 `308`、Django 返回 `302`，均使用相对 `Location` 并保留查询参数。
- `mount_path` 允许有无末尾斜杠；拒绝 `/`、完整 URL、查询参数 / 片段、空白、`..` 等存在安全歧义的写法。
- OpenAPI 规范化只精确剔除文档工具自身的三个内部数据接口路径，不按前缀删除业务接口；位于挂载路径下的业务接口仍会保留在 Schema 中。

**路由冲突检测与匹配行为按框架区分：**

| 框架 | 初始化时的冲突检测 | 初始化后与匹配行为 |
| --- | --- | --- |
| FastAPI | 检测已存在的路由路径是否等于或位于 `mount_path` 之下，以及会吞掉 `mount_path` 的父级 `Mount` | 初始化后才注册到 `mount_path` 下的业务路由会被静态 `Mount` 覆盖；其 Schema 保留，生成文档时记录警告 |
| Flask | 检测已有 URL 规则；对含转换器的规则按首个转换器之前的字面量前缀判断是否吞掉挂载路径 | 之后注册的规则按 Werkzeug 规则特异性匹配；更具体的业务规则仍可访问 |
| Django | `YaoDjango` 不接收宿主应用对象，不自动检测项目现有 `urlpatterns` | 按宿主 `urlpatterns` 顺序匹配；位于 `mount_path` 下的业务路由如排在 `include(yao.urlpatterns)` 之前可优先匹配 |

FastAPI 的普通单段动态路由（如 `/docs/{name}`）不会被当作父级容器处理；其是否先匹配取决于 Starlette 的路由注册顺序。不要将业务路由放在保留的 `mount_path` 命名空间下。

### 鉴权

文档鉴权使用 HTTP Basic，用户名与密码必须成对配置：

- FastAPI：`doc_username` + `doc_password`。
- Flask / Django：`auth_username` + `doc_password`。
- 两项都设置（非空）才开启；两项都未设置（`None` 或空字符串）时公开，且没有默认用户名；只设置其中一项会在初始化或 CLI 启动时报错，不会静默关闭认证。
- 非空字符串按原样视为有效配置，不会自动裁剪；空白字符串也属于非空。
- 前端只拿到 `auth_enabled` 布尔值，明文密码不会出现在 `config.json` 中；后端使用恒定时间比较。
- `openapi.json` 与 `config.json` 返回 `Cache-Control: no-store`，鉴权撤销后不会从浏览器缓存读取。
- 同一客户端 IP 在 60 秒窗口内失败次数达到阈值（默认 50）后，该 IP 的请求无论凭证是否正确均返回 `429`；过期记录自动清理。多实例部署各实例独立计数，需自行替换为共享存储；可通过 `auth_rate_limit=False` 关闭。
- 文档登录凭证只附加到当前实例的 `openapi.json` / `config.json` 请求，不会附加到在线调试的业务 API 请求，也不会发送给其他文档实例。

### 界面语言

文档界面支持简体中文（`zh-CN`）与 English（`en-US`），语言资源随内置前端打包，离线可用，无需任何服务端配置：

- 语言选择规则：优先使用手动保存的偏好；否则按浏览器语言列表（`navigator.languages`，回退 `navigator.language`）识别首个支持的语言，中文系列映射为简体中文，英文系列映射为 English，其它语言使用 English。
- 切换入口位于页面顶部操作区与登录页右上角，选项固定显示「简体中文 / English」；切换即时生效，不刷新页面，不丢失已打开的接口标签、调试输入、主题与登录状态。
- 手动选择后按文档实例保存到浏览器 `localStorage`（键 `ui-locale`，与主题等界面偏好一样按实例隔离）；自动识别结果不写入存储。
- 未声明 tags 的接口归入工具自动生成的「(未分组)」分组，只有该自动分组会随界面语言翻译；业务方显式声明的分组名（即使恰好叫「(未分组)」）原样显示，且不会与自动分组合并。group_order 按名称匹配：若同时存在显式声明的同名分组，则条目只对该业务分组生效。
- 只翻译 YaoDoc 自身生成的界面文案与 Element Plus 内置文案；接口名称、描述、分组名、Schema 与自定义 Markdown 等业务内容保持原样。界面（登录页、布局、首页、接口文档、Schema 字段树、在线调试、Script、全局参数）与离线导出的 Markdown / HTML / Word / PDF 均跟随当前语言；导出以启动导出时的语言生成，切换语言不影响已打开的接口标签、调试输入与响应。
- 前端国际化的长期约定（稳定业务标识、结构化消息、翻译键一致性、切换语言时的状态保留）见 [docs/i18n-design.md](https://github.com/clxwind/yaodoc/blob/main/docs/i18n-design.md)。

### 全局参数与调试

- 全局 Header 按名称不区分大小写继承到接口已声明的 Header；局部非空值覆盖全局，局部留空则继承全局。
- 全局 Query 仅追加接口未声明的附加参数；接口已声明的 Query 不会从全局 Query 补值。Query 名称匹配**区分大小写**，对全局 Query 的局部覆盖也按名称区分大小写。
- 在线调试默认发送真实请求，也可按接口切换为模拟响应；非 JSON 参数默认留空，JSON 请求体自动生成示例。
- 响应体以浏览器 `Response.text()` 解码后的完整文本为展示与复制的唯一来源（不是网络层原始字节；响应会完整读入内存，本轮不做流式读取）。默认 Pretty 结构化展示可解析 JSON，也可切换 Raw 逐字查看原文；支持语法高亮、逐层展开 / 折叠、全部展开 / 全部折叠、完整原文复制，并展示响应文本大小（按 UTF-8 估算）与实际 Content-Type。Mock、真实响应与 HTTP 错误状态下的响应体均正常展示；空响应、合法 `null`、非法 JSON 与普通文本有明确回退；Content-Type 声明与内容不符时提示但不阻止查看。
- 大响应树视图按「逻辑行数 + 单页累计 token 预览字符」双预算动态分页：超过任一首要预算即结束当前页，显示当前逻辑行范围与总数；顶部保留首页 / 上一页 / 下一页 / 末页与页码输入直接跳转，多页时底部增加共享同一状态的上一页 / 当前页与总页数 / 下一页紧凑栏，窗口上下边界标明未显示行数。页面起始位置与长字段路径采用紧凑开发者风格（`$[142].value`、`$[142]["user.name"]`），特殊键使用 JSON 字符串转义括号形式并保持长度保护；路径只用于位置说明，不改变重复键身份。用户主动翻页或跳转后，当前 `.doc-content` 自动滚到新页响应体开头；展开 / 折叠仍保持操作节点位置而不强制滚动。一页只是逻辑行片段，不伪装成完整 JSON 文档。每页重新分配字符预算，因此不会因累计预算耗尽而连续产生空字段预览；普通短字段完整显示，超长字段保留非空受控预览。翻页 / 全部展开只改变当前渲染窗口，DOM 行数与文本量严格受预算保护；任意逻辑行（包括大数组 / 大对象的末尾节点和嵌套对象子字段）都可通过树内翻页访问；未超预算的普通响应不显示分页控件。
- 重复键分别展示并带低干扰标记；大整数、指数、`-0`、小数写法与字符串转义形式按原文保留。超长单字段（原始 token 超过 160 字符）只显示有限预览与「预览 shown/count 字符」标记，title 同样受长度保护且不放入完整超长内容；点击字段后可复制完整原始 JSON token（含引号与转义）或解码文本，并可打开受控分段的「长字段查看」对话框：显示字段路径、键名 / 字段值、完整长度，在原始 token / 解码文本间切换（数字等无独立解码语义仅原始 token），用首段 / 上一段 / 下一段 / 末段 / 分段号跳转阅读，每段上限 10,000 字符；复制不受预览或分段限制。二进制媒体类型仅提示按 UTF-8 解码可能不可读，不提供文件预览 / 下载。
- Key / Value 采用独立 flex 布局：普通 JSON Key、引号与冒号始终单行完整显示，不被长 Value 挤压断行；Value 占用剩余空间自动换行且续行与 Value 起始位置对齐；极长 Key 使用单行省略 / 受控预览并复用查看与复制；极窄窗口下允许 Key 省略与树区域内部横向滚动，不产生页面级横向溢出。
- 响应查看受保守的资源限制保护：解析上限为 2 MiB 字符 / 50,000 节点 / 200 层嵌套，超限自动 Raw 并说明原因；同时渲染的树行数硬上限 1,000 行（含分页边界提示行），单页累计 token 预览不超过 24,000 字符；Raw 超出 100,000 字符后改为按 10,000 字符分段纯文本阅读（顶部完整分段导航，多段时底部增加上一段 / 当前段与总数 / 下一段紧凑栏，显示字符范围与完整长度，超过解析上限的大体积 Raw 同样可读；主动切段后滚到响应体开头）；长字段查看对话框内切段 / 原始解码切换只把对话框文本区滚回该段开头，不滚动主内容区。语法高亮最多 100,000 字符且 8,000 个 token，超限降级为纯文本并提示，复制始终取得完整文本。阈值依据与已知限制见 [docs/json-response-viewer.md](https://github.com/clxwind/yaodoc/blob/main/docs/json-response-viewer.md)。
- JSON 请求体「格式化」仅调整空白、缩进与排版：不改变数字 / 字符串 token，不合并重复键，不改变成员顺序；格式化失败或超限时保留原输入并提示，不改变实际发送机制。
- 每个接口标签页的响应、查看模式、折叠状态、分页位置与 Raw 分段位置相互独立：切换标签页后保留，切换语言 / 主题不重置，Pretty / Raw 来回切换保留页码与 Raw 分段，新响应到达时重置展开状态、页码与 Raw 分段并关闭长字段查看、清理旧选中状态，同时保留用户手动选择的查看模式；关闭标签后不残留相关状态。
- 主内容区通用悬浮返回顶部按钮：当前 `.doc-content` 向下滚动达到 400px 后显示，圆形上箭头按钮位于主内容区右下角，回到顶部后隐藏；支持四种主题、中英文 Tooltip / 无障碍名称与键盘操作，点击平滑滚动当前主内容容器（尊重 `prefers-reduced-motion`），不操作浏览器窗口。它只监听当前共享容器（不为隐藏 Tab 注册监听），切换接口 Tab 恢复各自滚动位置时同步按钮状态；与响应分页导航各自独立：前者回当前主内容顶部，后者回响应体开头。
- 重复发送同一接口或关闭其标签页时会中止未完成请求；不提供独立的请求取消按钮。
- 请求的 `servers` / 手动 Base URL 解析见「Base URL 与 Server Variable」；`Authorization` 等业务凭证完全由用户在全局参数或接口参数中配置。

### 跨源调试与 CSP

文档页默认 CSP 为 `connect-src 'self'`，因此默认只能请求同源地址。需要请求其他源时，在初始化时精确放行目标源（FastAPI / Flask / Django 参数一致，CLI 为可重复的 `--allow-origin https://api.example.com`）：

```python
YaoDoc(app, allowed_connect_origins=["https://api.example.com", "http://localhost:9000"])
```

- 只接受明确的 `http(s)://host[:port]` Origin；通配符、路径、查询参数、用户名密码、空值或其他 CSP 语法会报错。
- 只加入 `connect-src`，不放宽 `script-src` 等其他指令，也不绕过目标服务的 CORS 或浏览器混合内容限制。
- 所有跨源业务请求在发送前都会弹出确认并展示实际目标地址；Query、请求体与自定义 Header 同样可能包含敏感数据，取消则不发送。
- 多个 CSP 响应头会同时生效（取交集）；在反向代理层调整时必须先隐藏应用下发的头，再添加完整策略。优先使用应用层白名单。
- 同源业务请求会携带浏览器 Cookie 并接受 `Set-Cookie`；跨源请求（包括白名单目标）不携带浏览器 Cookie、不保存 `Set-Cookie`。
- 浏览器不允许脚本通过 XHR / fetch 设置 `Cookie` 请求头；调试区的 Cookie 参数在浏览器中不会发送，界面会提示。需要验证 Cookie 时，请在文档站点域下设置真实 Cookie 或使用 API 调试工具 / 后端代理。
- 在线调试使用 `redirect: 'manual'`，目标返回重定向时立即阻止并提示，不向下一跳发送请求体、Query、自定义 Header 或凭证，也不自动重试。文档页面自身的末尾斜杠重定向不受影响。

### Base URL 与 Server Variable

在线调试的业务请求地址与文档挂载路径无关，按以下优先级解析（挂载路径不参与拼接）：

1. 用户手动填写的有效 Base URL（完整 http(s) 地址或以 `/` 开头的路径；清空后恢复自动解析，按接口独立保留）；
2. 当前 Operation 声明的 `servers`；
3. Path Item 声明的 `servers`；
4. OpenAPI 全局 `servers`（多个时稳定取第一个）；
5. 未声明服务器时：浏览器 Origin 加宿主应用部署前缀（`root_path`）；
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
| servers 含变量 `{scheme}://{host}/v3`，且变量有 `default` | 按各变量 `default` 替换后请求 |

规则细节：

- 服务器地址可以是绝对地址、以 `/` 开头的根相对地址或普通相对地址；相对地址按所属 OpenAPI 文档的来源解析（主文档为宿主 `openapi_url`，聚合文档为拉取地址，发生重定向时以最终地址为准），而不是文档页面地址。
- Server Variable 必须声明 `default`；缺少 `default` 即视为无效声明，**不会**改用枚举首项或其他服务器。
- 已声明部署路径的 servers 不会再拼接部署前缀；追加接口路径时保留服务器 URL 中的路径部分，避免重复斜杠。
- 非 http(s)、嵌入用户名密码、含查询参数或片段的地址会阻止发送并明确提示。
- 多服务聚合时，远程服务的全局 `servers` 会下沉到其 Path Item，并附来源标记（`x-yao-api-source`，已脱敏去除凭证与查询参数）；远程文档未声明 servers 时不会继承主文档的全局 servers，而是阻止发送并提示手动设置 Base URL。
- 同一 Path Item 来自多个服务时整体采用后者（Operation 与来源标记保持一致）；多个全局 servers 时取第一个。

### 兼容性与迁移

YaoDoc 是 yao-api-plus 的后续项目名称，基于原版 yao-api 持续开发。升级前请先卸载旧名称依赖，再安装新名称；旧名称 yao-api-plus 0.3.0 的发行记录与原始 yao-api 历史保持可追溯。

**从 yao-api-plus 迁移到 YaoDoc：**

- 分发名称由 `yao-api-plus` 改为 `yaodoc`，Python 导入由 `yao_api_plus` 改为 `yaodoc`。
- FastAPI 入口由 `YaoAPI` 改为 `YaoDoc`；`YaoFlask`、`YaoDjango` 与 `order` 名称保持不变。
- CLI 由 `yao-api-plus-serve` 改为 `yaodoc`，推荐使用 `yaodoc main:app`（原有 `--app` 参数仍可用）。
- 默认访问路径由 `/docs/yao-api-plus/` 改为 `/yaodoc/`；自定义 `mount_path` 继续支持。
- 旧浏览器 `yao-api-plus` 命名空间中的全局参数与主题设置不会自动继承，旧存储数据不会自动读取、迁移或删除；升级后需重新登录并重新配置全局参数。
- 不提供旧 Python 导入包、`YaoAPI` 类别名、旧 CLI、旧默认路径或旧存储命名空间的自动兼容入口。

**从原 yao-api 迁移：**

- Python 导入：`from yao_api import YaoAPI` → `from yaodoc import YaoDoc`（`YaoFlask` / `YaoDjango` / `order` 同理）；类名、主要函数签名和接入方式保持一致。
- CLI：`yao-api-serve` → `yaodoc`；不保留旧导入路径或旧命令的兼容别名，请一并卸载原 `yao-api` 包以免两者同时挂载。
- 访问路径统一为挂载路径体系：默认页面为 `/yaodoc/`，内部数据接口位于同一挂载路径下，原 `/yao-api/*` 前缀不再使用；反向代理 / 网关白名单需同步放行新路径。`x-yao-api-order` 排序扩展键保持不变。
- 原项目的版权、作者署名及历史记录保留不变；原 yao-api 的历史版本与 `v0.1.0` Tag 不调整，YaoDoc 的独立版本从 `0.2.0` 开始。

**从 0.2.1 升级（兼容性变更）：**

| 0.2.1 | 现在 |
| --- | --- |
| 页面 `/docs/yao-api/`，数据接口 `/yao-api/*.json` | 页面、静态资源与数据接口统一位于 `mount_path` 下，默认 `/yaodoc/` |
| 自定义 `mount_path` 需重新构建前端并传 `frontend_dist` | 内置前端采用相对路径，自定义 `mount_path` 直接可用，无需重新构建 |
| 自行构建并传入 `frontend_dist` 的自定义前端 | 需用相对 base（`./`）重新构建，旧的绝对 base 产物在非 `/docs/yao-api/` 路径下会白屏 |
| 无实例隔离的存储键 | 浏览器存储按文档实例隔离；旧键不读取、不迁移、不删除，需要重新登录和重新配置全局参数 |

- 升级后默认访问地址变为 `/yaodoc/`；如需保持旧页面地址可显式设置 `mount_path="/docs/yao-api"`，但数据接口仍迁移至 `/docs/yao-api/*.json`。
- 前端代理、网关白名单、书签与自动化脚本若引用 `/yao-api/openapi.json` 等旧地址，请改为 `{mount_path}/openapi.json`。
- 鉴权参数成对设置、CLI 热重载方式分别见「鉴权」与「命令行」。
- 直接调用 `YaoDoc` 时只接受 FastAPI 及其子类；纯 Starlette 或其他 ASGI 应用会在注册路由、修改宿主应用之前明确报错。

## 部署

### Docker

```bash
# 构建并运行官方示例（文档挂在 /yaodoc/）
docker build -t yaodoc .
docker run -p 8000:8000 yaodoc

# 生产：换成自己的应用
docker run -p 8000:8000 yaodoc \
  yaodoc your_pkg.your_module:app --host 0.0.0.0 --port 8000
```

### docker-compose（聚合演示）

`docker-compose.yml` 编排了 `docs`（用原生 Uvicorn 启动完整配置的 `example.main:app`，并通过示例专用环境变量额外聚合）与 `user-svc`（被聚合的第二个服务）。`user-svc` 带有健康检查，`docs` 会在其 OpenAPI 真正可用后再启动，避免启动期聚合拿到连接失败：

```bash
docker compose up --build
# 访问 http://localhost:8000/yaodoc/
```

Compose 保留普通示例的登录、分组顺序、全局 Header 与自定义文档；`user-svc` 仅在 Compose 内网可达，不额外暴露到宿主机。演示凭证仅用于本地验收，不可用于生产环境。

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

多进程 ASGI 部署推荐使用 Uvicorn 自带的多 worker 模式：

```bash
uvicorn your_app:app --host 0.0.0.0 --port 8000 --workers 4
```

如需继续使用 Gunicorn，请单独安装 `uvicorn-worker` 包，并在 Gunicorn 中指定 `-k uvicorn_worker.UvicornWorker`；`uvicorn.workers.UvicornWorker` 已弃用，本项目不为此新增依赖。`yaodoc` 以单进程方式运行，需要多 worker 时请在业务应用中初始化 `YaoDoc` 后启动自己的 ASGI 入口。进程管理可配合 systemd / supervisor。

### 反向代理带部署前缀（如 `/backend`）

文档挂载路径与宿主应用的部署前缀是两个独立概念：`mount_path` 只负责文档工具自身的页面 / 静态资源 / 数据接口；部署前缀由**框架提供的标准信息**告知应用，再由 `config.json` 的 `root_path` 字段下发给前端，用于解析业务请求地址。不要从文档 URL 结构猜测前缀，也不要直接信任任意 `X-Forwarded-Prefix` 请求头。

nginx（剥离前缀转发，TLS 终止于代理）：

```nginx
location /backend/ {
    proxy_pass http://127.0.0.1:8000/;           # 末尾 / 表示剥离 /backend 前缀
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-Host $host;
}
```

应用侧按框架标准方式声明部署前缀（无需修改 YaoDoc 参数）：

| 框架 | 配置方式 | 前缀来源 |
| --- | --- | --- |
| FastAPI / ASGI | `uvicorn app:app --root-path /backend --proxy-headers`（或 `FastAPI(root_path="/backend")`） | 请求的 ASGI `root_path` |
| Flask / WSGI | WSGI 服务器设置 `SCRIPT_NAME=/backend`（或 `ProxyFix(app, x_prefix=1)` 并由代理传 `X-Forwarded-Prefix`） | `request.script_root` |
| Django | `FORCE_SCRIPT_NAME = "/backend"`（或 WSGI 服务器设置 `SCRIPT_NAME`） | 请求的脚本前缀 |

配置正确后：页面、静态资源与数据接口均在外部前缀下可用；无末尾斜杠访问时返回**相对** `Location`（保留前缀与查询参数）；`config.json` 按当前请求返回 `root_path`（`Cache-Control: no-store`，不同前缀之间不会互相污染）。未声明前缀时代理会丢失前缀、业务请求会打到错误的根路径——这是部署配置问题，本工具不做自动兼容。

## 安全说明

### 已实现的防护

- **静态资源路径安全**：FastAPI / Flask 使用框架自带的安全静态文件服务；Django 适配器对解析后的真实路径做目录内校验，拒绝 `../`、绝对路径与符号链接逃逸。
- **前端渲染**：OpenAPI 描述 / Markdown 经 markdown-it 渲染且禁用原始 HTML；`info.contact/license/termsOfService` 仅放行 http(s)/mailto 链接（`javascript:`、`data:` 等降级为纯文本）；示例高亮以文本节点渲染，不使用 `innerHTML`；导出 HTML / 打印 PDF 同样禁用原始 HTML 并转义标题。
- **敏感值展示**：全局 Authorization / API Key 等在调试区仅显示「继承全局（已设置）」，不回显凭证值；演示回显接口对敏感 Header 仅返回掩码。
- **安全响应头**：SPA 与数据接口附带 `Content-Security-Policy` / `X-Content-Type-Options` / `Referrer-Policy` / `Permissions-Policy`。CSP 跨源白名单规则见「跨源调试与 CSP」。
- **浏览器存储按文档实例隔离**：全局 Header / Query 保存在 `localStorage`（跨会话保留），文档登录凭证保存在 `sessionStorage`（关闭标签页清除）。存储键以文档页面地址（协议 + 主机 + 完整部署路径，忽略 query / hash）作为实例标识，格式为 `yaodoc:{实例标识}:{数据键}`；同源下不同挂载路径 / 反向代理路径的文档实例互不读取对方的凭证与全局参数。界面偏好（主题、侧栏折叠、手动选择的语言）同样按实例保存。
- **旧存储键不自动迁移**：旧版本使用的 `yao-api-auth`、`yao-api-global-params`、`yao-api-ui-theme` 等键及旧名称 `yao-api-plus` 的实例命名空间数据不会被读取、迁移或删除；升级后需重新登录并重新配置全局参数。
- **X-Forwarded-For**：限速以直连客户端 IP 计数；反向代理场景需在宿主应用正确配置可信代理，否则所有请求可能被归为同一 IP。

### 部署时必须注意的边界

- **必须 HTTPS**：文档登录为 HTTP Basic，明文传输；任何对外服务都要在 nginx 等反代终止 TLS。
- **宿主应用原生文档不受保护**：YaoDoc 的密码只保护挂载路径下的 `openapi.json` / `config.json` 数据接口，宿主 FastAPI 自带的 `/openapi.json`、`/docs`、`/redoc` 仍然公开。生产环境请关闭原生文档：`FastAPI(docs_url=None, redoc_url=None, openapi_url=None)`。
- **访问限制**：文档密码是「防误访问」级别的轻量保护，不是强认证；请结合网关鉴权 / IP 白名单 / 内网部署。
- **演示账号**：`example/` 演示应用内置 `admin / yao123`，仅供本地验收，**不要用演示应用对外提供服务**。
- **存储不是安全沙箱**：实例级存储隔离只是命名空间隔离，同一源下的任何页面仍可读取整个 `localStorage` / `sessionStorage`（含其他实例的凭证与全局参数）；未新增凭证加密。请勿在共用设备上保存真实长期凭证。

## 已知功能限制

- 自动生成的示例不保证严格符合 Schema（循环引用截断为 `null`、`oneOf` 取首个分支、`any` 不生成），界面标注「自动生成 · 未校验」。
- 多命名 `examples` 仅取第一个；`components/examples` 的 Example Object `$ref` 暂不解析。
- `prefixItems` 元组仅展示首元素；`not` / `if-then-else` / `contains` 仅提示查看原始定义。
- 调试区无法区分「未填写」与「主动发送空字符串」；不支持「本次禁用全局 Header」；数组型 Query 参数为单输入框。
- 调试区不提供独立的请求取消按钮；重复发送同一接口或关闭其标签时会中止未完成请求。
- Script 代码生成（cURL / Python / JS）未注入参数与全局 Header；离线导出（Markdown / Word）尚未迁移到统一 Schema 解析层。
- 界面语言仅提供简体中文与英文；繁体中文等中文变体统一显示为简体中文。技术标识（HTTP 方法、Content-Type、请求体模式、Schema 类型、状态短语等）在两种语言下均保持原样。
- 多服务聚合时若多个来源（含主文档）声明了同一个 Path Item，整体采用后者，前者该路径下的所有 Operation 会从文档中消失（不会产生错误的请求目标）；按方法合并尚未实现。
- 部署前缀必须按框架标准方式配置（见「反向代理带部署前缀」），代理剥离前缀但未告知应用的部署无法自动识别。
- 开发工具链（vite 5 / vitest 2 / happy-dom 15 / vue-tsc 2）存在需跨大版本升级才能修复的 npm 安全公告，仅影响开发期，不进入发布产物。
- 原版 yao-api 同进程共存已通过 Flask 适配器验证，详见 [docs/mount-path-research.md](https://github.com/clxwind/yaodoc/blob/main/docs/mount-path-research.md)。

完整的 Schema 支持矩阵见 [docs/schema-feature-matrix.md](https://github.com/clxwind/yaodoc/blob/main/docs/schema-feature-matrix.md)。

## 开发与测试

面向项目开发者。Python 侧统一使用 [uv](https://docs.astral.sh/uv/) 管理开发环境与依赖（默认 Python 3.12，见 `.python-version`，依赖锁定在 `uv.lock`，运行兼容范围保持 `Python >= 3.9`）；前端使用 `npm`。

### 初始化环境

```bash
uv sync

# 添加依赖示例（按需使用）
# uv add <pkg>                # 添加运行时依赖
# uv add --group dev <pkg>    # 添加开发依赖
```

### 启动本地示例与前端联调

```powershell
# Windows PowerShell：启动 CLI 演示应用（使用包内置前端）
uv run yaodoc example.cli_demo:app --port 8000

# 启动完整配置的演示应用（使用包内置前端，无需预先构建 frontend/dist）
uv run python run_example.py

# 前端独立开发（默认使用 public/*.json Mock）
Set-Location frontend
npm ci
npm run dev

# 前端联调本地后端（http://localhost:8000）
$env:VITE_USE_BACKEND = "true"
npm run dev
```

```bash
# Linux / macOS
uv run yaodoc example.cli_demo:app --port 8000
uv run python run_example.py

cd frontend && npm ci && npm run dev
VITE_USE_BACKEND=true npm run dev
```

前端独立开发默认访问 `http://localhost:5173/yaodoc/`。

### 代码检查与测试

```bash
# Python 静态检查（全仓库）
uv run ruff check .

# Python 单元测试、适配器测试与冒烟测试
uv run pytest
uv run python tests/smoke.py

# 前端类型检查与单元测试
cd frontend && npm ci
npm run typecheck
npm test
cd ..

# 校验 uv.lock 与 pyproject.toml 一致性
uv lock --check
```

### 构建与打包

```bash
# 修改前端源码后，构建并同步内置前端
cd frontend && npm ci && npm run build:docs
cd ..
uv run python scripts/sync_ui_dist.py

# 构建 wheel 与 sdist，并校验元数据
uv build
uv run twine check dist/*.whl dist/*.tar.gz

# 本地发布预检：固定写入 dist-preflight/，不覆盖正式 dist/，不上传 PyPI
uv run python scripts/publish.py
```

- **CI**：`.github/workflows/ci.yml` 基于 `uv`（锁定依赖 + `uv lock --check`）：`ruff` 全仓库静态检查 → 前端 `typecheck` + `npm test` → 多 Python 版本（3.9~3.13）`pytest` 与冒烟测试 → 前端生产构建（不含开发 Mock）+ `sync_ui_dist.py` 完整性校验 + `uv build` + `twine check`。
- **版本管理**：`scripts/bump_version.py` 同步 `pyproject.toml`、`src/yaodoc/__init__.py`、`frontend/package.json`、`frontend/package-lock.json`（顶层与 `packages[""]`）和 `uv.lock`，共五个文件、六个版本字段。`uv run python scripts/bump_version.py --check` 校验一致性；脚本只负责版本更新、预览和校验，不执行 Git commit 或创建 Tag。
- **本地发布预检**：`scripts/publish.py` 的产物目录固定为仓库根目录下的 `dist-preflight/`，不提供自定义目录参数；只清理该目录内可确认的旧发行文件和 uv 生成的 `.gitignore`，拒绝符号链接和 Windows junction，并要求恰好一个 wheel 和一个 sdist。
- **发布**：`.github/workflows/release.yml` 仅由人工 `workflow_dispatch` 触发，要求已有 `vX.Y.Z` Tag 并显式确认；Tag 格式、Tag 存在性与检出 commit 一致性在安装依赖前校验，随后校验源码版本与最终 wheel/sdist 元数据版本。`confirm_publish` 默认 `false`，仅构建、校验并上传 artifact，不运行 Publish Job；只有 Publish Job 拥有 `release` Environment 与 `id-token: write` OIDC 权限。正式发布前需配置 Trusted Publisher；普通 push 或创建 Tag 不会自动发布。

## 目录结构

```text
yaodoc/
├── AGENTS.md                # 开发协作规范：文档职责、更新日志写法与常用约定
├── CHANGELOG.md             # 各版本的新增、优化与修复
├── src/yaodoc/              # Python 包：auth / spec / config / aggregate / security / core / 适配器 / ui/dist
├── frontend/                # 自研前端源码（Vue 3 + TS + Element Plus），含 vitest 测试与 OpenAPI 测试夹具
├── example/                 # 演示应用：企业管理系统业务分组 + schema_tests/ 特性测试分组
├── tests/                   # pytest 单测 / 适配器测试 / 冒烟测试
├── scripts/                 # 版本自增 / 前端产物同步 / 本地发布预检
├── docs/                    # 技术设计与调研（如 schema-feature-matrix.md、mount-path-research.md、i18n-design.md）
├── .github/workflows/       # CI（ruff + 前端检查 + 多版本 pytest + 构建）与手动确认的发布流程
├── LICENSE / THIRD_PARTY_LICENSES.md  # 项目与第三方许可声明
└── Dockerfile / docker-compose.yml
```

文档职责划分与更新日志写法见 [AGENTS.md](https://github.com/clxwind/yaodoc/blob/main/AGENTS.md)：使用者可感知的变更写 `CHANGELOG.md`，操作与配置写本 README，实现细节留在 Git 提交中，设计与调研写 `docs/`。

## 许可证

项目自身代码以 MIT 许可证发布，完整文本见 [LICENSE](https://github.com/clxwind/yaodoc/blob/main/LICENSE)；原 yao-api 项目、yao-api-plus contributors 与 YaoDoc contributors 的版权声明及 MIT 许可一并保留，当前维护者信息见 `pyproject.toml` 与 GitHub 项目主页。

内置前端打包了第三方组件，站点图标（favicon）的「yAo」字形轮廓取自开源字体 [Inter](https://github.com/rsms/inter)（Copyright The Inter Project Authors，SIL Open Font License 1.1），仅以内联矢量路径使用，不包含字体文件。wheel / sdist 元数据中的 SPDX `License-Expression` 为 `MIT AND BSD-2-Clause AND BSD-3-Clause AND ISC AND BlueOak-1.0.0 AND Zlib`，用于汇总实际打包代码涉及的许可；JSZip 选用 MIT 分支，pako 的 `lib/zlib` 部分适用 Zlib 许可。第三方组件的完整许可文本（含保守收录的生产依赖树）见 [THIRD_PARTY_LICENSES.md](https://github.com/clxwind/yaodoc/blob/main/THIRD_PARTY_LICENSES.md)。
