"""YaoDoc 命令行入口：为 FastAPI 应用一键挂载文档服务。

安装后可直接用 console script：

    yaodoc myapp:app --port 8000
    yaodoc myapp:app --mount-path /api-reference \
        --doc-username admin --doc-password secret
    # 默认挂载到 /yaodoc：页面、静态资源与内部数据接口统一位于该路径下

开发期也可作为模块运行：

    uv run yaodoc example.cli_demo:app --port 8011
    uv run python -m yaodoc.cli example.cli_demo:app --port 8011
"""
from __future__ import annotations

import argparse
import importlib
import os
import sys
from typing import Any, Dict, List, Optional

from .auth import resolve_auth_enabled
from .core import UnsupportedAppError, validate_host_app
from .paths import DEFAULT_MOUNT_PATH


def _import_app(import_str: str) -> Any:
    # 与 uvicorn 的约定一致：把当前工作目录加入 sys.path，
    # 使 `--app module:attr` 能引用 cwd 下的应用包（如仓库根目录下的 `example.main:app`）
    cwd = os.getcwd()
    if cwd not in sys.path:
        sys.path.insert(0, cwd)
    if ":" not in import_str:
        raise SystemExit(f"应用导入字符串需为 'module:attr' 形式，收到：{import_str!r}")
    module_name, attr = import_str.split(":", 1)
    try:
        mod = importlib.import_module(module_name)
    except ImportError as e:
        raise SystemExit(f"无法导入模块 {module_name!r}：{e}")
    try:
        app = getattr(mod, attr)
    except AttributeError:
        raise SystemExit(f"模块 {module_name!r} 中不存在属性 {attr!r}")
    return app


def _validate_supported_app(app: Any) -> None:
    """CLI 仅支持 FastAPI 应用；在路由注册前给出清晰错误，避免底层 AttributeError。"""
    try:
        validate_host_app(app)
    except UnsupportedAppError as exc:
        raise SystemExit(
            f"CLI 仅支持 FastAPI 应用（含其子类），收到 {exc.app_type}；"
            "纯 Starlette 或其他 ASGI 应用不支持通过 CLI 挂载，请改用受支持的 FastAPI 应用"
        ) from None


def parse_aggregation(items: Optional[List[str]]) -> Optional[List[Dict[str, str]]]:
    """把 CLI 的 ``--aggregation NAME=URL`` 列表解析为 YaoDoc 所需的字典列表。

    仅传 URL（不含 ``=``）时，以 URL 本身作为服务名。无输入返回 None。
    """
    if not items:
        return None
    out: List[Dict[str, str]] = []
    for item in items:
        if "=" in item:
            name, url = item.split("=", 1)
        else:
            name, url = item, item
        out.append({"name": name.strip(), "url": url.strip()})
    return out


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(
        prog="yaodoc",
        description=f"为 FastAPI 应用一键挂载 YaoDoc 文档（默认挂载到 {DEFAULT_MOUNT_PATH}）",
    )
    p.add_argument(
        "app",
        nargs="?",
        metavar="APP",
        help="FastAPI 应用导入字符串，如 main:app",
    )
    p.add_argument(
        "--app",
        dest="app_option",
        metavar="APP",
        help="FastAPI 应用导入字符串（也可用位置参数 APP）",
    )
    p.add_argument("--host", default="0.0.0.0", help="监听地址（默认 0.0.0.0）")
    p.add_argument("--port", type=int, default=8000, help="监听端口（默认 8000）")
    p.add_argument(
        "--mount-path",
        default=DEFAULT_MOUNT_PATH,
        help=f"文档挂载路径（默认 {DEFAULT_MOUNT_PATH}；页面、静态资源与内部数据接口统一位于该路径下）",
    )
    p.add_argument(
        "--openapi-url",
        default="/openapi.json",
        help="应用原生 OpenAPI 地址（默认 /openapi.json）",
    )
    p.add_argument("--title", default=None, help="文档标题（默认取应用 title）")
    p.add_argument("--description", default=None, help="文档简介（会覆盖 FastAPI 的 description）")
    p.add_argument("--version", default=None, help="API 版本号（默认取应用 version）")
    p.add_argument(
        "--doc-password",
        default=None,
        help="文档密码；必须与 --doc-username 同时设置，两项都不设置则关闭文档认证",
    )
    p.add_argument(
        "--doc-username",
        default=None,
        help="文档登录用户名；必须与 --doc-password 同时设置，只设置其中一项会报错",
    )
    p.add_argument(
        "--aggregation",
        action="append",
        default=None,
        metavar="NAME=URL",
        help="聚合的远程 OpenAPI（可重复）。格式 NAME=URL，如 用户服务=http://svc/openapi.json；"
             "仅传 URL 时以 URL 作为名称。需被聚合服务可达且返回合法 OpenAPI。",
    )
    p.add_argument(
        "--group-order",
        default=None,
        help="分组顺序，逗号分隔，如 订单,支付,用户",
    )
    p.add_argument(
        "--dist",
        default=None,
        help="自定义前端构建产物目录（默认用包内置 ui/dist）",
    )
    p.add_argument(
        "--allow-origin",
        action="append",
        default=None,
        metavar="ORIGIN",
        help="允许在线调试跨源请求的目标源（可重复，如 https://api.example.com）；"
        "仅接受 http(s) Origin，仅放行文档页 CSP 的 connect-src，默认同源",
    )
    return p


def main(argv: Optional[List[str]] = None) -> None:
    parser = build_parser()
    args = parser.parse_args(argv)
    if args.app and args.app_option:
        parser.error("不能同时提供位置参数 APP 和 --app")
    if not args.app and not args.app_option:
        parser.error("缺少 FastAPI 应用导入字符串（例如：yaodoc main:app）")

    # 认证参数在导入应用 / 注册路由前校验；错误信息不包含密码内容
    try:
        auth_enabled = resolve_auth_enabled(args.doc_username, args.doc_password)
    except (TypeError, ValueError) as exc:
        raise SystemExit(f"文档认证配置错误：{exc}")

    app = _import_app(args.app or args.app_option)
    _validate_supported_app(app)

    from yaodoc import YaoDoc

    aggregation = parse_aggregation(args.aggregation)

    # 保留实例以读取规范化后的挂载路径（允许用户传入带 / 不带末尾斜杠的写法）
    yao = YaoDoc(
        app,
        mount_path=args.mount_path,
        frontend_dist=args.dist,
        title=args.title,
        description=args.description,
        version=args.version,
        openapi_url=args.openapi_url,
        group_order=args.group_order.split(",") if args.group_order else None,
        doc_password=args.doc_password,
        doc_username=args.doc_username,
        aggregation=aggregation,
        allowed_connect_origins=args.allow_origin,
    )

    try:
        import uvicorn
    except ImportError:
        raise SystemExit("需要 uvicorn 才能启动服务，请先 `pip install uvicorn`")

    print(f"YaoDoc 文档已挂载到 http://{args.host}:{args.port}{yao.mount_path}/")
    if auth_enabled:
        print("文档登录保护已开启，访问时需输入用户名与密码。")
    else:
        print("文档认证未开启，页面可直接访问。")
    uvicorn.run(app, host=args.host, port=args.port)


if __name__ == "__main__":
    main()
