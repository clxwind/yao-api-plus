"""文档配置（DocConfig）构造。

前端读取 ``{mount_path}/config.json`` 获取标题、分组顺序、全局参数、自定义文档等，
以及反向代理部署所需的上下文（``root_path``：宿主应用的部署前缀，按**当前请求**获取；
``openapi_url``：宿主 OpenAPI 文档地址，用于解析相对的服务器地址）。
安全约定：**绝不向前端下发明文文档密码**，只下发一个布尔 ``auth_enabled``
表示「是否需要登录」，真实校验在服务端完成。
"""

from __future__ import annotations

from typing import Any, Dict, List, Optional

from .security import normalize_allowed_connect_origins


def normalize_root_path(root_path: Optional[str]) -> str:
    """规范化部署前缀：不含末尾斜杠；根部署返回空字符串。"""
    if not root_path or root_path == "/":
        return ""
    return "/" + root_path.strip("/")


def build_config(
    title: Optional[str],
    group_order: Optional[List[str]],
    global_headers: Optional[List[Dict[str, Any]]],
    custom_docs: Optional[List[Dict[str, Any]]],
    auth_enabled: bool = False,
    root_path: Optional[str] = None,
    openapi_url: Optional[str] = None,
    allowed_connect_origins: Optional[List[str]] = None,
) -> Dict[str, Any]:
    """构造下发到前端的 DocConfig（不含明文密码）。

    ``root_path`` 必须来自框架提供的实际请求信息（ASGI ``scope["root_path"]``、
    WSGI ``SCRIPT_NAME`` / Django script prefix），不读取客户端自定义头，也不从文档
    URL 结构猜测；数据接口响应带 ``Cache-Control: no-store``，不同部署前缀不会互相污染。
    """
    docs_out: List[Dict[str, Any]] = []
    for i, d in enumerate(custom_docs or []):
        docs_out.append(
            {
                "id": d.get("id") or f"doc-{i}",
                "name": d.get("name", f"自定义文档 {i + 1}"),
                # markdown 由服务端托管并随配置下发，前端直接渲染
                "markdown": d.get("markdown", ""),
            }
        )

    return {
        "title": title,
        "group_order": group_order or [],
        "global_headers": global_headers or [],
        "custom_docs": docs_out,
        # 仅下发布尔标记，真实密码不出现
        "auth_enabled": auth_enabled,
        # 宿主应用部署前缀（如反向代理的 /backend），根部署为 ""；前端用于回退解析业务 Base URL
        "root_path": normalize_root_path(root_path),
        # 宿主 OpenAPI 文档地址（相对路径按应用根解析，也可为绝对 URL）；用于解析 OpenAPI 中的相对 servers
        "openapi_url": openapi_url,
        # 文档页 CSP connect-src 已放行的目标源（规范化后的 Origin）；前端据此在发送前给出明确提示
        "allowed_connect_origins": normalize_allowed_connect_origins(allowed_connect_origins),
    }
