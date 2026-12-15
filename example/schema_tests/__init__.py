"""Schema 特性测试接口（example/schema_tests）。

本包仅用于演示与人工验收，不属于 yao_api_plus 库运行时代码。按特性拆分为多个 router 模块，
每个接口聚焦一个或几个 OpenAPI Schema 特性，接口 summary / description 说明其测试目的。

分组（tags）与模块对应关系：
- 测试 · 基础类型       primitives.py
- 测试 · 参数来源       parameters.py
- 测试 · 字段说明       metadata.py
- 测试 · 必填与可空     nullability.py
- 测试 · 默认值         defaults.py
- 测试 · DTO 与嵌套     nesting.py
- 测试 · 数组与字典     arrays.py
- 测试 · 枚举与约束     constraints.py
- 测试 · 组合与引用     combinators.py
- 测试 · 请求媒体类型   media.py
- 测试 · 响应与状态码   responses.py
- 测试 · 示例声明       examples.py

对于 FastAPI 无法自然生成的合法 OpenAPI 特性（allOf、not、布尔 Schema、Parameter Object
引用、default/2XX 范围响应、Example Object 引用等），见前端测试夹具
frontend/src/utils/__fixtures__/schema-features.openapi.json。
"""

from fastapi import APIRouter

from . import (
    arrays,
    combinators,
    constraints,
    defaults,
    examples,
    media,
    metadata,
    nesting,
    nullability,
    parameters,
    primitives,
    responses,
)

_MODULES = (
    primitives,
    parameters,
    metadata,
    nullability,
    defaults,
    nesting,
    arrays,
    constraints,
    combinators,
    media,
    responses,
    examples,
)

#: 用于 app.openapi_tags 的分组元信息（排序紧随业务分组之后）
TAGS: list[dict] = [
    {"name": m.TAG, "x-yao-api-order": 100 + i, "description": m.DESCRIPTION}
    for i, m in enumerate(_MODULES)
]

router = APIRouter()
for _m in _MODULES:
    router.include_router(_m.router)

__all__ = ["router", "TAGS"]
