"""yao-api-plus 命令行入口：为任意 ASGI 应用一键挂载文档服务。

安装后可直接用 console script：

    yao-api-plus-serve --app myapp:app --port 8000
    yao-api-plus-serve --app myapp:app --mount-path /api-reference --doc-password secret
    # 默认挂载到 /docs/yao-api-plus：页面、静态资源与内部数据接口统一位于该路径下

开发期也可作为模块运行：

    uv run yao-api-plus-serve --app example.cli_demo:app --port 8011
    uv run python -m yao_api_plus.cli --app example.cli_demo:app --port 8011
"""
from __future__ import annotations

import argparse
import importlib
import os
import sys
from typing import Any, Dict, List, Optional

from .paths import DEFAULT_MOUNT_PATH


def _import_app(import_str: str) -> Any:
    # 与 uvicorn 的约定一致：把当前工作目录加入 sys.path，
    # 使 `--app module:attr` 能引用 cwd 下的应用包（如仓库根目录下的 `example.main:app`）
    cwd = os.getcwd()
    if cwd not in sys.path:
        sys.path.insert(0, cwd)
    if ":" not in import_str:
        raise SystemExit(f"--app 需为 'module:attr' 形式，收到：{import_str!r}")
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


def parse_aggregation(items: Optional[List[str]]) -> Optional[List[Dict[str, str]]]:
    """把 CLI 的 ``--aggregation NAME=URL`` 列表解析为 YaoAPI 所需的字典列表。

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
        prog="yao-api-plus-serve",
        description=f"为 ASGI 应用一键挂载 yao-api-plus 文档（默认挂载到 {DEFAULT_MOUNT_PATH}）",
    )
    p.add_argument("--app", required=True, help="应用导入字符串，如 myapp:app")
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
        help="文档密码；不设置则关闭文档密码",
    )
    p.add_argument(
        "--doc-username",
        default=None,
        help="文档登录用户名（与 --doc-password 成对设置才开启登录；默认 None）",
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
    p.add_argument("--reload", action="store_true", help="开启热重载（开发用）")
    return p


def main(argv: Optional[List[str]] = None) -> None:
    args = build_parser().parse_args(argv)

    app = _import_app(args.app)

    from yao_api_plus import YaoAPI

    aggregation = parse_aggregation(args.aggregation)

    # 保留实例以读取规范化后的挂载路径（允许用户传入带 / 不带末尾斜杠的写法）
    yao = YaoAPI(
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

    print(f"yao-api-plus 文档已挂载到 http://{args.host}:{args.port}{yao.mount_path}/")
    if args.doc_password:
        print("⚠️ 文档已开启密码保护，访问时需输入密码。")
    uvicorn.run(app, host=args.host, port=args.port, reload=args.reload)


if __name__ == "__main__":
    main()
