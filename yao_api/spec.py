"""OpenAPI Spec Provider（轻量归一化）。

前端直读 OpenAPI 3.1，这里只做「安全且必要」的归一化，
不再整段做 3.1→3.0 降级：
- ``type: ["string", "null"]`` 这类 3.1 可空写法，归一并优先取非 null 类型；
- 移除无意义的 ``nullable`` 字段（3.1 已用数组表达，前端不认）。
其余结构（oneOf / anyOf / $ref 等）原样保留，交给前端逐步支持。
"""

from __future__ import annotations

import copy
from typing import Any, Dict


def normalize_openapi(spec: Dict[str, Any]) -> Dict[str, Any]:
    """原地归一化一份 OpenAPI 字典，返回同一引用（已做深拷贝保护输入）。

    同时剔除 yao-api 自身的内部路由（``/yao-api/auth.json``、``/yao-api/config.json``、
    ``/yao-api/openapi.json``），避免它们在文档里暴露「Auth Endpoint」之类的机器端点。
    这些路由在应用上仍然可用，只是不进入面向用户的 spec。
    """
    spec = copy.deepcopy(spec)

    paths = spec.get("paths")
    if isinstance(paths, dict):
        for p in [k for k in paths if k.startswith("/yao-api/")]:
            del paths[p]

    def walk(node: Any) -> None:
        if isinstance(node, dict):
            t = node.get("type")
            if isinstance(t, list):
                non_null = [x for x in t if x != "null"]
                if non_null:
                    node["type"] = non_null[0]
                else:
                    node["type"] = "string"
                node.pop("nullable", None)
            elif "nullable" in node and "type" not in node:
                # 3.0 风格 nullable 但无 type，给个兜底
                node.pop("nullable", None)
            for v in node.values():
                walk(v)
        elif isinstance(node, list):
            for v in node:
                walk(v)

    walk(spec)
    return spec
