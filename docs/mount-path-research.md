# 访问路径调研：mount_path 支持程度与可配置化方案

> 状态：**Path-01 已实施统一挂载路径体系**（默认 `/docs/yao-api-plus/`，页面、静态资源与数据接口同路径，内置前端采用相对 base）。本文保留 Path-01 之前的调研结论作为背景记录；第 5 节中「阶段 A/B」的挂载路径解耦与数据前缀可配置目标已由统一挂载路径方案取代，「阶段 C」的 Path-02 事项（反代前缀、多实例隔离、与原版共存验证）已由后续 Path-02B / 02C 完成。当前契约以 README「路径契约」与 `tests/test_paths.py` 为准。
>
> Path-02A 补充：多实例的浏览器存储隔离已实现（`frontend/src/store/instanceStorage.ts`，键前缀 `yao-api-plus:{实例标识}:`），文档登录凭证不再跨实例串用；反向代理前缀下的 Base URL / `root_path` / `SCRIPT_NAME` 验证与原版共存综合验证仍属 Path-02B / 02C 范围。
>
> Path-02B 补充：反向代理部署前缀与业务 Base URL 解析已实现并经真实代理验证（`config.json` 下发 `root_path` / `openapi_url`，相对地址重定向，`frontend/src/utils/baseUrl.ts` 解析优先级与来源语义，聚合来源标记 `x-yao-api-source`），推荐配置与限制见 README「反向代理带部署前缀」「调试业务请求地址解析」。
>
> Path-02C 补充：Flask Blueprint 使用按规范化挂载路径生成的独立命名空间，同一应用可挂载多个相互隔离的文档实例，并已与原版 yao-api 的固定 `yao_docs` Blueprint 在两种注册顺序下验证共存；认证配置改为成对校验，CLI 移除 `--reload` 并明确仅支持 FastAPI。
> 实验环境：FastAPI + Starlette 1.10 + 内置前端产物（vite 5.4.21 构建），Chrome 158 无头验证。

## 1. 结论速览

| 关注点 | 现状 | 结论 |
| --- | --- | --- |
| `mount_path` 参数 | 三端适配器与 CLI 均支持，决定**文档页（index.html + 静态资源）挂载位置** | 只对页面本身生效 |
| 自定义 `mount_path` + 内置前端 | 页面可打开（200），但 JS/CSS/favicon 全部 404（白屏） | **内置前端以 `base=/docs/yao-api/` 绝对路径构建，与 mount_path 强耦合** |
| 自定义 `mount_path` 的官方做法 | 自行 `vite build --base=<mount>/` 并传 `frontend_dist` | 可用，已实验验证（含 favicon） |
| 数据接口前缀 `/yao-api/*` | 后端三端 + CLI + 前端全部**硬编码**，无参数可改 | 与 `mount_path` 无关，完全不可配置 |
| 相对 base（`./`）构建 | 一份产物可挂任意路径，favicon 一并生效，无斜杠访问由服务端 307 补斜杠 | **推荐的解耦方向**（需同步调整契约测试） |
| 与原版 yao-api 共存 | 两者都注册 `/yao-api/*`，同进程同域会路由冲突 | 需先把数据前缀做成可配置 |

## 2. 硬编码路径清单

### 2.1 后端（Python）

| 位置 | 内容 | 性质 |
| --- | --- | --- |
| `src/yao_api_plus/core.py` | `mount_path="/docs/yao-api"` 默认值；`add_api_route("/yao-api/{auth,openapi,config}.json")`；`_mount_ui` 用 `StaticFiles(html=True)` 挂载 SPA；报错提示 `base={mount_path}/` | 数据前缀硬编码 |
| `src/yao_api_plus/flask_adapter.py` | `@bp.route("/yao-api/*.json")` 三条；UI 路由 `f"{mount_path}/"` + `/<path:filename>` | 同上 |
| `src/yao_api_plus/django_adapter.py` | `path("yao-api/*.json")` 三条；UI 路由取自 `mount_path` | 同上 |
| `src/yao_api_plus/cli.py` | `--mount-path` 默认 `/docs/yao-api`；无数据前缀参数 | 同上 |
| `src/yao_api_plus/spec.py` | `INTERNAL_PATH_PREFIX = "/yao-api/"`，从 spec 中剔除内部路由 | 与数据前缀耦合 |
| `src/yao_api_plus/config.py` | 文档字符串提及 `/yao-api/config.json` | 注释 |

### 2.2 前端

| 位置 | 内容 | 性质 |
| --- | --- | --- |
| `frontend/src/api/openapi.ts` | `OPENAPI_URL / CONFIG_URL / AUTH_URL = '/yao-api/…'`（绝对路径） | 数据前缀硬编码；不感知 `root_path` / 反代前缀 |
| `frontend/vite.build.config.mts` | `base: '/docs/yao-api/'`；`publicDir: false` | **挂载路径硬编码在产物里** |
| `frontend/vite.config.ts` | dev 代理 `'/yao-api'` → `localhost:8000`；未开 `VITE_USE_BACKEND` 时回退 `public/yao-api/*` Mock | 开发代理前缀硬编码 |
| `frontend/public/yao-api/*.json` | 开发期 Mock | 目录名与前缀耦合 |
| `frontend/src/utils/__export_smoke.ts` | 引用 `../../public/yao-api/openapi.json` | 同上 |
| 浏览器存储键 | `sessionStorage: yao-api-auth`、`localStorage: yao-api-ui-theme / yao-api-ui-sidebar-collapsed`（全局参数同前缀） | 品牌键，与路径无关但跨实例共享 |

### 2.3 契约锁定（测试 / 脚本 / 文档）

- `frontend/src/utils/__fixtures__/dist-contract.spec.ts`：锁定 Vite base、dev 代理前缀、内置 index.html 资源前缀、前端请求地址、后端默认挂载路径。
- `tests/test_example_app.py`（挂载路径回归 + 资源引用）、`tests/test_units.py`（`INTERNAL_PATH_PREFIX`）、`tests/smoke.py`、`tests/test_adapters.py`。
- `scripts/sync_ui_dist.py`：以 `/docs/yao-api/` 正则校验产物完整性。
- 文档：`README.md`（安装 / 用法 / 迁移 / 已知限制多处）、`CHANGELOG.md`、`frontend/README.md`、`Dockerfile` 与 `docker-compose.yml` 注释、`run_example.py`、`example/main.py`、`example/cli_demo.py`。

## 3. 耦合关系

1. **mount_path ↔ Vite base**：内置产物中所有资源 URL 均为绝对路径 `/docs/yao-api/assets/...`（含本轮新增的 favicon）。`mount_path` 只改变页面挂载点，产物不会随之变化，因此自定义挂载必须重新构建前端。
2. **mount_path ↔ 数据接口前缀**：**无耦合**。数据接口始终注册在应用根路径 `/yao-api/*`，与挂载路径无关；反过来说明数据前缀完全不可配置。
3. **数据前缀 ↔ spec 过滤**：`normalize_openapi` 以 `/yao-api/` 前缀剔除"内部路由"。若业务应用自身存在 `/yao-api/...` 路由，会被静默从文档中隐藏；同时 `add_api_route` 会与之产生重复路由（FastAPI 先注册者优先，Flask/Django 同理）。
4. **前端绝对路径 ↔ 反向代理前缀**：前端以绝对 `/yao-api/...` 请求数据，若通过带前缀的反代（如 `/svc/` 转发到应用）访问文档页，页面能打开但数据请求会打到反代根路径而 404；Starlette `root_path` 对路由匹配有效，但前端不感知。
5. **开发代理 ↔ Mock 目录**：`/yao-api` 同时是代理键与 `public/yao-api/` 目录名，改前缀需两处联动。

## 4. 实验验证

| 场景 | 页面 | JS/CSS/favicon | 数据接口 |
| --- | --- | --- | --- |
| 默认挂载 `/docs/yao-api` + 内置产物 | 200；`/docs/yao-api` → 307 `/docs/yao-api/` | 全部 200 | `/yao-api/*.json` 200；`/favicon.ico` 404（不劫持业务图标） |
| 自定义挂载 `/my-docs` + 内置产物 | 200 | **全部 404 → 白屏** | `/yao-api/*.json` 200 |
| 自定义挂载 `/my-docs` + `vite build --base=/my-docs/` + `frontend_dist` | 200 | 全部 200 | 同上 |
| 嵌套挂载 `/internal/api-docs` + **相对 base（`--base=./`）** 产物 | 200；浏览器实测 SPA 正常加载、菜单默认折叠、favicon 200 `image/svg+xml` | `./assets/...` 相对解析正确 | 仍为 `/yao-api/*.json` |

## 5. 推荐方案（分阶段，均不改变现有默认值）

### 阶段 A：挂载路径解耦（低风险，可随 0.2.x 交付）

- 内置前端改为**相对 base 构建**（`base: './'`），一份产物适配任意 `mount_path`，favicon 同步生效；保留 `emptyOutDir` / `publicDir: false`。
- 同步更新契约：`dist-contract.spec.ts`、`test_example_app.py`、`sync_ui_dist.py` 由"必须以 `/docs/yao-api/` 开头"改为"引用必须能在挂载路径下解析（相对或绝对 base 均可）"。
- 约束：SPA 必须以带斜杠的目录 URL 访问。FastAPI（StaticFiles）与 Flask（Werkzeug `strict_slashes`）已自动 307/308 补斜杠；Django 依赖 `APPEND_SLASH`（CommonMiddleware），需在文档中注明。
- 自行构建前端的用户仍可传 `frontend_dist`（任意 base）。

### 阶段 B：数据接口前缀可配置（中等风险，建议 0.3.0）

- 三端适配器与 CLI 新增 `data_path`（默认 `/yao-api`），数据路由与 `INTERNAL_PATH_PREFIX` 随之变化。
- 前端不再写死前缀：由后端在返回 `index.html` 时注入运行时配置（如 `<script>window.__YAO_API_BASE__="/yao-api"</script>`，FastAPI/Flask/Django 各一个轻量 transform），`openapi.ts` 读取 `window.__YAO_API_BASE__ ?? '/yao-api'`。这样一份前端产物无需重建即可适配任意前缀，并可为后续感知 `root_path` 留出扩展点。
- 开发代理：`vite.config.ts` 代理键与 Mock 目录改为由环境变量（如 `VITE_API_BASE`）驱动，默认仍为 `/yao-api`。
- 浏览器存储键按前缀或品牌命名空间化（`yao-api-plus-*`），避免同域多实例互相覆盖主题 / 全局参数 / 凭证。

### 阶段 C：品牌路径 `/docs/yao-api-plus/` + `/yao-api-plus/`（按需）

- **不建议直接更改默认值**：已接入的业务项目、反代白名单、书签与自动化脚本都指向 `/docs/yao-api/`；README 的"前后端契约路径未变"承诺会被打破。
- 推荐作为**显式可选值**提供（`YaoAPI(app, mount_path="/docs/yao-api-plus", data_path="/yao-api-plus")`），并在 README 增加"品牌路径"示例；若未来要改默认值，放到 minor 版本并在 CHANGELOG 明确迁移步骤。

## 6. 兼容性与冲突规避

- **现有项目**：阶段 A/B 均不改变默认行为（默认仍为 `/docs/yao-api/` + `/yao-api/*`），已接入项目零改动；新增参数全部可选。
- **与原版 yao-api 共存**：当前两者都占用 `/yao-api/*`，同进程必然冲突（README 已建议卸载原包）。阶段 B 落地后，可用 `data_path="/yao-api-plus"` 与原版并存于同一应用 / 同一域名；`x-yao-api-order` 扩展键保持兼容不改。
- **变更风险控制**：仓库已有契约测试（曾因更名期间路径不一致导致白屏/404 而加入），任何路径调整都应先改契约测试再改实现，保持 CI 为准。
