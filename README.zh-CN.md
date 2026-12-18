# YaoDoc — 面向 Python 的交互式 API 文档与调试工具

**简体中文** | [English](https://github.com/clxwind/yaodoc/blob/main/README.md)

[![CI](https://github.com/clxwind/yaodoc/actions/workflows/ci.yml/badge.svg)](https://github.com/clxwind/yaodoc/actions/workflows/ci.yml)
[![PyPI version](https://img.shields.io/pypi/v/yaodoc.svg)](https://pypi.org/project/yaodoc/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://github.com/clxwind/yaodoc/blob/main/LICENSE)

YaoDoc 是一个可自托管的 Python OpenAPI 文档与 API 调试工具，面向 FastAPI、Flask 和 Django。它借鉴 Knife4j 的开箱即用体验，以自研的 Vue 3 + Element Plus 界面提供接口文档、嵌套 Schema 浏览、真实请求调试、无损 JSON 响应查看器与文档导出；界面、主题和语言资源随包内置并可离线使用。YaoDoc 不是 Knife4j 官方项目，也不代表其维护方。

## 产品预览

![YaoDoc 中文接口文档：多层 DTO、可空字段、对象数组与约束](https://raw.githubusercontent.com/clxwind/yaodoc/main/docs/images/overview-zh.png)

*默认主题下的中文接口文档：多层嵌套 DTO、可空字段、对象数组、字段约束与请求示例。*

## 核心能力

- **清晰阅读 OpenAPI 3.0 / 3.1 文档。** 展示递归 DTO、嵌套对象与数组、`$ref`、`allOf` / `oneOf` / `anyOf` / `discriminator`、枚举、约束和示例；支持自定义 Markdown 文档、分组与排序、接口搜索和标签页。
- **在当前页面调试 API。** 默认发送真实请求，也可按接口切换模拟响应；支持 Path / Query / Header 参数、JSON 与文本请求体、multipart 文件上传、全局 Header / Query，以及 OpenAPI `servers` 或手动 Base URL。每个接口标签独立保留请求、响应与查看状态。
- **无损查看 JSON 响应。** 结构化树支持语法高亮、展开 / 折叠、Pretty / Raw 切换与完整原文复制；保留大整数、重复键、原始数字写法和字符串转义。展示与复制仅针对浏览器解码后的响应文本，不是网络原始字节。
- **从容阅读大响应。** 按行数与预览字符双预算动态分页，顶部和底部都有翻页入口；超长字段提供分段查看对话框，大体积 Raw 文本提供分段纯文本阅读，长页面还有返回顶部按钮。解析与渲染均有明确的保守上限。
- **用 JSON 编辑器编写请求体，并无损格式化。** Raw + JSON 模式提供语法高亮、行号、自动缩进、括号匹配、折叠、撤销 / 重做与语法提示，原始文本仍是唯一发送来源（换行按编辑器模型统一为 LF）；可展开当前接口声明的「字段说明 / Schema」参考面板，查看嵌套字段、类型、必填 / 可空、默认值、枚举、约束与组合类型。格式化只调整空白与缩进，不改变数字、字符串、重复键或成员顺序，并作为独立步骤支持撤销。
- **使用熟悉的语言与主题。** 界面与 Element Plus 文案支持简体中文和 English，内置默认蓝、翠绿、霞红、暗色四种主题；前端、语言资源与主题离线自包含。只翻译 YaoDoc 界面，不翻译业务 OpenAPI 内容。
- **导出与管理文档。** 支持 Markdown、HTML、Word 导出与打印为 PDF；支持自定义 Markdown、多服务 OpenAPI 聚合、HTTP Basic 文档鉴权，以及将界面挂载到合法自定义路径。安全边界与限制详见使用指南。

## 安装

运行环境要求 Python 3.9+；FastAPI 为默认依赖。Flask、Django 与 Word 导出按需安装 extras。

### 从 PyPI 安装

```bash
pip install yaodoc
pip install "yaodoc[flask,django,docx]"   # 可选：框架适配器与 Word 导出
```

```bash
uv add yaodoc
uv add "yaodoc[flask,django,docx]"
```

可选 extras：`yaodoc[flask]`、`yaodoc[django]`、`yaodoc[docx]`、`yaodoc[all]`。

### 从 GitHub 源码安装

```bash
git clone https://github.com/clxwind/yaodoc.git
cd yaodoc
pip install .
```

```bash
uv add "yaodoc @ git+https://github.com/clxwind/yaodoc.git"
```

安装 wheel 后，前端位于 `site-packages` 内的 `yaodoc/ui/dist`；源码仓库中的构建产物位于 `src/yaodoc/ui/dist`。普通使用无需 Node.js 或前端源码；自定义前端与打包细节见[开发指南](https://github.com/clxwind/yaodoc/blob/main/docs/development.md)。

## FastAPI 快速开始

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

# 或在 uv 项目中：
uv run uvicorn main:app --reload
```

访问 `http://localhost:8000/yaodoc/` 即可查看 `/hello`，并直接在页面中发送请求。默认挂载路径为 `/yaodoc`；传入 `mount_path="/api-reference"` 等合法路径即可自定义。

`YaoDoc` 只接受 FastAPI 及其子类；传入纯 Starlette 或其他 ASGI 应用会在注册路由前明确报错。Flask 与 Django 请使用下方对应适配器。

## JSON 请求体编辑器、Script 与暗色主题

![YaoDoc 中文在线调试：JSON 请求体编辑器与请求体 Schema 字段参考面板](https://raw.githubusercontent.com/clxwind/yaodoc/main/docs/images/debug-zh.png)

*编写 JSON 请求体：编辑器提供语法高亮、行号、折叠与撤销 / 重做，右侧可按需展开当前接口声明的字段类型、约束与枚举说明。*

![YaoDoc 中文暗色主题：Script 页签生成 cURL 代码](https://raw.githubusercontent.com/clxwind/yaodoc/main/docs/images/dark-zh.png)

*暗色主题与 Script 代码生成：为接口生成 cURL 示例，也可切换 Python / JavaScript。*

## 框架与命令行接入

### Flask

Flask 适配器用于展示现有的 OpenAPI spec，不会从 Flask 路由自动生成文档。可加载已导出的 OpenAPI JSON 文档，或设置可访问的 OpenAPI JSON 地址 `openapi_url`：

```python
import json
from pathlib import Path

from flask import Flask
from yaodoc import YaoFlask

app = Flask(__name__)
spec = json.loads(Path(__file__).with_name("openapi.json").read_text(encoding="utf-8"))

YaoFlask(app, spec=spec)
```

同时设置 `auth_username` 与 `doc_password` 可开启文档登录；未传 `frontend_dist` 时使用内置前端。

### Django

`YaoDjango` 同样接收项目自己的 `spec` 或 `openapi_url`。加载导出的 OpenAPI JSON 文档，并将它的 URL 规则加入项目：

```python
import json
from pathlib import Path

from django.urls import include, path
from yaodoc import YaoDjango

spec = json.loads(Path(__file__).with_name("openapi.json").read_text(encoding="utf-8"))
yao = YaoDjango(spec=spec)
urlpatterns = [path("", include(yao.urlpatterns))]
```

### 命令行

适用于尚未自行调用 `YaoDoc` 的普通 FastAPI 应用：

```bash
yaodoc myapp:app --port 8000
yaodoc myapp:app --mount-path /api-reference --doc-username admin --doc-password secret
```

CLI 仅支持 FastAPI 应用；不要对已初始化 `YaoDoc` 的应用重复运行。全部参数见 `yaodoc --help`。

## 体验演示应用

以下演示应用位于源码仓库中，不随 PyPI 包分发。请先克隆仓库，并在仓库根目录执行这些命令：

- **English — Store Management API：** `uv run uvicorn example.showcase:app --host 127.0.0.1 --port 8000`，访问 `http://127.0.0.1:8000/yaodoc/`。无需登录，包含 Users、Products、Orders、Files、System 五个分组与内存数据；重启后数据复位。
- **中文 — 企业管理系统 API：** `uv run python run_example.py`，访问 `http://localhost:8000/yaodoc/`。本地演示账号为 `admin / yao123`，仅供本地验收。
- **Compose 多服务聚合演示：** `docker compose up --build`，访问 `http://localhost:8000/yaodoc/`。被聚合的第二个服务仅在 Compose 内网可达。

## 文档

- **完整使用指南：** [简体中文](https://github.com/clxwind/yaodoc/blob/main/docs/guide.zh-CN.md) · [English](https://github.com/clxwind/yaodoc/blob/main/docs/guide.md) — 框架接入与配置参数、CLI、路径与访问边界、鉴权、国际化、调试、CSP、Base URL、聚合、部署、安全、迁移与已知限制。
- **开发与打包：** [development.md](https://github.com/clxwind/yaodoc/blob/main/docs/development.md) — 本地开发、联调、测试、构建、CI、版本维护、发布检查与仓库结构。
- **技术专题：** [Schema 特性矩阵](https://github.com/clxwind/yaodoc/blob/main/docs/schema-feature-matrix.md) · [JSON 响应查看器](https://github.com/clxwind/yaodoc/blob/main/docs/json-response-viewer.md) · [国际化设计](https://github.com/clxwind/yaodoc/blob/main/docs/i18n-design.md) · [挂载路径调研](https://github.com/clxwind/yaodoc/blob/main/docs/mount-path-research.md) · [更新日志](https://github.com/clxwind/yaodoc/blob/main/CHANGELOG.md)

## 项目来源、参与贡献与许可证

YaoDoc 是 yao-api-plus 的后续项目名称，基于原版 yao-api 0.1.2（MIT，Copyright (c) 2026 yao-api authors）持续开发。原项目的版权声明与 MIT 许可完整保留，历史贡献归属于原作者；YaoDoc 的后续增强由 [@clxwind](https://github.com/clxwind) 与贡献者维护。

欢迎通过 [GitHub Issues](https://github.com/clxwind/yaodoc/issues) 反馈问题或提交 Pull Request。参与前请阅读 [AGENTS.md](https://github.com/clxwind/yaodoc/blob/main/AGENTS.md)，并按开发指南运行与改动相关的检查。

YaoDoc 以 [MIT 许可证](https://github.com/clxwind/yaodoc/blob/main/LICENSE)发布；第三方组件声明见 [THIRD_PARTY_LICENSES.md](https://github.com/clxwind/yaodoc/blob/main/THIRD_PARTY_LICENSES.md)。
