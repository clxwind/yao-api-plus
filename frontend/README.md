# yao-api-plus 前端（自研）

yao-api-plus 的文档前端，**完全从零自研**（Vue 3 + Vite + TypeScript + Element Plus），对标 Knife4j 的本土化 API 文档体验。当前为 **M0**：分组树 + 接口列表 + 只读详情。调试区、全局参数、离线导出将在 M1 / M2 实现。

## 工程结构

```
frontend/
├── public/yao-api/            # 开发期 mock（无后端即可运行）
│   ├── openapi.json       #   示例 OpenAPI 3.1
│   └── config.json        #   文档配置（title / group_order / global_headers）
├── src/
│   ├── assets/favicon.svg  # 站点图标（index.html <link rel="icon"> 引用；生产构建随 base 打包到 assets/）
│   ├── types/openapi.ts   # OpenAPI 3.1 类型 + 视图模型（单一事实来源）
│   ├── api/openapi.ts     # 数据访问层：拉取 spec / config
│   ├── utils/             # 纯函数：spec 归一化、schema 展示
│   ├── store/doc.ts       # Pinia 状态层：加载 / 搜索 / 选中
│   ├── components/        # 视图组件（布局 / 分组树 / 列表 / 详情 / 徽标）
│   ├── App.vue / main.ts  # 入口
│   └── styles/main.css
├── vite.config.ts         # @ 别名 + /yao 代理到后端
└── package.json
```

## 分层职责

- **types**：OpenAPI 3.1 类型子集 + 前端视图模型，编译期约束数据形状。
- **api**：只负责取数，不感知来源（mock / 后端同路径）。
- **utils**：纯函数，spec → 分组视图模型，便于单测、与 UI 解耦。
- **store**：封装加载、归一化、搜索、选中态；组件只消费 `computed`。
- **components**：纯展示，经 store 读写状态。

## 本地开发

```bash
npm install
npm run dev        # http://localhost:5173
```

未启动后端时，`/yao-api/openapi.json` 与 `/yao-api/config.json` 由 `public/yao-api/*` 提供，前端可独立开发预览。

## 对接后端

启动 FastAPI + yao-api-plus 服务层后，`vite.config.ts` 的 `/yao-api` 代理会把请求转发到后端（默认 `:8000`）。生产构建产物 `dist/` 由 yao_api_plus 包挂载到 `/docs/yao-api`。

## 脚本

| 命令 | 说明 |
|---|---|
| `npm run dev` | 开发服务器 |
| `npm run build` | 类型检查 + 生产构建 |
| `npm run typecheck` | 仅类型检查 |
| `npm run preview` | 预览构建产物 |

## 路线图

- **M0（当前）**：分组树、接口列表、只读详情。
- **M1**：调试区（try-it-out）、全局参数注入、搜索高亮。
- **M2**：离线导出（Markdown/HTML/Word）、文档密码、自定义文档页。
- **M3**：yao_api_plus 包挂载产物、多服务聚合、Flask/Django 适配器。
