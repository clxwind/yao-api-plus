"""文档服务的安全响应头。

所有面向用户的响应（SPA 静态资源 + /yao-api/* 数据接口）统一附加这些头，
降低 MIME 嗅探、点击劫持、敏感 referrer 泄漏等风险。

注意：
- CSP 对脚本/样式放宽到 ``'unsafe-inline'``，以免破坏自研前端的 Vite 注入块；
  若后续前端改为严格外链、无内联脚本，可收紧为 ``script-src 'self'``。
- 反代（nginx 等）也可在更外层统一加这些头；这里在应用层兜底，确保即便
  直接 ``uvicorn`` 暴露也带安全头。
"""

from __future__ import annotations

from typing import Mapping

# SPA 与数据接口共用的基础安全头
SECURITY_HEADERS: Mapping[str, str] = {
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Permissions-Policy": "geolocation=(), microphone=(), camera=()",
    "Content-Security-Policy": (
        "default-src 'self'; "
        "object-src 'none'; "
        "base-uri 'self'; "
        "frame-ancestors 'none'; "
        "img-src 'self' data: https:; "
        "style-src 'self' 'unsafe-inline'; "
        "script-src 'self' 'unsafe-inline'"
    ),
}


def apply_to(headers) -> None:
    """把安全头写入一个类 ``dict`` 的 headers 对象（Starlette/Falcon/Django 通用）。

    用 ``setdefault`` 避免覆盖调用方已显式设置的同名头。
    """
    for key, value in SECURITY_HEADERS.items():
        headers.setdefault(key, value)
