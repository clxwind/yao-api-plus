"""多服务 OpenAPI 聚合（可选）。

把多个远程服务的 ``/openapi.json`` 拉取下来，合并 paths / components.schemas /
tags 到主 spec，给前端一个统一入口。合并在 ``YaoAPI`` 初始化时同步完成并缓存，
避免每次请求都打远程。
"""

from __future__ import annotations

import copy
from typing import Any, Dict, List

import httpx


def fetch_remote_specs(services: List[Dict[str, str]], timeout: float = 5.0) -> List[Dict[str, Any]]:
    """依次拉取远程 spec；单个失败不影响其余。"""
    specs: List[Dict[str, Any]] = []
    with httpx.Client(timeout=timeout) as client:
        for svc in services:
            url = svc["url"]
            try:
                resp = client.get(url)
                resp.raise_for_status()
                specs.append(resp.json())
            except Exception as exc:  # noqa: BLE001 - 聚合容错
                specs.append({"__yao_error__": str(exc), "title": svc.get("name", url), "paths": {}})
    return specs


def merge_specs(primary: Dict[str, Any], others: List[Dict[str, Any]]) -> Dict[str, Any]:
    """把 others 合并进 primary（primary 不被修改，返回新字典）。"""
    merged = copy.deepcopy(primary)

    def ensure(target, *keys):
        for k in keys:
            target.setdefault(k, {})

    for other in others:
        if other.get("__yao_error__"):
            # 保留错误服务的 tag 信息，便于前端提示
            merged.setdefault("tags", []).append(
                {"name": other.get("title", "unknown"), "description": f"聚合失败：{other['__yao_error__']}"}
            )
            continue
        paths = other.get("paths", {})
        for p, methods in paths.items():
            merged.setdefault("paths", {})[p] = copy.deepcopy(methods)
        schemas = other.get("components", {}).get("schemas", {})
        if schemas:
            ensure(merged, "components")
            merged["components"].setdefault("schemas", {}).update(copy.deepcopy(schemas))
        tags = other.get("tags", [])
        existing = {t.get("name") for t in merged.get("tags", [])}
        for t in tags:
            if t.get("name") not in existing:
                merged.setdefault("tags", []).append(copy.deepcopy(t))
                existing.add(t.get("name"))
    return merged
