# 界面国际化设计约定

本文记录 YaoDoc 前端国际化（zh-CN / en-US）的长期技术约定，供后续新增语言、页面或文案时遵循。语言选择规则与使用方式见 README「界面语言」。

## 1. 范围与边界

- 只翻译 YaoDoc 自身生成的界面文案与 Element Plus 内置文案。**不翻译**用户 OpenAPI 内容：接口名称、描述、分组名、参数 / 字段名、Schema 类型、示例、自定义 Markdown，以及 HTTP 方法、Content-Type、请求体模式名、状态短语等技术标识。
- 语言资源随主包打包，不做运行时按需加载；两套语言离线均可用。
- 现有 CSP（`script-src 'self' 'unsafe-inline'`，无 `unsafe-eval`）不得放宽。vue-i18n 11 的消息编译为 JIT（不使用 `new Function`），无需构建期预编译；`vite.config.ts` / `vite.build.config.mts` / `vitest.config.ts` 三处 `define` 的特性开关必须保持一致。

## 2. 语言状态

- 唯一状态来源是 `i18n.global.locale`（`frontend/src/i18n/index.ts`）。Pinia 中不保存语言，`useI18n()` 只做只读派生，避免双向同步。
- 初始语言由 `resolveInitialLocale` 决定：合法的已保存偏好 → `navigator.languages`（回退 `navigator.language`）→ `zh*` 映射 zh-CN、`en*` 映射 en-US → 否则 en-US。自动识别结果不写入存储，只有手动切换（`setLocale`）才持久化到实例级 `localStorage` 键 `ui-locale`（与主题等界面偏好一样按文档实例隔离）。
- `installI18n` 在 `mount` 前同步 `<html lang>` 并跟随切换；Element Plus 通过根级**唯一**的 `<el-config-provider :locale>`（`i18n/element-plus.ts`）同步内置文案，命令式 `ElMessageBox` 依赖首个 ConfigProvider 的全局配置，因此 provider 不能拆成多个。

## 3. 消息资源与类型

- `i18n/messages/zh-CN.ts` 的对象结构即消息键类型（`MessageSchema` → `MessageKey`）；`en-US.ts` 声明为 `MessageSchema`，缺键、多键或嵌套不一致在 `vue-tsc` 阶段报错。运行时 `fallbackLocale` 为 en-US，但不得依赖 fallback 掩盖缺失翻译。
- 插值统一使用命名参数 `{name}`，列表类参数传入已格式化的字符串；避免消息语法特殊字符 `@`、`|`，字面花括号写成 `{'{'}`。
- 技术标识按原样写入两种语言；普通界面文案（如「在线调试 / Try It Out」「键 / 值」）按语言显示。
- 新增键时先改 zh-CN 结构，再补 en-US；`src/i18n/messages.spec.ts` 校验键集合、占位符集合与解析层键族（`constraint.*`、`baseUrl.*`、`endpoint.paramGroups.*`、`schema.unresolvable.*`、`example.unavailable.*`）的完整性。

## 4. 解析层：稳定标识与结构化描述符

`utils/schema-parse.ts`、`utils/baseUrl.ts`、`api/request.ts` 与 store 不得依赖当前界面语言，也不得在解析阶段调用翻译并缓存结果：

- 约束项 `ConstraintItem { kind, params, raw }`（`kind` 与 `constraint.*` 键一一对应），由 `constraintLabel` 在渲染时翻译；数值范围、排他边界、原始关键字为中性符号。
- 解析错误返回 `MessageDescriptor { key, params }`（`baseUrl.error.*`），请求层错误抛出携带描述符的 `RequestError`，示例无法生成的原因为 `example.unavailable.*` 描述符。
- 需要在界面持续显示的错误 / 警告（登录失败、调试错误）在状态中保存描述符而非翻译后的文本，模板用 `formatMessage` 渲染，切换语言后随之更新。
- 分组身份与显示名分离（`TagGroup.id` / `name` / `synthetic`）：业务分组 id 为 `tag:{name}`，接口未声明 tags 时由工具生成的未分组 id 固定为 `auto:ungrouped`（名称沿用 `(未分组)`）。两者前缀不同，即使用户显式声明了名为 `(未分组)` 的 tag 也不会合并、碰撞或被误翻译；展开态、树节点 key、表格 row-key 一律以 id 为准，只有 `synthetic` 分组在显示与导出时经 `groupDisplayName` / 导出函数翻译。`group_order` 按名称匹配的既有语义不变；同时存在显式同名 tag 时，条目只对该业务分组生效（显式声明优先），自动分组回落到默认顺序。`ThemeMeta`、`SpecialTab` 等只保存 key。
- 显示文案不得参与业务逻辑（不要用 `startsWith('文件')` 之类判断），改用结构化字段（`isFileField`、`kind`）。

## 5. 渲染层与状态保留

- 组件内 `const { t } = useI18n()`；非组件模块用 `translate` / `formatMessage`。说明列标签统一为 `Tag { key, params, raw, tone }`，经 `tagText` 渲染。
- 含 `<code>` 等内联元素的句子使用 vue-i18n 的 `Translation` 组件（显式导入）并以具名插槽填充占位符，不要拼接 HTML。
- 语言切换只改变 `locale`：不得把 locale 混入组件 `key`、`v-if` / `v-show` 条件或 `el-tree`、`el-tabs` 的绑定值。接口标签页以 `v-show` 保留 `EndpointDetail` 实例；`SchemaFieldTable` 的展开集合按节点 `path` 记录，`FieldNode` 为纯数据，节点身份不随语言变化。
- 回归用例须覆盖：切换后标签页、调试输入、文件、请求体、响应、模拟开关、Base URL、全局参数、主题与展开状态保持；请求进行中切换不取消、不重复发送；Element Plus 内置文案与 MessageBox 同步；中英文导出一致。

## 6. 导出

- Markdown / HTML / Word / PDF 导出的函数接收 `Translate`，由 `DocLayout.onExport` 用 `translatorFor(currentLocale())` 锁定**启动导出时**的语言，异步打包过程中切换语言不会造成同一文档中英混排。
- 导出 HTML 的 `<html lang>` 与字体栈按导出语言选择；导出继续禁用原始 HTML 并转义标题。

## 7. 测试与工程约定

- 组件测试统一通过 `src/test/helpers.ts` 的 `appPlugins()` 安装 Element Plus + Pinia + i18n，并用 `useLocale('zh-CN')` 固定语言；英文场景显式 `setLocale('en-US')`。
- `dist-contract.spec.ts` 校验内置产物不引用外部资源且同时包含中英文消息；真实浏览器（CSP 生效）验证用无头 Chrome 驱动。
- 新增依赖需同步 `THIRD_PARTY_LICENSES.md` 并核对 `package-lock.json`；当前国际化仅依赖 `vue-i18n`（MIT）及其 `@intlify/*` 包。

## 8. 已知限制

- 仅提供 zh-CN 与 en-US；`zh-TW`、`zh-HK` 等中文变体统一显示为简体中文。新增语言需在 `locale.ts` 的 `SUPPORTED_LOCALES` / `LOCALES`、`element-plus.ts` 的语言包映射与 `messages/` 中同时补充。
- 非预期异常经 `errors.unexpected` 原样透出原始诊断信息；演示应用的业务描述不提供英文版。
