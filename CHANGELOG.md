# 更新日志

本文件记录 yao-api-plus 各版本的功能新增、体验优化与问题修复，遵循[语义化版本](https://semver.org/lang/zh-CN/)。

yao-api-plus 基于 MIT 协议开源项目 **yao-api 0.1.2** 二次开发，独立版本从 0.2.0 开始。保留原项目版权声明及历史更新记录。

## [0.2.1] - 2026-12-16

### 新增

- **品牌图标**：新增蓝白配色的 yAo 站点图标，不影响业务系统自身的图标。
- **浏览器标签页标题**：跟随当前业务系统的文档标题，便于区分多个项目。

### 优化

- 左侧接口分组与文档管理默认折叠，切换接口时保留展开状态，搜索时自动展开匹配分组。
- 接口调试默认发送真实请求，保留模拟模式及各接口独立的调试状态。
- 请求体编辑器默认高度由 205px 增至 305px，支持拖拽调整。
- 精简演示应用文档，统一展示项目更新日志。

## [0.2.0] - 2026-12-15

yao-api-plus 首个独立版本，在原 yao-api 基础上全面增强文档展示、接口调试及交互体验。

### 文档展示

- **参数展示**：按 Path、Query、Header、Cookie 及请求体分组，统一字段表格样式。
- **DTO 字段树**：支持多层嵌套、对象数组、多维数组、字典、递归引用及多层 `$ref` 解析。
- **组合 Schema**：支持可空联合类型、`anyOf`、`oneOf`、`allOf` 及判别字段展示。
- **字段约束**：以易读形式展示长度、范围、数量等限制。
- **请求与响应**：支持多 Content-Type、响应状态码切换及响应 Header 展示。
- **数据示例**：支持声明示例、自动生成示例、JSON 语法高亮及一键复制。
- **OpenAPI 保真**：保留 OpenAPI 3.0 / 3.1 原始 Schema 语义，不再改写字段类型。

### 接口调试

- 非 JSON 参数默认留空，默认值与示例仅作为输入提示。
- 支持全局 Header / Query 参数与接口局部参数合并及覆盖，其中 Header 名称不区分大小写。
- 完善必填路径参数校验及空值处理，正确发送 `0`、`false` 等有效值。
- 各接口独立保留调试状态，支持请求取消，避免异步响应串扰。
- 新增 Cookie 参数展示、浏览器限制说明及跨域凭证风险提示。

### 交互体验

- 支持多标签页独立状态与滚动位置记忆。
- 顶部标签栏支持自动定位及鼠标滚轮横向滚动。
- 左侧接口树与右侧内容区域独立滚动。
- 优化接口分组展开、折叠及导航交互。
- 扩充演示应用及 OpenAPI Schema 特性示例。

### 安全与修复

- 优化登录失败限速及异常提示。
- 修复 Django 静态资源目录穿越问题。
- 禁止缓存受保护的数据接口。
- 加强外部链接、HTML 渲染及文档导出的安全处理。
- 修复已检测到的前端生产依赖安全问题。

### 工程与兼容性

- 独立发行包 `yao-api-plus`、Python 模块 `yao_api_plus` 及命令行 `yao-api-plus-serve`。
- 使用 uv 管理 Python 依赖，CI 覆盖 Python 3.9–3.13。
- 完善自动化测试、前端构建及软件包发布流程。
- 保持原有默认文档路径、数据接口路径及排序扩展字段。
- 不再提供旧包名及命令行兼容别名，迁移方式见 README。

### 已知限制

参见 README 中的已知功能限制及 `docs/schema-feature-matrix.md`。

---

## 原项目 yao-api 历史记录（保留归属，版权归 yao-api authors）

以下为原 yao-api 项目在其仓库中记录的变更，原样保留，供了解 yao-api-plus 的演进基础。

### [0.1.0] - 2026-08-10（yao-api）

首个公开发布版本。

#### 特性

- **一行接入**：FastAPI / Flask / Django 应用零改造业务代码即获本土化 API 文档（对标 Knife4j 体验）。
- **自研前端**：Vue 3 + Element Plus 构建的 SPA，随 wheel 打包进 `yao_api/ui/dist`，`pip install yao-api` 后**无需单独构建前端**即可使用。
- **文档密码鉴权**：`doc_username` 与 `doc_password` **成对设置**才开启登录；任一为空则文档公开，且无默认用户名。401 不带 `WWW-Authenticate`，由前端渲染登录页。
- **多服务聚合**：合并多个 OpenAPI 到统一入口（`aggregation`），CLI 通过 `--aggregation NAME=URL` 配置。
- **自定义文档 / 全局参数 / 离线导出**：支持 Markdown 文档页、全局请求头、接口搜索、Markdown/HTML/Word 导出。
- **CLI 一键起服务**：`yao-api-serve --app myapp:app` 给任意 ASGI 应用挂文档。

#### 安全

- 成对鉴权，无默认弱凭据；校验用恒定时间比较，防时序侧信道。
- 失败登录尝试滑动窗口限速（默认 50/60s，单实例 in-memory，可关），超限返回 `429`。
- 统一安全响应头：`Content-Security-Policy` / `X-Content-Type-Options` / `Referrer-Policy` / `Permissions-Policy`。
- 密码绝不出现在下发的 `config.json`，前端仅拿到 `auth_enabled` 布尔。

#### 质量

- 测试：冒烟（挂载/SPA/鉴权/聚合）+ Flask/Django 适配器 + 核心模块单测（auth/spec/aggregate/config/安全），共 30+ 用例。
- CI：GitHub Actions 串联 `ruff` → 多 Python 版本（3.9~3.13）`pytest` → `build` + `twine check`。
- 部署：提供 `Dockerfile`（多阶段构建）、`docker-compose.yml`（聚合演示）、nginx 反向代理片段。
- 已通过 `MIT` 协议开源。

#### 已知限制

- 失败尝试限速为单实例；多副本水平扩展时需改为 Redis 等共享存储，否则限速效果被稀释。
- 文档密码为 HTTP Basic，生产必须前置 HTTPS。
