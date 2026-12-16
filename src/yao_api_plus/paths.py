"""文档挂载路径的规范化与校验（FastAPI / Flask / Django / CLI 共用）。

路径契约（Path-01）：文档页面、静态资源与内部数据接口统一位于同一 ``mount_path`` 之下::

    {mount_path}/                 文档页面（SPA 入口 index.html）
    {mount_path}/assets/*         内置前端静态资源
    {mount_path}/auth.json        是否需要登录（公开）
    {mount_path}/openapi.json     聚合后的 OpenAPI 文档（受文档密码保护）
    {mount_path}/config.json      文档配置（受文档密码保护）

``mount_path`` 规范化后不含末尾斜杠；无末尾斜杠的页面访问由各适配器重定向到带斜杠地址。
"""

from __future__ import annotations

import re
from typing import List, Tuple

#: 默认挂载路径（页面、静态资源与内部数据接口共用）
DEFAULT_MOUNT_PATH = "/docs/yao-api-plus"

#: 内部数据接口文件名（挂载路径下固定）
DATA_FILES: Tuple[str, ...] = ("auth.json", "openapi.json", "config.json")

# mount_path 定位为普通静态 URL 路径：每段仅允许 RFC 3986 未保留字符（字母 / 数字 / - . _ ~）。
# 据此拒绝：百分号编码（%2F、%2e%2e 等会造成浏览器、服务器与框架对路径的解码/匹配不一致）、
# 各框架的动态路径参数语法（FastAPI/Starlette 的 {param}、Flask/Django 的 <converter:name>）、
# 以及反斜杠、空白、正则或分隔符等具有特殊含义的字符。
_SEGMENT_RE = re.compile(r"^[A-Za-z0-9._~-]+$")


def normalize_mount_path(mount_path: object) -> str:
    """校验并规范化挂载路径，返回不含末尾斜杠的绝对路径。

    允许有无末尾斜杠（``/api-reference`` 与 ``/api-reference/`` 等价）。
    拒绝：根路径、完整 URL / 协议相对 URL、查询参数、片段、空白与控制字符、反斜杠、
    百分号编码、动态路径参数语法（``{}`` / ``<>``）、空段 / ``.`` / ``..`` 段及其他
    非法字符，统一抛出 ``ValueError``。
    """
    if not isinstance(mount_path, str) or not mount_path.strip():
        raise ValueError(f"mount_path 必须是非空字符串（如 '/docs/yao-api-plus'），收到：{mount_path!r}")
    if "://" in mount_path or mount_path.startswith("//"):
        raise ValueError(f"mount_path 必须是应用内的路径，不能是完整 URL：{mount_path!r}")
    if not mount_path.startswith("/"):
        raise ValueError(f"mount_path 必须以 / 开头：{mount_path!r}")
    if any(ch.isspace() or ord(ch) < 0x20 or ch == "\x7f" for ch in mount_path):
        raise ValueError(f"mount_path 不能包含空白或控制字符：{mount_path!r}")
    if "\\" in mount_path:
        raise ValueError(f"mount_path 不能包含反斜杠，请使用 / 分隔：{mount_path!r}")
    if "?" in mount_path or "#" in mount_path:
        raise ValueError(f"mount_path 不能包含查询参数（?）或片段（#）：{mount_path!r}")
    if "%" in mount_path:
        raise ValueError(f"mount_path 不能包含百分号编码，请直接书写路径字符：{mount_path!r}")
    if "{" in mount_path or "}" in mount_path:
        raise ValueError(f"mount_path 不能包含动态路径参数语法（{{param}}）：{mount_path!r}")
    if "<" in mount_path or ">" in mount_path:
        raise ValueError(f"mount_path 不能包含动态路径参数语法（<converter:name>）：{mount_path!r}")

    # 仅允许一个末尾斜杠
    path = mount_path[:-1] if mount_path.endswith("/") else mount_path
    if not path:
        raise ValueError("mount_path 不能是根路径 /：会接管应用的全部路由")

    segments = path.split("/")
    bad = [seg for seg in segments[1:] if seg in ("", ".", "..")]
    if bad:
        raise ValueError(
            f"mount_path 含有非法路径段（空段、'.' 或 '..'）：{mount_path!r}；"
            "各段之间只能用单个 / 分隔"
        )
    illegal = [seg for seg in segments[1:] if not _SEGMENT_RE.match(seg)]
    if illegal:
        raise ValueError(
            f"mount_path 含有非法字符的路径段：{illegal}；"
            "mount_path 是普通静态 URL 路径，每段仅允许字母、数字与 - . _ ~"
        )
    return path


def data_file_path(mount_path: str, filename: str) -> str:
    """返回挂载路径下某个内部数据接口的完整路径（``mount_path`` 需已规范化）。"""
    return f"{mount_path}/{filename}"


def internal_route_paths(mount_path: str) -> List[str]:
    """工具自身注册的内部数据接口完整路径列表（供 OpenAPI 精确剔除）。"""
    return [data_file_path(mount_path, f) for f in DATA_FILES]


def is_under_mount(path: str, mount_path: str) -> bool:
    """判断某个路由路径是否位于挂载路径之下（等于或以其为前缀）。"""
    return path == mount_path or path.startswith(mount_path + "/")


def conflicts_with(existing_path: str, mount_path: str, container: bool = False) -> bool:
    """判断已有路由是否与挂载路径冲突。

    - 已有路由位于挂载路径之下（等于或以其为前缀）：必然冲突；
    - ``container=True`` 表示该路由会接管其下的全部子路径（如子应用挂载、``<path:>`` 通配规则），
      此时若它是挂载路径的父级前缀，也会先于我们匹配并吞掉文档路径。
    """
    if is_under_mount(existing_path, mount_path):
        return True
    if not container:
        return False
    parent = existing_path.rstrip("/") + "/"
    return mount_path.startswith(parent)


def format_conflicts(mount_path: str, existing: list) -> str:
    shown = ", ".join(sorted(set(existing)))
    return (
        f"mount_path={mount_path!r} 与应用已有路由冲突：{shown}；"
        "请更换 mount_path，或移除重复挂载的文档实例"
    )
