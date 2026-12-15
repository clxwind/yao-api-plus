# Changelog — yao-api-plus

本项目遵循 [语义化版本](https://semver.org/lang/zh-CN/)。yao-api-plus 建立独立的版本体系，首个版本为 **0.2.0**。原 yao-api 的历史版本与 `v0.1.0` Tag 保留不变，以避免版本混淆。

> **项目来源与归属**：yao-api-plus 基于开源项目 **yao-api**（MIT，Copyright (c) 2026 yao-api authors）的 `0.1.2` 版本演进而来。
> 本文件上方各节记录 yao-api-plus 的变更（由 yao-api-plus 维护者完成）；文末「原项目 yao-api 历史记录」保留原项目的变更记录，其贡献归属于原作者，不作为 yao-api-plus 的原创内容。
> 原 yao-api `0.1.1` 的变更未在本仓库记录。

## [0.2.0] - 2026-12-15 首个独立版本（内部使用，未发布到 PyPI）

yao-api-plus 的首个独立版本：完成项目独立化（Python 包 `yao_api_plus`、CLI `yao-api-plus-serve`、发行名 `yao-api-plus`），
并在原 yao-api 0.1.2 基础上完成以下增强与修复。前后端契约路径（`/docs/yao-api/`、`/yao-api/*.json`、`x-yao-api-order`）保持不变。

### 项目独立化

- Python 包目录 `yao_api` → `yao_api_plus`，CLI `yao-api-serve` → `yao-api-plus-serve`；不保留旧导入路径与旧命令的兼容别名。
- 发行包名 `yao-api-plus`，首个独立版本为 `0.2.0`；内置前端随包打入 `yao_api_plus/ui/dist`。
- 保留 MIT 协议与原项目完整版权声明；README 说明项目来源与迁移方式；PyPI 自动发布保持禁用，本地发布脚本默认仅预演（上传需显式 `--yes`）。

### 文档展示

- **请求参数按来源分组**：Path / Query / Header / Cookie / 请求体分表展示，统一六列（参数名称 · 数据类型 · 必填 · 可空 · 默认值 · 参数说明），PathItem 与 Operation 两级参数按 `name + in` 合并并标记覆盖。
- **DTO 字段树**（`SchemaFieldTable`）：多层嵌套、对象数组（省略 `[item]` 中间层）、多维 DTO 数组、字典、递归 / 相互引用（成环处标记并截断）、`$ref` 多层解析、无法解析引用明确标记；`readOnly` / `writeOnly` 按请求 / 响应上下文提示。
- **组合 Schema**：简单可空联合显示为 `string | null`；`anyOf` / `oneOf` / `allOf` 保留分支并以完整行展示分支自身的描述 / 默认值 / 枚举 / 约束；`oneOf + discriminator` 显示判别字段与 mapping。
- **约束可读化**：`minItems: 1` → `至少 1 项`、`minimum/maximum` → `≥ / ≤`（合并为范围）、3.0 布尔与 3.1 数值排他边界 → `> / <`、`uniqueItems` → `元素不可重复`、`additionalProperties: false` → `不允许额外属性`；原始关键字悬停可查。
- **请求体 / 响应体**：区分 RequestBody 对象引用与 content Schema 引用，多 Content-Type 切换，响应状态码表可切换且各状态码独立 Schema，响应 Header 展示，204 / 无 Schema 明确提示。
- **示例展示**：OpenAPI 显式 `example(s)` 优先并标「OpenAPI 声明」，否则自动生成并标「自动生成 · 未校验」，无法生成时提示原因；`null` / `false` / `0` / `""` / `[]` / `{}` 示例不被误判；零依赖 JSON 语法高亮（文本节点渲染，无 `innerHTML`），复制原始文本。
- **OpenAPI 保真**：后端 `normalize_openapi` 不再折叠 3.1 `type` 数组或删除 3.0 `nullable`，仅剔除内部路由；前端解析层按 3.0 / 3.1 版本语义处理可空性与 `$ref` 同级字段。

### 调试（TryItOut）

- 非 JSON 请求体参数（Path / Query / Header / Cookie / 表单字段 / 文件）**默认留空**；OpenAPI `default` / `example` / 枚举 / 约束仅作为 placeholder 与辅助说明。
- 布尔 / 枚举参数使用可清空下拉，具备真正的「未填写」状态；JSON 请求体保留自动生成示例，text / xml 等文本请求体留空。
- 全局 Header / Query 独立存储、发送时动态合并（大小写不敏感）：局部留空继承、局部非空覆盖、清空恢复继承、全局变更即时生效、无重复认证头；敏感全局 Header 不回显凭证值。
- 必填 Path 参数未填写时阻止发送并提示；其他必填参数仅提示不阻止；`0` / `false` 等有效值正常发送；未填写项不发送；URL 预览与实际发送一致。
- 请求序列号 + `AbortController`：切换接口不串扰响应，慢请求可取消，各接口标签页独立保留调试状态。
- 新增 Cookie 标签页并明确提示浏览器限制（脚本无法设置 `Cookie` 请求头）；Base URL 指向其他域时显示跨域凭证提示。

### 交互与布局

- 顶部接口标签栏自动滚动到当前标签、滚轮横向滚动、手动滚动不被拉回。
- 左侧接口树与右侧内容区独立滚动，切换标签页记忆滚动位置；点击分组标题或箭头均可展开 / 收起。
- 演示应用：企业管理系统业务分组（含 `PageData` 分页、`DepartmentNode` 递归树、204、显式示例）+ 12 个「测试 · xxx」Schema 特性分组（约 100 个接口）+ 受控请求回显接口（敏感 Header 掩码）+「Schema 功能验收指南」。

### 工程与质量

- Python 侧迁移至 **uv**：`.python-version`（3.12）、`uv.lock`、`[dependency-groups]`（test / lint / build / demo）；保留 `requires-python >= 3.9`；CI 使用 `--frozen` + `uv lock --check`。
- Ruff 全仓库通过（移除遗留的 `.deps` 注入与未定义名称，未添加忽略规则）；CI 纳入前端 `typecheck` + `vitest`。
- 前端测试体系：vitest + @vue/test-utils + happy-dom，**164 用例**（解析层 110 / 字段树 19 / 调试 13 / 示例 10 / 请求合并 9 / 元数据安全 3）；Python 测试 25 + 冒烟 11。
- 构建产物治理：生产构建不复制开发 Mock（`publicDir: false`），`emptyOutDir` 自动清理历史 hash 文件，`sync_ui_dist.py` 增加 `index.html` 与资源引用完整性校验。
- 安全修复：限速改为先判封禁再校验（三端一致）；Django 静态视图目录穿越校验；数据接口 `Cache-Control: no-store`（Flask / Django 补齐）；`HomeView` 元数据链接仅放行 http(s)/mailto；导出 HTML / 打印 PDF 禁用原始 HTML 并转义标题；登录 429 友好提示；npm 生产依赖安全公告清零（axios / follow-redirects / markdown-it / nanoid / source-map-js / vue 补丁版本）。
- Docker 镜像改用 uv 多阶段构建，不含开发依赖；PyPI 自动发布保持禁用（手动确认）。

### 已知限制

见 README「已知功能限制」与 `docs/schema-feature-matrix.md`。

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
