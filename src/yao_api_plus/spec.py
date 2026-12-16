"""OpenAPI Spec Provider（保真透传）。

前端直读 OpenAPI 3.0 / 3.1，这里**不做**任何 Schema 语义改写：

- 不折叠 3.1 的 ``type: ["string", "null"]``，不删除 3.0 的 ``nullable``；
- 不触碰 ``anyOf`` / ``oneOf`` / ``allOf``、约束、``$ref`` 等定义；
- 仅按**精确路径**剔除文档工具自身注册的内部数据接口（``{mount_path}/{auth,openapi,config}.json``），
  不按前缀剔除：业务接口即使位于挂载路径之下也不会被静默删除。

职责划分：
- 路由冲突检测（``core`` / ``flask_adapter`` 初始化时）：发现宿主已有路由与挂载路径冲突则直接报错；
- Schema 过滤（本模块）：只排除能明确识别为工具自身注册的内部路由。FastAPI 下这些路由已以
  ``include_in_schema=False`` 注册（框架原生机制），本过滤仅作为兜底，并服务于 Flask / Django
  由调用方自行提供 spec 的场景。

历史说明：早期版本曾把 3.1 的 ``type`` 数组折叠为首个非 null 类型并移除 ``nullable``，
这会把「可空」错误地变成「不可空」，属于破坏性归一化，已移除。Schema 的展示、
示例生成与可空判断统一交由前端解析层（``frontend/src/utils/schema-parse.ts``）处理。
"""

from __future__ import annotations

import copy
from typing import Any, Dict, Iterable, Optional


def normalize_openapi(spec: Dict[str, Any], internal_paths: Optional[Iterable[str]] = None) -> Dict[str, Any]:
    """返回剔除内部路由后的 OpenAPI 副本（深拷贝，不修改入参）。

    ``internal_paths`` 为工具自身注册的内部数据接口**完整路径**列表（如
    ``["/docs/yao-api-plus/openapi.json", ...]``），仅精确匹配这些键；其余 ``paths``
    （含 Schema 的 ``type`` 数组、``nullable``、组合关键字、约束与 ``$ref``）均原样保留。
    不传时不做任何剔除。
    """
    spec = copy.deepcopy(spec)
    if not internal_paths:
        return spec

    paths = spec.get("paths")
    if isinstance(paths, dict):
        for p in internal_paths:
            paths.pop(p, None)

    return spec
