# YaoDoc 前端

YaoDoc 的文档前端，使用 Vue 3、Vite、TypeScript、Pinia 与 Element Plus 自研界面。后端负责挂载构建产物及提供 OpenAPI / 文档配置 / 鉴权状态数据。

当前实现范围包括：分组树与接口搜索、接口详情、Schema 字段树与请求/响应示例、在线调试与全局参数、模拟响应、文档登录、自定义 Markdown 文档、多标签页状态、主题切换，以及 Markdown / HTML / Word / PDF 离线导出。

## 工程结构

```text
frontend/
├── public/                     # 开发期 Mock（openapi.json / config.json / auth.json）
├── src/
│   ├── api/                    # 文档数据接口、文档基址解析、在线调试请求层
│   ├── assets/                 # 站点图标等资源
│   ├── components/             # 布局、分组树、接口详情、调试区、导出相关组件
│   ├── i18n/                   # 界面国际化：语言识别、消息资源（zh-CN / en-US）、Element Plus 语言同步
│   ├── store/                  # Pinia 状态、实例级浏览器存储隔离
│   ├── styles/                 # 全局与 Schema 表格样式
│   ├── test/                   # 组件测试公共辅助（插件安装、固定语言）
│   ├── types/                  # OpenAPI 3.1 类型与视图模型
│   ├── utils/                  # Base URL 解析、Schema 解析/示例、导出等纯函数
│   ├── App.vue / main.ts       # 入口
│   └── **/*.spec.ts            # Vitest 单元与组件测试
├── vite.config.ts              # 开发服务器、默认挂载路径与数据接口代理
├── vite.build.config.mts       # 生产构建：相对 base、关闭 source map
├── vitest.config.ts
└── package.json / package-lock.json
```

## 本地开发

要求 Node.js 22（CI 使用该版本）和 npm。首次安装依赖：

```bash
npm ci
npm run dev
# 访问 http://localhost:5173/yaodoc/
```

未启动后端时，文档数据接口由 `public/*.json` 提供，前端可独立开发预览。联调本地后端时，先启动 FastAPI / Flask / Django 应用，再运行：

```bash
# Linux / macOS
VITE_USE_BACKEND=true npm run dev

# Windows PowerShell
$env:VITE_USE_BACKEND = "true"
npm run dev
```

开发服务器将 `/yaodoc/` 下的 `openapi.json`、`config.json`、`auth.json` 代理到后端，默认 `http://localhost:8000`，配置见 `vite.config.ts`。

内部数据接口地址由 `src/api/openapi.ts` 按当前文档页面 URL 解析，与在线调试的业务请求地址（由 OpenAPI `servers`、部署前缀或手动 Base URL 解析）是两套独立规则。

## 生产构建与同步

```bash
cd frontend
npm run build:docs
cd ..
uv run python scripts/sync_ui_dist.py
```

生产配置使用相对 `base: './'`，同一份产物可以挂载到任意合法 `mount_path`；`publicDir: false` 确保开发 Mock 不进入发布产物；`sourcemap: false` 确保生产 JS 不生成也不引用 source map。构建结果同步到 `src/yaodoc/ui/dist`，该目录随 Python 包分发，安装后无需 Node.js 或前端源码。

`scripts/sync_ui_dist.py` 会校验 `index.html` 的相对资源引用、资源文件存在性，以及不存在 source map 文件或 `sourceMappingURL` 引用。

## 国际化

界面文案统一写在 `src/i18n/messages/`（`zh-CN.ts` 为键结构来源，`en-US.ts` 必须满足同一结构，缺键在 `npm run typecheck` 阶段报错），组件经 `useI18n()` 渲染；解析层（`utils/schema-parse.ts`、`utils/baseUrl.ts`、`api/request.ts`）只产出稳定业务标识与结构化消息描述符，不依赖界面语言，语言切换不重建组件。新增页面或文案时遵循 [docs/i18n-design.md](../docs/i18n-design.md)。

## 测试

```bash
npm run typecheck   # vue-tsc --noEmit
npm test            # vitest run
```

前端测试覆盖 Base URL 解析、请求安全、Schema 解析、存储隔离、语言识别与切换（含 Element Plus 文案同步、切换不丢失状态）、关键组件交互与实际构建产物契约。组件测试通过 `src/test/helpers.ts` 安装 Element Plus + Pinia + i18n 并默认固定为 zh-CN。

## 脚本

| 命令 | 说明 |
| --- | --- |
| `npm run dev` | 启动开发服务器 |
| `npm run build` | 类型检查 + 默认 Vite 构建 |
| `npm run build:docs` | 构建随 Python 包分发的文档前端（相对 base、关闭 source map） |
| `npm run typecheck` | 仅类型检查 |
| `npm test` | 运行 Vitest |
| `npm run test:watch` | 监听模式运行 Vitest |
| `npm run preview` | 预览构建产物 |
