"""OpenAPI Spec Provider（保真透传）。

前端直读 OpenAPI 3.0 / 3.1，这里**不做**任何 Schema 语义改写：

- 不折叠 3.1 的 ``type: ["string", "null"]``，不删除 3.0 的 ``nullable``；
- 不触碰 ``anyOf`` / ``oneOf`` / ``allOf``、约束、``$ref`` 等定义；
- 仅剔除 yao-api-plus 自身的内部路由，并保证不修改调用方传入的原始对象。

历史说明：早期版本曾把 3.1 的 ``type`` 数组折叠为首个非 null 类型并移除 ``nullable``，
这会把「可空」错误地变成「不可空」，属于破坏性归一化，已移除。Schema 的展示、
示例生成与可空判断统一交由前端解析层（``frontend/src/utils/schema-parse.ts``）处理。
"""

from __future__ import annotations

import copy
from typing import Any, Dict

#: yao-api-plus 自身挂载到宿主应用的内部数据端点前缀，不进入面向用户的文档。
INTERNAL_PATH_PREFIX = "/yao-api/"


def normalize_openapi(spec: Dict[str, Any]) -> Dict[str, Any]:
    """返回剔除内部路由后的 OpenAPI 副本（深拷贝，不修改入参）。

    除剔除 ``paths`` 中以 ``/yao-api/`` 开头的内部端点外，其余内容（含 Schema 的
    ``type`` 数组、``nullable``、组合关键字、约束与 ``$ref``）均原样保留。
    这些内部路由在应用上仍然可用，只是不进入面向用户的 spec。
    """
    spec = copy.deepcopy(spec)

    paths = spec.get("paths")
    if isinstance(paths, dict):
        for p in [k for k in paths if k.startswith(INTERNAL_PATH_PREFIX)]:
            del paths[p]

    return spec
