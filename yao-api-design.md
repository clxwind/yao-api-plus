# yao-api 技术方案（Python 版 Knife4j · 前端自研）

> **历史文档说明**：本文为原 yao-api 项目（Copyright (c) 2026 yao-api authors）的技术方案，原样保留以记录设计动机；
> 其中提到的 `yao_api` 包与 `yao-api-serve` 命令在 yao-api-plus 中已分别更名为 `yao_api_plus` 与 `yao-api-plus-serve`；yao-api-plus 后续更名为 YaoDoc，当前包名为 `yaodoc`，FastAPI 入口为 `YaoDoc`。

> 版本：v0.2（前端决策更新为「完全从零自研」，去掉 3.1→3.0 桥接层）
> 状态：历史技术方案，原项目后续已进入实现；本文不作为当前 YaoDoc 实现说明。

---

## 1. 项目定位

把 Knife4j 那套"本土化、开箱即用"的 API 文档体验，搬到 Python 生态（FastAPI 优先）。**UI 完全自研**，不依赖 Knife4j 前端 artifact。

为什么有空间：FastAPI 自带 Swagger UI 停在"能用"层，缺分组树、离线导出、接口排序、全局参数、文档密码等增强；Python 这边尚无人封装成开箱即用的包。

---

## 2. 核心决策（v0.2 变更）

| 项 | v0.1（原） | v0.2（现） |
|---|---|---|
| 前端来源 | 复用 Knife4j 开源静态前端（Apache 2.0） | **完全从零自研**（Vue3） |
| 协议处理 | Spec Bridge 做 OpenAPI 3.1→3.0 转换 | 前端直读 3.1，最多轻量归一化 |
| Python 包角色 | 桥接 + 增强 | 变薄：挂载产物 + 鉴权 + 可选聚合/导出 |
| 主要风险 | 外部 artifact 契约 | 前端研发投入与维护 |

**结论**：路线成立，且自研带来完全自主（UI/功能/品牌可控），代价是前端工程量。

---

## 3. 总体架构

```
FastAPI App ──OpenAPI 3.1──▶ yao-api 服务层(Python)
 (/openapi.json)              (挂载产物 + 文档密码 + 可选聚合)
                                  │  spec / 挂载
                                  ▼
                            自研前端 SPA (Vue3)
                          (分组树/调试/搜索/导出)
                                  │  渲染
                                  ▼
                               Browser
```

四个角色：
1. **FastAPI App**：自动产出 OpenAPI 3.1（`/openapi.json`），零改造。
2. **yao-api 服务层（Python）**：挂载前端构建产物、文档密码鉴权、可选多服务聚合、可选服务端导出。
3. **自研前端 SPA（Vue3）**：读取 spec，渲染分组树/接口详情/调试区，支持全局参数、搜索、离线导出、自定义文档。
4. **Browser**：文档页。

---

## 4. 技术选型

**后端（yao-api 服务层）**
| 项 | 选择 |
|---|---|
| 语言 | Python ≥ 3.9 |
| Web | Starlette/FastAPI Mount（ASGI），不绑定业务框架 |
| 配置 | pydantic v2 |
| 文档密码 | Basic / Token 中间件 |
| 可选服务端导出 | `python-docx`（Word） |

**前端（自研）**
| 项 | 选择 | 理由 |
|---|---|---|
| 框架 | Vue 3 + Vite + TypeScript | 与 Knife4j 同源思路，国内生态成熟 |
| 状态 | Pinia | |
| UI 组件库 | **Element Plus** | 最贴合"国人开发习惯"的企业级组件，天然贴近 Knife4j 观感 |
| 调试请求 | axios | try-it-out 发送 |
| Markdown | markdown-it | 描述/自定义文档渲染 |
| 离线导出 | 前端生成 Markdown/HTML（js）；Word 用 `docx` | 纯前端，零后端依赖 |

---

## 5. 功能清单

### 前端（自研）MVP
- [ ] 左侧分组树（按 tags，支持排序、折叠）
- [ ] 接口详情：方法标签、参数表、请求体表单、响应示例
- [ ] 调试区（try-it-out）：axios 发送、响应展示
- [ ] 全局参数注入（如 `Authorization`）
- [x] 接口搜索
- [x] 离线导出 Markdown（前端生成）

### 前端 增强
- [x] 导出 HTML（前端生成）
- [x] 导出 Word（docx 库，前端生成 .docx）
- [x] 导出 PDF（打印式：新窗口渲染自带样式 HTML + window.print，浏览器另存为 PDF，零额外依赖）
- [x] 自定义文档页（Markdown，config.custom_docs → 特殊标签渲染）
- [x] 文档密码前端登录闸（config.doc_password → 解锁前遮挡文档；服务端 401/Token 鉴权见 M3 服务层）
- [ ] 响应 Mock
- [x] 接口排序注解（`@yao.order`）

### yao-api 服务层
- [x] 挂载前端构建产物（`/docs/yao-api`，base 设为子路径）
- [x] 文档密码鉴权（Basic，保护 `/yao-api/openapi.json` 与 `/yao-api/config.json`，SPA 壳公开）
- [x] 可选：多服务聚合（统一入口，初始化时合并）
- [x] 可选：自定义文档托管（服务端读取 Markdown 随 config 下发）

---

## 6. 设计要点

### 6.1 Spec Provider（轻量）
前端直读 OpenAPI 3.1。yao-api 在 `/yao-api/openapi.json` 提供（透传 FastAPI 原生 spec，或做轻量归一化，如把 `type:["string","null"]` 视情况归一）。**不再做整段 3.1→3.0 降级**。

### 6.2 分组与排序
前端按 `tags` 构建树；分组顺序优先取 `group_order` 配置，其次取 tag 元信息的 `x-yao-api-order`（兼容标准 `x-order`）。
接口（operation）排序优先读 `x-yao-api-order`（yao 品牌键），兼容标准 `x-order`；Python 侧用 `from yao_api import order` 后 `@app.get(..., **order(1))` 注入。
yao-api 在归一化时会剔除自身内部路由（`/yao-api/*`），避免其出现在文档里。

### 6.3 全局参数 / 调试
前端调试区读取 `global_headers` 配置自动带参；axios 直接请求接口（同源部署，或经 yao-api 代理以避免跨域）。

### 6.4 离线导出
前端用已加载的 spec 生成 Markdown/HTML（纯前端，零后端依赖）；Word 由 `docx` 生成。文档密码场景下导出同样受鉴权保护。

### 6.5 文档密码
yao-api 中间件：未携带凭证访问 `/docs/yao-api` 或 `/yao-api/openapi.json` 时返回 401 / 登录页；前端做简单登录表单提交凭证。

### 6.6 自定义文档 / 聚合（可选）
- 自定义文档：yao-api 托管 Markdown 文件，前端渲染。
- 聚合：yao-api 拉取多个服务的 `/openapi.json` 合并后给前端。

---

## 7. 集成 API 设计（目标形态）

```python
from fastapi import FastAPI
from yao_api import YaoAPI

app = FastAPI(title="订单服务")

YaoAPI(
    app,
    mount_path="/docs/yao-api",
    frontend_dist="frontend/dist",     # 自研前端构建产物
    title="订单服务 API",
    openapi_url="/openapi.json",
    global_headers=[{"name": "Authorization", "required": False}],
    group_order=["订单", "支付", "用户"],
    doc_password=None,                  # 设为字符串即开启文档密码
    custom_docs=[{"name": "说明", "file": "docs/intro.md"}],
    aggregation=[{"name": "用户服务", "url": "http://user-svc/openapi.json"}],
)
```

前端（Vue）读取 `/yao-api/openapi.json` 与 `/yao-api/config`（global_headers / group_order 等），渲染文档页。

---

## 8. 文件结构（规划）

```
yao-api/
├── pyproject.toml
├── yao_api/                 # Python 服务层
│   ├── __init__.py
│   ├── core.py              # YaoAPI 挂载 + 中间件
│   ├── spec.py              # Spec Provider（轻量归一化）
│   ├── auth.py              # 文档密码
│   ├── aggregate.py         # 多服务聚合（可选）
│   └── ui/                  # 放置前端构建产物（构建后拷贝）
├── frontend/                # 自研前端源码（Vue3）
│   ├── src/
│   │   ├── api/openapi.ts   # 加载/解析 spec
│   │   ├── components/      # GroupTree / EndpointDetail / TryItOut / Export / Search
│   │   ├── store/           # Pinia
│   │   └── views/Doc.vue
│   └── vite.config.ts
├── example/
│   └── main.py              # 演示 FastAPI 应用
└── tests/
```

---

## 9. 风险（v0.2 更新）

1. **前端工程投入**：从零自研工作量显著（MVP 前端估 2–4 周）；需把控范围，先出可用骨架。
2. **OpenAPI 3.1 解析边界**：部分 3.1 语义（复杂 `oneOf`、webhooks）前端需逐步支持；MVP 覆盖常见 REST。
3. **跨域/代理**：调试请求需同源或由 yao-api 代理，设计期即定下。
4. **维护成本**：自研 UI 需随 OpenAPI 规范演进维护（复用 Knife4j 则由其承担）。

---

## 10. 里程碑（v0.2）

- **M0 脚手架**：初始化 Vue3 工程，加载 `/yao-api/openapi.json`，渲染分组树 + 接口列表（无调试）。验证观感。
- **M1 调试**：try-it-out + 全局参数 + 搜索。
- **M2 导出/安全（已完成 ✅）**：Markdown/HTML/Word 离线导出（纯前端）、文档密码前端登录闸、自定义 Markdown 文档页。服务端 401/Token 鉴权与聚合归入 M3 服务层。
- **M3 封装（已完成 ✅）**：`yao_api` 包挂载前端产物（base=/docs/yao-api/）、文档密码服务端 Basic 鉴权（401+WWW-Authenticate）、多服务聚合、自定义文档托管；前端改为先 `/yao-api/auth.json` 探活、Basic 凭证拉取 spec 的真实鉴权；提供 FastAPI/Flask/Django 三套适配器。

- **M4 打包与 CLI（已完成 ✅）**：`pyproject.toml` 修正 `[project.scripts]` 为 `yao-api-serve = "yao_api.cli:main"`；新增 `yao_api/cli.py` 一行命令为任意 ASGI 应用挂载文档（`--app/--port/--mount-path/--doc-password/--group-order/--dist` 等）；前端产物随 wheel 打包（新增 `yao_api/ui/__init__.py` + `[tool.setuptools.package-data]`），`pip install yao-api` 后默认即挂载内置 SPA，无需单独构建前端；README 补「命令行一键起服务」章节。

---

## 11. 差异化卖点

- **完全自主**：UI / 功能 / 品牌全可控，不受外部 artifact 约束。
- **一行接入**：FastAPI 用户零改造业务代码即获本土化文档体验。
- **对味**：用 Element Plus 等国产组件库，天然贴近国人开发习惯。
