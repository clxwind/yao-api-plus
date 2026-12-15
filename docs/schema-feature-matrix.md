# Schema 特性覆盖矩阵

本矩阵列出 yao-api-plus 文档前端涉及的 OpenAPI / JSON Schema 特性、对应的演示接口或测试夹具、自动化测试位置、当前文档展示支持情况与已知限制。

- **演示接口**：`example/schema_tests/`（「测试 · xxx」分组）或业务分组，均由 FastAPI/Pydantic 真实生成 OpenAPI。
- **fixture**：`frontend/src/utils/__fixtures__/`
  - `demo-openapi.json`：演示应用 OpenAPI 快照（真实数据）
  - `schema-features.openapi.json`：FastAPI 无法自然生成的 **3.1** 合法特性
  - `openapi-30.openapi.json` / `openapi-31.openapi.json`：版本语义夹具
- **测试位置**：`frontend/src/utils/schema-parse.spec.ts`（解析层）、`frontend/src/components/SchemaFieldTable.spec.ts`（字段树）、`frontend/src/components/SchemaExample.spec.ts`（示例）
- **展示支持**：✅ 完整 · ◐ 部分 · ⚠️ 有提示但未精确表达 · ❌ 不支持

状态图例「已验证」指有自动化测试覆盖；全部条目均已随本轮通过 `npm test`（133 用例）。

## 1. 基础类型与 format

| 特性 | 演示接口 / fixture | 测试 | 展示支持 | 已验证 | 限制 |
| --- | --- | --- | --- | --- | --- |
| string / integer / number / boolean 根级 body 与响应 | `POST /schema-tests/primitives/{string,integer,number,boolean}` | parse: 演示·基础类型 | ✅ | ✅ | |
| null 根级类型 | `POST /schema-tests/primitives/null`、`/examples/null-body` | parse: 基础类型；example: null | ✅ 示例即 `null` | ✅ | |
| Any（无类型约束） | `POST /schema-tests/primitives/any`、`/examples/any-body`、`PUT /configs/{config_id}` 的 `value` | parse / component | ✅ 类型 `any`、可空=是；示例提示无法生成 | ✅ | |
| format：date / date-time / time / email / uuid / uri / password / binary | `POST /schema-tests/primitives/formats` | parse（demo） | ✅ `string<format>` | ✅ | |
| 根级 object / DTO 数组 / 字典 / 任意 JSON | `/primitives/object`、`/array/int`、`/array/dto`、`/dict`、`/any-json` | parse | ✅ | ✅ | |
| 空数组 / 空对象 / 单值响应 | `/primitives/empty-array`、`/empty-object`、`/scalar` | — | ✅ | ◐ 仅实机调用 | |

## 2. 参数来源

| 特性 | 演示接口 / fixture | 测试 | 展示支持 | 已验证 |
| --- | --- | --- | --- | --- |
| 无参数 | `GET /schema-tests/params/none` | parse | ✅ 不渲染空区 | ✅ |
| 单个 / 多个 Path 参数 | `/params/path/single/{id}`、`/path/multi/{tenant}/{user_id}` | parse | ✅ Path 组，必填=是 | ✅ |
| Query：可选 / 布尔 / 数组 / 枚举 / 默认值 / 约束 | `GET /params/query`、`/defaults` | parse | ✅ | ✅ |
| Header 别名与连字符 | `GET /params/header` | parse | ✅ Header 组 | ✅ |
| Cookie 参数 | `GET /params/cookie` | parse | ✅ Cookie 组 | ✅ |
| 四类 + 请求体同时存在 | `POST /params/all/{resource_id}` | parse | ✅ | ✅ |
| Query + Body | `PUT /params/query-with-body` | — | ✅ | ◐ |
| PathItem 级参数 / Operation 覆盖 | fixture `/items/{id}` | parse | ✅ 标「已覆盖 PathItem 级定义」 | ✅ |
| Parameter Object `$ref`（含多级链） | fixture `RefParam`、`ChainA→ChainB` | parse | ✅ | ✅ |
| 文档内非 components 指针引用参数 | fixture `#/paths/~1x/get/parameters/0`、3.0 fixture | parse | ✅ | ✅ |

## 3. 字段说明与元数据

| 特性 | 演示接口 | 测试 | 展示支持 | 已验证 |
| --- | --- | --- | --- | --- |
| 有 / 无 / 部分字段说明 | `POST /schema-tests/metadata/{documented,undescribed,partial}` | — | ✅ 不编造说明 | ◐ |
| 中英文 / 超长 / Markdown / 换行说明 | `/metadata/bilingual`、`/long` | — | ✅ 换行渲染，长文本 title 查看全文 | ◐ |
| 字段 title（非模型名） | `/metadata/titles` | parse（`typeBase` 仅引用用模型名） | ✅ | ✅ |
| 模型 / 接口 description | `/metadata/documented` | — | ✅ | ◐ |
| deprecated 字段 / 接口 | `/metadata/lifecycle`、`/metadata/deprecated-endpoint` | component | ✅ 标签 | ✅ |
| readOnly / writeOnly 上下文 | `/metadata/lifecycle` | component | ✅ 请求 / 响应分别提示 | ✅ |
| 超长字段名 | `/metadata/long-names` | — | ✅ title 查看全文 | ◐ |

## 4. 必填、可空与默认值

| 特性 | 演示接口 / fixture | 测试 | 展示支持 | 已验证 |
| --- | --- | --- | --- | --- |
| 必填不可空 / 必填可空 / 非必填不可空 / 非必填可空 / Any 必填 | `POST /schema-tests/nullability/matrix` | parse / component | ✅ 两列独立 | ✅ |
| 可空数组 / 对象 / 元素 / 二维 | `/nullability/containers` | parse | ✅ | ✅ |
| 3.1 `type` 数组可空 | fixture `type_array_nullable` | parse | ✅ `integer \| null` | ✅ |
| 3.0 `nullable` 生效条件 | `openapi-30` fixture | parse | ✅ 仅同级有 type 时生效 | ✅ |
| anyOf 可空联合（FastAPI 风格） | 全部 `X \| None` 字段 | parse / component | ✅ `string \| null`，不展开分支 | ✅ |
| 字符串 / 整数 / 浮点 / 布尔 / 枚举 / 对象默认值 | `POST /schema-tests/defaults/showcase` | parse | ✅ | ✅ |
| `0` / `false` / `""` 默认值 | `/defaults/showcase` | parse / component | ✅ 不视为无默认值 | ✅ |
| 显式 `default: null` | fixture `explicit_null_default`（FastAPI 不输出 null default） | parse / component | ✅ 显示 `null` | ✅ |
| `default_factory` 无默认值 | `/defaults/showcase` | parse | ✅ 显示 `—`，不推断 | ✅ |
| `$ref` 同级 default（枚举默认） | `/defaults/showcase` `enum_default` | parse | ✅ | ✅ |

## 5. DTO、嵌套、泛型与引用

| 特性 | 演示接口 / fixture | 测试 | 展示支持 | 已验证 |
| --- | --- | --- | --- | --- |
| 两层 / 三层嵌套、第三层对象数组 | `POST /schema-tests/nesting/employee` | — | ✅ | ◐ |
| 同一 DTO 被多字段复用（非循环） | `/nesting/reuse`、fixture `Tree` | parse / component | ✅ | ✅ |
| 对象数组中嵌套对象与数组、多维数组、字典值为基础类型 / DTO / 数组 | `/nesting/containers` | parse | ✅ `T[][]`、`Record<string, T>` | ✅ |
| additionalProperties: false / true | `/nesting/strict-object`、`/open-object` | parse / component | ✅ 标签「不允许额外属性」 | ✅ |
| 泛型包装 `Wrapper[Department]` | `GET /nesting/wrapper` | — | ✅ | ◐ |
| **泛型分页 `PageResult[UserInfo]`（复杂响应基准）** | `GET /nesting/page-result`、`/wrapper/page` | parse / component | ✅ | ✅ |
| 递归树、相互引用 | `GET /nesting/tree`、`/mutual`、`GET /departments/tree` | parse / component | ✅ 成环处标「递归引用」 | ✅ |
| 空对象 / 无类型约束 schema | `/nesting/empty-object`、fixture `AnySchema` | parse | ✅ | ✅ |
| 多层 `$ref` | `/orders`、fixture | parse | ✅ | ✅ |
| 3.1 `$ref` 同级约束（minLength 等） | fixture `RefSiblingConstrained` | parse | ✅ 并入约束 / 默认值 / 描述 | ✅ |
| 3.0 Reference Object 同级字段忽略 | `openapi-30` fixture | parse | ✅ | ✅ |
| RequestBody / Response Object `$ref` | fixture `SharedBody`、`SharedResp` | parse | ✅ 区分对象引用与 content schema 引用 | ✅ |
| 文档内非 components 指针引用 RequestBody | fixture `/shared-body` | parse | ✅ | ✅ |
| 外部引用 / 缺失引用 / `$anchor` / 类型不匹配 | fixture | parse / component | ✅ 明确标记，不伪造 | ✅ |

## 6. 数组与字典

| 特性 | 演示接口 | 测试 | 展示支持 | 已验证 |
| --- | --- | --- | --- | --- |
| 基础类型数组无冗余展开 | `POST /schema-tests/arrays/primitive` | component | ✅ 无 toggle / [item] | ✅ |
| DTO 数组省略 [item] 直接显示字段 | `/arrays/dto`、`/orders` | component | ✅ | ✅ |
| 元素自身带约束 / 描述 / format 可查看 | `/arrays/element-constraints` | component | ✅ 数组行提示 + 可展开 [item] | ✅ |
| 多维数组 | `/arrays/dto` | component | ✅ `integer[][]` | ✅ |
| 可空数组 / 可空元素 | `/arrays/primitive` | component | ✅ `integer[] \| null`、`(string \| null)[]` | ✅ |
| minItems / maxItems / uniqueItems | `/arrays/constrained` | component | ✅ `至少 1 项` 等 | ✅ |
| 递归模型数组 | `/arrays/dto` `recursive` | component | ✅ `[item]` 递归标记 | ✅ |
| 字典值类型 / minProperties / maxProperties | `/arrays/dictionaries` | parse | ✅ `Record<string, T>` | ✅ |
| prefixItems 元组（3.1） | `/constraints/collections` `tuple_fixed` | parse / component | ⚠️ 提示「含高级关键字（prefixItems）」，仅取首元素 | ✅ |

## 7. 枚举与约束

| 特性 | 演示接口 | 测试 | 展示支持 | 已验证 |
| --- | --- | --- | --- | --- |
| 字符串 / 数值枚举、Literal 单值（const）/ 多值 | `POST /schema-tests/constraints/enums` | parse | ✅ `枚举：…`、`固定值：…` | ✅ |
| 可空枚举、枚举数组 | `/constraints/enums` | parse | ✅ | ✅ |
| minLength / maxLength / pattern / format | `/constraints/strings` | component | ✅ 范围合并、`正则约束`，title 看原始值 | ✅ |
| ge / le / gt / lt（3.1 数值排他） | `/constraints/numbers` | component | ✅ `1 ~ 100`、`> 0, < 1` | ✅ |
| 3.0 布尔 exclusiveMinimum | `openapi-30` fixture | component | ✅ `> 0` | ✅ |
| multipleOf | `/constraints/numbers` | component | ✅ | ✅ |
| 同一字段多约束 | `/constraints/strings` `combined` | — | ✅ 多标签 | ◐ |
| Query 参数约束 | `GET /constraints/query-constraints` | — | ✅ | ◐ |
| 未建模约束（contains 等） | — | parse（formatConstraints extras） | ✅ 原始定义保留 | ◐ |

## 8. 组合 Schema

| 特性 | 演示接口 / fixture | 测试 | 展示支持 | 已验证 |
| --- | --- | --- | --- | --- |
| anyOf 基础类型联合 / DTO 联合 | `POST /schema-tests/combinators/cases` | parse | ✅ 分组 + 分支完整行 | ✅ |
| oneOf + discriminator | `/combinators/pet`、`/setting` | parse / component | ✅ 标「判别字段」+ mapping | ✅ |
| 分支自身带约束 / 默认值 / 描述 | fixture `AllOfModel`、component 用例 | component | ✅ 分支行可查看 | ✅ |
| allOf | fixture `AllOfModel` | parse / component | ✅ 分组展示，不扁平化 | ✅ |
| not / if-then-else | fixture `NotModel`、`IfThenElse` | parse / component | ⚠️ 提示查看原始定义；nullable 正确 | ✅ |
| 布尔 Schema true / false | fixture `BoolTrue`、`BoolFalse` | parse / component | ✅ `any` / `never` | ✅ |
| 2XX / default 范围响应 | fixture `/combo` | parse | ✅ 独立状态码行 | ✅ |

## 9. 请求媒体类型

| 特性 | 演示接口 | 测试 | 展示支持 | 已验证 |
| --- | --- | --- | --- | --- |
| application/json | `/media/json` | — | ✅ | ◐ |
| x-www-form-urlencoded | `/media/urlencoded` | — | ✅ 字段树 | ◐ |
| multipart：单文件 / 自定义字段名 / 混合 / 多文件 / 文件数组 / 可选文件 | `/media/multipart/*` | parse | ✅ `string<binary>`、文件标签 | ✅ |
| application/octet-stream | `/media/octet-stream` | parse | ✅ 单行类型 | ✅ |
| text/plain | `/media/text-plain` | — | ✅ | ◐ |
| application/xml | `/media/xml` | parse | ✅ contentMediaType | ✅ |
| 同接口多请求 Content-Type | `/media/multi-content-type` | parse | ✅ 切换 | ✅ |

## 10. 响应

| 特性 | 演示接口 / fixture | 测试 | 展示支持 | 已验证 |
| --- | --- | --- | --- | --- |
| 200 / 201 / 204 / 400 / 401 / 403 / 404 / 409 / 422 / 500 / 503 各自独立 Schema | `GET /schema-tests/responses/status/{code}` | parse | ✅ 状态表切换 | ✅ |
| 响应 Header | `/responses/headers` | parse | ✅ 标签 | ✅ |
| 纯文本 / 二进制响应 | `/responses/text`、`/binary` | — | ✅ | ◐ |
| 同状态码多 Content-Type | `/responses/multi-content-type` | parse | ✅ | ✅ |
| 无 content 的响应（fixture）/ schema 为空对象（演示） | fixture `default`；`/responses/no-schema` | parse | ✅「无响应体」/ 类型 `any` | ✅ |
| 空数组 / 空对象 / 单值响应 | `/responses/empty-array` 等 | — | ✅ | ◐ |

## 11. 示例声明

| 特性 | 演示接口 / fixture | 测试 | 展示支持 | 已验证 |
| --- | --- | --- | --- | --- |
| 未声明示例 → 自动生成 | `POST /schema-tests/examples/no-example` | example | ✅ 中性标「自动生成 · 未校验」 | ✅ |
| Schema 级 example / examples | `/examples/schema-level` | parse | ✅ 标「OpenAPI 声明」 | ✅ |
| Media 级 example | `/examples/media-level` | parse | ✅ | ✅ |
| Media 级命名 examples（多个） | `/examples/media-level` | parse | ◐ 仅取第一个，不支持选择 | ✅ |
| 参数级 example / examples | `/examples/param-level` | parse | ✅（参数表暂不展示示例值） | ◐ |
| null / false / 0 / 空字符串 / 空数组 / 空对象示例 | `/examples/special-values` | example / parse | ✅ 不误判为无示例 | ✅ |
| Example Object `$ref` | fixture `components/examples` | parse | ⚠️ 原样保留，不解析（提示无法生成） | ✅ |
| 无法生成示例（any / 未解析） | `/examples/any-body` | example | ✅ 警告样式 + 原因 | ✅ |
| JSON 语法高亮 / 复制 | 所有示例 | example | ✅ 零依赖 token 渲染，无 innerHTML | ✅ |

## 已知限制汇总（后续 Schema-01C / 01D）

1. 自动生成示例不保证严格符合 Schema（循环引用截断为 null、`oneOf` 取首支、`any` 不生成）。
2. 多命名 examples 暂不支持选择；Example Object `$ref` 不解析。
3. `prefixItems` 元组仅取首元素展示；`not` / `if-then-else` / `contains` 仅提示查看原始定义。
4. 参数表暂不展示参数级 `example` 值。
5. 调试表单（TryItOut）尚未接入统一解析层；离线导出仍用旧逻辑。
6. FastAPI 无法自然生成：allOf、not、布尔 Schema、显式 `default: null`、`$anchor`、Parameter `$ref`、范围响应、Example Object `$ref`——均由 fixture 覆盖。

## 12. 调试发送行为（Schema-01C-1 / Dev-02）

演示回显接口：`GET|POST|PUT|PATCH|DELETE /schema-tests/params/echo`、`/echo/{item_id}`（敏感 Header 仅返回掩码）。
自动化测试：`frontend/src/components/TryItOut.spec.ts`、`frontend/src/api/request.spec.ts`。
真实浏览器验证（headless Edge + CDP，Dev-02）：✅ 表示已在浏览器中向回显接口真实发送并核对服务端收到内容。

| 行为 | 测试 | 自动化 | 真实浏览器 |
| --- | --- | --- | --- |
| Path / Query / Header / Cookie / 表单字段初始留空，JSON 请求体保留示例，text / xml 留空 | TryItOut.spec | ✅ | ✅ |
| 布尔 / 枚举下拉初始未选择 | TryItOut.spec | ✅ | — |
| 全局 Header 继承、局部覆盖、清空恢复、全局修改 / 删除即时生效 | TryItOut.spec + request.spec | ✅ | ✅（Authorization 掩码 `Bear••••90`、`x-custom-global` 继承 / 覆盖 / 恢复） |
| 大小写不敏感合并、无重复认证头、未声明全局 Header 照常发送 | request.spec + TryItOut.spec | ✅ | ✅（服务端头键名仅一个 `authorization`） |
| 必填 Path 缺失阻止发送并提示 | TryItOut.spec | ✅ | ✅ |
| `0` / `false` 等有效值正常发送，未填写项不发送 | request.spec + TryItOut.spec | ✅ | ✅（服务端收到 `limit: "0"`，因 `ge=1` 被拒，证明 0 已发送） |
| 慢请求期间切换标签不串扰、状态缓存 | TryItOut.spec（Fix-01） | ✅ | ✅（3s 延迟响应落在正确接口，另一接口 `item_id=7` 保留） |
| Cookie 参数 | — | — | ⚠️ 浏览器禁止脚本设置 `Cookie` 头，服务端返回 422 `cookie.session_id` 缺失；UI 已提示限制 |
| Base URL 跨域凭证提示 | TryItOut.spec | ✅ | — |
| 请求 / 响应示例完整渲染（多行逐字一致）与复制 | SchemaExample.spec | ✅ | ✅（10 行 / 37 token） |
