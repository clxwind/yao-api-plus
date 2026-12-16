"""文档服务的安全响应头。

所有面向用户的响应（挂载路径下的 SPA 静态资源与内部数据接口）统一附加这些头，
降低 MIME 嗅探、点击劫持、敏感 referrer 泄漏等风险。

注意：
- CSP 对脚本/样式放宽到 ``'unsafe-inline'``，以免破坏自研前端的 Vite 注入块；
  若后续前端改为严格外链、无内联脚本，可收紧为 ``script-src 'self'``。
- ``connect-src`` 默认回退到 ``default-src 'self'``：在线调试只能向文档同源发请求。
  需要跨源调试（OpenAPI servers 或手动 Base URL 指向其他源）时，通过
  ``allowed_connect_origins`` 精确放行目标源，仅加入 ``connect-src``，不放宽其他指令。
- 反代（nginx 等）也可在更外层统一加这些头；这里在应用层兜底，确保即便
  直接 ``uvicorn`` 暴露也带安全头。注意多个 CSP 响应头会**同时生效（取交集）**，
  代理层若要放宽必须隐藏原始 CSP 头再下发完整策略，追加一个更宽松的头无效。
"""

from __future__ import annotations

from typing import Iterable, List, Mapping, Optional
from urllib.parse import urlsplit

#: 基础 CSP（不含 connect-src，由 build_csp 按白名单补充）
_BASE_CSP_DIRECTIVES = (
    "default-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'none'",
    "img-src 'self' data: https:",
    "style-src 'self' 'unsafe-inline'",
    "script-src 'self' 'unsafe-inline'",
)

# 兼容旧引用：默认（同源）策略
SECURITY_HEADERS: Mapping[str, str] = {
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Permissions-Policy": "geolocation=(), microphone=(), camera=()",
    "Content-Security-Policy": "; ".join((*_BASE_CSP_DIRECTIVES, "connect-src 'self'")),
}


def normalize_origin(raw: object) -> str:
    """校验并规范化一个 HTTP(S) Origin。

    仅接受 ``scheme://host[:port]``：拒绝通配符、路径、查询参数、片段、凭证（user:pass@）、
    空白及任何 CSP 关键字 / 分隔符，避免被注入到 Content-Security-Policy。
    规范化结果与浏览器 ``URL.origin`` 一致：小写主机、省略默认端口（http 80 / https 443）、保留 IPv6 方括号。
    """
    if not isinstance(raw, str) or not raw:
        raise ValueError(f"allowed_connect_origins 仅接受 http(s) Origin（如 https://api.example.com），收到：{raw!r}")
    value = raw.strip()
    if value != raw or any(ch.isspace() for ch in value) or any(c in value for c in "'\";,*\\<>"):
        raise ValueError(f"allowed_connect_origins 含非法字符：{raw!r}（不接受通配符、路径、空白或 CSP 语法）")
    if "://" not in value:
        raise ValueError(f"allowed_connect_origins 必须包含协议（http:// 或 https://）：{raw!r}")
    parts = urlsplit(value)
    if parts.scheme not in ("http", "https") or not parts.hostname:
        raise ValueError(f"allowed_connect_origins 必须是 http(s) Origin：{raw!r}")
    if parts.username or parts.password:
        raise ValueError(f"allowed_connect_origins 不能包含用户名 / 密码：{raw!r}")
    if parts.path not in ("", "/") or parts.query or parts.fragment:
        raise ValueError(f"allowed_connect_origins 只能是 Origin（scheme://host[:port]），不能包含路径 / 查询 / 片段：{raw!r}")
    if "*" in parts.hostname:
        raise ValueError(f"allowed_connect_origins 不接受通配符：{raw!r}")
    try:
        port = parts.port
    except ValueError:
        raise ValueError(f"allowed_connect_origins 端口无效：{raw!r}") from None
    host = parts.hostname.lower()
    if ":" in host:  # IPv6 字面量需保留方括号
        host = f"[{host}]"
    # 与浏览器 URL.origin 语义一致：省略默认端口（http 80 / https 443），保留非默认端口
    default_port = 443 if parts.scheme == "https" else 80
    netloc = host if port in (None, default_port) else f"{host}:{port}"
    return f"{parts.scheme}://{netloc}"


def normalize_allowed_connect_origins(origins: Optional[Iterable[object]]) -> List[str]:
    """规范化白名单（去重、保持顺序）；None / 空返回空列表。"""
    if not origins:
        return []
    out: List[str] = []
    for item in origins:
        origin = normalize_origin(item)
        if origin not in out:
            out.append(origin)
    return out


def build_csp(allowed_connect_origins: Optional[Iterable[str]] = None) -> str:
    """构造 CSP：默认仅同源；白名单中的目标源加入 connect-src（已规范化）。"""
    origins = normalize_allowed_connect_origins(allowed_connect_origins)
    connect = " ".join(["connect-src 'self'", *origins])
    return "; ".join((*_BASE_CSP_DIRECTIVES, connect))


def security_headers(allowed_connect_origins: Optional[Iterable[str]] = None) -> dict:
    """按实例生成完整安全头（含白名单 CSP）。"""
    headers = dict(SECURITY_HEADERS)
    headers["Content-Security-Policy"] = build_csp(allowed_connect_origins)
    return headers


def apply_to(headers, allowed_connect_origins: Optional[Iterable[str]] = None) -> None:
    """把安全头写入一个类 ``dict`` 的 headers 对象（Starlette/Falcon/Django 通用）。

    用 ``setdefault`` 避免覆盖调用方已显式设置的同名头。
    """
    for key, value in security_headers(allowed_connect_origins).items():
        headers.setdefault(key, value)
