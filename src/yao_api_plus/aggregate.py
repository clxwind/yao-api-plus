"""多服务 OpenAPI 聚合（可选）。

把多个远程服务的 ``/openapi.json`` 拉取下来，合并 paths / components.schemas /
tags 到主 spec，给前端一个统一入口。合并在 ``YaoAPI`` 初始化时同步完成并缓存，
避免每次请求都打远程。

来源语义（Path-02B）：合并时为来自远程服务的 Path Item 打上 ``x-yao-api-source``
扩展（服务名称与拉取地址），并把远程 spec 的全局 ``servers`` 下沉到未自行声明
servers 的 Path Item，使前端能按「所属 OpenAPI 文档的来源」解析相对服务器地址，
而不会误把文档页面地址或内部转发地址当作业务服务器。

来源地址会脱敏（去掉凭证、查询参数、片段），发生重定向时以最终文档地址为准。
"""

from __future__ import annotations

import copy
from typing import Any, Dict, List
from urllib.parse import urlsplit, urlunsplit

import httpx

#: 聚合到主文档的 Path Item 上的来源标记键
SOURCE_KEY = "x-yao-api-source"


def sanitize_source_url(url: str) -> str:
    """去掉远程 spec 地址中的凭证、查询参数与片段，仅保留解析相对地址所需的 scheme / host / path。

    来源标记会随 openapi.json 下发到浏览器，错误信息会展示在文档中，不能泄露 URL 里的令牌或密码。
    """
    try:
        parts = urlsplit(url)
        if parts.scheme not in ("http", "https") or not parts.hostname:
            return "<invalid-url>"
        netloc = parts.hostname or ""
        if ":" in netloc and not netloc.startswith("["):
            netloc = f"[{netloc}]"
        if parts.port is not None:
            netloc += f":{parts.port}"
        return urlunsplit((parts.scheme, netloc, parts.path, "", ""))
    except Exception:  # noqa: BLE001 - 非法地址一律不透出原文
        return "<invalid-url>"


def _error_summary(exc: Exception, url: str) -> str:
    """错误信息只包含异常类型与脱敏后的地址，不透出可能含令牌的原始 URL / 响应文本。"""
    return f"{type(exc).__name__}（{sanitize_source_url(url)}）"


def fetch_remote_specs(services: List[Dict[str, str]], timeout: float = 5.0) -> List[Dict[str, Any]]:
    """依次拉取远程 spec；单个失败不影响其余。

    成功的 spec 附带 ``__yao_source__``（服务名与**最终文档地址**：发生重定向时以最终地址为准，
    并脱敏去除凭证 / 查询参数），供前端按 RFC 解析相对服务器地址。
    """
    specs: List[Dict[str, Any]] = []
    with httpx.Client(timeout=timeout, follow_redirects=True) as client:
        for svc in services:
            url = svc["url"]
            try:
                resp = client.get(url)
                resp.raise_for_status()
                data = resp.json()
                if isinstance(data, dict):
                    data["__yao_source__"] = {
                        "name": svc.get("name") or sanitize_source_url(url),
                        "url": sanitize_source_url(str(resp.url)),  # 重定向后的最终地址
                    }
                specs.append(data)
            except Exception as exc:  # noqa: BLE001 - 聚合容错
                specs.append(
                    {
                        "__yao_error__": _error_summary(exc, url),
                        "title": svc.get("name") or sanitize_source_url(url),
                        "paths": {},
                    }
                )
    return specs


def merge_specs(primary: Dict[str, Any], others: List[Dict[str, Any]]) -> Dict[str, Any]:
    """把 others 合并进 primary（primary 不被修改，返回新字典）。

    同一 Path Item 出现在多个来源时整体采用后者（Path Item 连同其 Operation 与来源标记一并替换），
    不会出现 Operation 与来源标记错配。
    """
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
        source = other.get("__yao_source__")
        remote_servers = other.get("servers") or []
        paths = other.get("paths", {})
        for p, methods in paths.items():
            item = copy.deepcopy(methods)
            if isinstance(item, dict):
                # 远程 spec 的全局 servers 对该 Path Item 生效：下沉到路径级，避免合并后丢失
                if remote_servers and "servers" not in item:
                    item["servers"] = copy.deepcopy(remote_servers)
                if source:
                    item[SOURCE_KEY] = dict(source)
            merged.setdefault("paths", {})[p] = item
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
