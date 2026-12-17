# AGENTS.md — YaoDoc 开发协作规范

本文件写给在仓库中工作的开发者与 Coding AI：说明各文档的职责划分、更新日志的写法，以及常用的开发约定。

## 文档职责

| 文件 | 主要职责 |
| --- | --- |
| `README.md` | 项目介绍、安装、使用方法、配置及迁移 |
| `CHANGELOG.md` | 每个版本新增、优化、修复了什么 |
| `LICENSE` | 完整版权与开源协议 |
| `docs/` | 技术设计、详细调研、功能限制 |
| Git Commit | 具体实现变化及修改历史 |
| `AGENTS.md` | Coding AI 开发规范及协作要求 |

原则：内容写在最合适的文件里，其他文件只做引用，不复述。

- 使用者能感知的功能变化、优化与修复 → `CHANGELOG.md`；
- 实现过程与技术细节 → Git Commit 与源码注释；
- 安装、用法、配置、迁移方式 → `README.md`；
- 设计方案、调研结论、完整限制清单 → `docs/`。

## 更新日志（CHANGELOG.md）

- 只写使用者能感知的功能新增、体验优化与问题修复，按 `### 新增`、`### 优化`、`### 修复` 分组，某组没有内容就省略。
- 不写内部任务编号、源码文件路径、技术实现方式、构建/打包细节、测试用例数量或人工验收过程。这些内容由 Git Commit 与 `docs/` 承载。
- 版本标题格式：`## [X.Y.Z] - YYYY-MM-DD`，新版本写在最上方。
- 小版本可以只有几行，例如：

  ```md
  ## [0.2.2] - YYYY-MM-DD

  ### 修复

  - 修复部分嵌套 DTO 字段显示异常的问题。
  - 修复切换接口时请求体内容丢失的问题。

  ### 优化

  - 改善大量接口分组下的搜索体验。
  ```

- 版本号与实际发行版本、Git Tag（`vX.Y.Z`）保持一致；不要为演示应用单独维护一份更新日志，演示页直接读取本文件。
- 文件末尾「原项目 yao-api 历史记录」区域原样保留、不随版本迭代调整；YaoDoc（原名 yao-api-plus）的独立版本始终排在原项目历史之前。

## 常用约定

- **提交与发布**：未得到明确指示前，不执行 `git commit` / `git push` / 打 Tag / 发布 PyPI；不修改已有版本的 Tag 与发行产物。PyPI 发布只通过人工触发、显式确认的 GitHub Actions Release 工作流（Trusted Publishing / OIDC），不得改用长期 API Token。
- **公开契约**：产品名称 `YaoDoc`、Python 包名与命令行名 `yaodoc`、默认挂载路径 `/yaodoc`（页面、静态资源与内部数据接口统一位于 `mount_path` 下）与排序扩展键 `x-yao-api-order` 属于公开契约，变更前先更新文档与契约测试（`tests/test_paths.py`、`frontend/src/utils/__fixtures__/dist-contract.spec.ts`）；不保留未声明的兼容别名。
- **名称与迁移**：YaoDoc 是 yao-api-plus 的后续项目名称，基于原版 yao-api 持续开发。`yao-api-plus`、`yao_api_plus`、`YaoAPI`、`yao-api-plus-serve` 与旧默认路径仅保留在历史记录、版权信息、第三方许可、迁移说明及有意的回归测试中；不提供旧 Python 导入包、`YaoAPI` 类别名、旧 CLI、旧默认路径或旧存储命名空间的自动兼容。YaoFlask、YaoDjango 与 `x-yao-api-order` 等既有扩展契约保持不变。
- **包结构**：Python 包位于 `src/yaodoc/`（标准 src 布局，由 `[tool.setuptools.packages.find] where = ["src"]` 发现）；依赖 `uv sync` 的可编辑安装解析导入，不要用 PYTHONPATH / sys.path 临时补路径掩盖包发现问题。
- **前端改动**：改完源码后执行 `cd frontend && npm run build:docs`，再用 `uv run python scripts/sync_ui_dist.py` 同步到 `src/yaodoc/ui/dist`（wheel 内置前端），否则发行包内的界面仍是旧版。
- **版本管理**：使用 `scripts/bump_version.py` 同步五个文件中的六个项目版本字段：`pyproject.toml`、`src/yaodoc/__init__.py`、`frontend/package.json`、`frontend/package-lock.json` 顶层 version 与 `packages[""].version`、`uv.lock` 中项目包版本；不要对 README、CHANGELOG 等历史文档做粗放全局替换。CI 使用 `--check` 校验声明一致性。版本脚本不执行 Git commit 或创建 Tag。
- **发行包**：wheel 只包含 `yaodoc` 运行时代码、内置前端与发行元数据；sdist 额外包含可独立运行的 Python 测试、示例与夹具。生产前端不生成 source map；`MANIFEST.in` 负责 sdist 的额外文件清单。本地预检固定写入 `dist-preflight/`，不提供自定义输出目录；只清理已知发行文件并拒绝符号链接或目录重定向。`License-Expression` 与 `THIRD_PARTY_LICENSES.md` 需区分实际打包代码和保守收录的依赖许可。
- **验证命令**：Python 侧 `uv run ruff check .`、`uv run pytest`、`uv run python tests/smoke.py`；前端 `cd frontend && npm run typecheck && npm test`。按改动范围选择必要项，避免无谓的完整矩阵。
- **依赖与范围**：不引入无关依赖，不改变既有默认行为，不夹带与本次任务无关的功能。
- **国际化**：界面文案只写在 `frontend/src/i18n/messages/`（zh-CN 为键结构来源，en-US 必须满足同一结构，缺键在 typecheck 阶段报错），组件经 `useI18n()`、非组件模块经 `translate` / `formatMessage` 按当前语言渲染；不要在源码中硬编码界面文案，也不要翻译用户的 OpenAPI 内容（接口名、描述、分组名、字段、Schema、自定义 Markdown）。解析层（`schema-parse` / `baseUrl` / `request`）与 store 只产出稳定业务标识和结构化消息描述符（`MessageDescriptor`：键 + 参数），不得依赖当前语言、不得用翻译后的文本做状态或 key；语言切换必须保留已打开标签、调试输入、文件、响应与展开状态。导出用 `translatorFor(locale)` 锁定启动时的语言。长期约定见 `docs/i18n-design.md`。
- **文档更新**：新增/变更配置写 README；新增调研或设计写 `docs/`；只有在使用者可感知时才写 CHANGELOG。
