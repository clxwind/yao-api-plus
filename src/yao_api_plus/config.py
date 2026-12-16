"""文档配置（DocConfig）构造。

前端读取 ``{mount_path}/config.json`` 获取标题、分组顺序、全局参数、自定义文档等。
安全约定：**绝不向前端下发明文文档密码**，只下发一个布尔 ``auth_enabled``
表示「是否需要登录」，真实校验在服务端完成。
"""

from __future__ import annotations

from typing import Any, Dict, List, Optional


def build_config(
    title: Optional[str],
    group_order: Optional[List[str]],
    global_headers: Optional[List[Dict[str, Any]]],
    custom_docs: Optional[List[Dict[str, Any]]],
    auth_enabled: bool = False,
) -> Dict[str, Any]:
    """构造下发到前端的 DocConfig（不含明文密码）。"""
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
    }
