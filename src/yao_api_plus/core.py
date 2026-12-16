"""yao_api_plus 核心：把自研前端挂载到应用，并提供 spec / config / 鉴权。

典型用法（FastAPI）：

    from fastapi import FastAPI
    from yao_api_plus import YaoAPI

    app = FastAPI(title="订单服务")

    # 默认直接用包内置的前端（pip 安装时已随 wheel 打包进来），无需自己 build：
    YaoAPI(
        app,
        mount_path="/docs/yao-api-plus",   # 可省略；页面、静态资源与内部数据接口统一位于该路径下
        title="订单服务 API",
        description="订单、支付、用户相关接口文档",
        version="1.0.0",
        group_order=["订单", "支付", "用户"],
        doc_username="admin",    # 可选：与 doc_password 成对设置才开启登录
        doc_password="yao123",   # 可选：与 doc_username 成对设置才开启登录
        custom_docs=[{"name": "更新日志", "file": "docs/changelog.md"}],
        aggregation=[{"name": "用户服务", "url": "http://user-svc/openapi.json"}],
        # 可选：在线调试需要跨源请求（OpenAPI servers / 手动 Base URL 指向其他源）时，
        # 精确放行目标源；仅接受 http(s) Origin，默认同源
        allowed_connect_origins=["https://api.example.com"],
    )

    # 仅当你想用自己 build 的前端时才传 frontend_dist（相对/绝对路径均可）：
    # YaoAPI(app, frontend_dist="frontend/dist")

路径契约：``{mount_path}/`` 为文档页面，``{mount_path}/assets/*`` 为静态资源，
``{mount_path}/{auth,openapi,config}.json`` 为内部数据接口；无末尾斜杠访问页面时重定向到带斜杠地址。
``openapi_url`` 参数只用于指明宿主应用自身 OpenAPI 文档的地址，与文档工具内部的
``{mount_path}/openapi.json`` 数据接口无关。


鉴权（可选）：``doc_username`` 与 ``doc_password`` **成对设置**才开启 HTTP Basic
鉴权；两者都未设置（``None`` 或空字符串）时文档完全公开（不提供默认用户名），
只设置其中一项会直接报错，不会静默关闭认证。启用后，前端会先显示登录页，凭证
正确后才加载文档数据接口（spec / config 受保护，SPA 本身公开以便渲染登录页）。
凭证用恒定时间比较，防时序侧信道；生产环境请务必前置 HTTPS。
"""

from __future__ import annotations

import json
import logging
from pathlib import Path
from typing import Any, Dict, List, Optional

from starlette.requests import Request
from starlette.responses import JSONResponse, RedirectResponse, Response
from starlette.routing import Mount
from starlette.staticfiles import StaticFiles

from .aggregate import fetch_remote_specs, merge_specs
from .auth import AuthRateLimiter, resolve_auth_enabled, verify
from .config import build_config
from .paths import (
    DEFAULT_MOUNT_PATH,
    conflicts_with,
    data_file_path,
    format_conflicts,
    internal_route_paths,
    is_under_mount,
    normalize_mount_path,
)
from .security import apply_to, normalize_allowed_connect_origins
from .spec import normalize_openapi


class UnsupportedAppError(TypeError):
    """宿主应用不是受支持的 FastAPI 应用。"""

    def __init__(self, app_type: str) -> None:
        self.app_type = app_type
        super().__init__(
            f"YaoAPI 仅支持 FastAPI 应用（含其子类），不支持纯 Starlette 或其他 ASGI 应用；收到 {app_type}"
        )


def validate_host_app(app: Any) -> None:
    """校验宿主应用类型；非 FastAPI 宿主在报错前不会被触碰或修改。"""
    from fastapi import FastAPI

    if isinstance(app, FastAPI):
        return
    app_type = f"{type(app).__module__}.{type(app).__qualname__}"
    raise UnsupportedAppError(app_type)


class _SecureStaticFiles(StaticFiles):
    """给 SPA 静态资源统一追加安全响应头（CSP 等，含实例级 connect-src 白名单）。"""

    def __init__(self, *args, allowed_connect_origins: Optional[List[str]] = None, **kwargs) -> None:
        super().__init__(*args, **kwargs)
        self._origins = allowed_connect_origins or []

    async def get_response(self, path: str, scope) -> "StaticFiles":  # type: ignore[name-defined]
        resp = await super().get_response(path, scope)
        apply_to(resp.headers, self._origins)
        return resp


class YaoAPI:
    def __init__(
        self,
        app: Any,
        mount_path: str = DEFAULT_MOUNT_PATH,
        frontend_dist: Optional[str] = None,
        title: Optional[str] = None,
        description: Optional[str] = None,
        version: Optional[str] = None,
        openapi_url: str = "/openapi.json",
        global_headers: Optional[List[Dict[str, Any]]] = None,
        group_order: Optional[List[str]] = None,
        doc_password: Optional[str] = None,
        custom_docs: Optional[List[Dict[str, Any]]] = None,
        aggregation: Optional[List[Dict[str, str]]] = None,
        doc_username: Optional[str] = None,
        auth_rate_limit: bool = True,
        max_auth_failures: int = 50,
        allowed_connect_origins: Optional[List[str]] = None,
    ) -> None:
        # 必须先校验宿主类型：纯 Starlette 等对象没有 add_api_route，否则会在注册阶段
        # 抛出难以理解的 AttributeError，并可能已在宿主应用上留下部分修改。
        validate_host_app(app)
        self.app = app
        # 规范化：允许有无末尾斜杠；非法或存在安全歧义的路径直接报错
        self.mount_path = normalize_mount_path(mount_path)
        self.openapi_url = openapi_url
        self.doc_password = doc_password
        self.doc_username = doc_username
        # 用户名与密码成对配置才启用；只设置一项直接报错，禁止静默关闭认证
        self.auth_enabled = resolve_auth_enabled(doc_username, doc_password)
        # 失败尝试限速（防爆破）：仅在鉴权开启且未显式关闭时启用
        self.rate_limiter = (
            AuthRateLimiter(max_failures=max_auth_failures)
            if (self.auth_enabled and auth_rate_limit)
            else None
        )
        self.title = title
        self.description = description
        self.version = version
        self.group_order = group_order
        self.global_headers = global_headers
        self.custom_docs = self._load_custom_docs(custom_docs or [])
        # 跨源调试白名单：仅接受明确的 http(s) Origin，加入文档页 CSP connect-src（默认同源）
        self.allowed_connect_origins = normalize_allowed_connect_origins(allowed_connect_origins)
        # 曾警告过的「被静态挂载覆盖的业务路由」集合（避免每次请求重复刷日志）
        self._warned_shadowed: set = set()

        # 解析前端构建产物目录
        dist = self._resolve_dist(frontend_dist)
        if not dist.exists():
            raise FileNotFoundError(
                f"前端构建产物不存在：{dist}。请先 `vite build`（相对 base ./，可挂载到任意路径），"
                "或显式传入 frontend_dist。"
            )
        self.dist = dist

        # 聚合：初始化时同步拉取远程 spec 并缓存；主 spec 每次请求时再取，
        # 避免用户在 YaoAPI 初始化之后才 include_router 导致接口缺失。
        self._remote_specs: List[Dict[str, Any]] = []
        self.aggregation_errors: List[str] = []
        if aggregation:
            self._remote_specs = fetch_remote_specs(aggregation)
            for r in self._remote_specs:
                if r.get("__yao_error__"):
                    self.aggregation_errors.append(r["__yao_error__"])

        # 先注册数据接口（精确路径），再挂载静态资源（前缀匹配），避免静态挂载覆盖数据接口
        self._register_routes()
        self._mount_ui(dist)

    # ------------------------------------------------------------------ #
    # 内部工具
    # ------------------------------------------------------------------ #
    def _resolve_dist(self, frontend_dist: Optional[str]) -> Path:
        if frontend_dist:
            p = Path(frontend_dist)
            if not p.is_absolute():
                p = Path.cwd() / p
            return p.resolve()
        # 默认：包内置 ui/dist（打包时把前端构建产物拷到这里）
        return (Path(__file__).parent / "ui" / "dist").resolve()

    def _load_custom_docs(self, docs: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
        """读取自定义文档 markdown（支持内联 markdown 或 file 路径）。"""
        out: List[Dict[str, Any]] = []
        for d in docs:
            item = dict(d)
            if "file" in item and "markdown" not in item:
                fp = Path(item["file"])
                if not fp.is_absolute():
                    fp = Path.cwd() / fp
                item["markdown"] = fp.read_text(encoding="utf-8") if fp.exists() else ""
            out.append(item)
        return out

    def _primary_spec(self) -> Dict[str, Any]:
        spec: Dict[str, Any]
        if hasattr(self.app, "openapi") and callable(self.app.openapi):
            try:
                spec = self.app.openapi()
            except Exception as exc:  # noqa: BLE001
                logging.getLogger("yao_api_plus").warning(
                    "app.openapi() 生成 spec 失败，将返回空 paths: %s", exc
                )
                spec = {"openapi": "3.1.0", "info": {}, "paths": {}}
        else:
            spec = {"openapi": "3.1.0", "info": {}, "paths": {}}

        # YaoAPI 显式传入的 title/description/version 优先级高于 FastAPI app.info
        info = spec.setdefault("info", {})
        if self.title:
            info["title"] = self.title
        if self.description:
            info["description"] = self.description
        if self.version:
            info["version"] = self.version
        if "title" not in info:
            info["title"] = self.title or "API"
        return spec

    def _get_spec(self) -> Dict[str, Any]:
        # 每次请求都重新生成主 spec，确保 include_router 在 YaoAPI 初始化之后也能被捕获
        primary = self._primary_spec()
        base = merge_specs(primary, self._remote_specs) if self._remote_specs else primary
        self._warn_shadowed_business_routes()
        # 内部数据接口已以 include_in_schema=False 注册（框架原生机制），此处仅按精确路径兜底剔除；
        # 不按前缀剔除，业务接口即使位于挂载路径之下也不会被静默删除
        return normalize_openapi(base, internal_paths=internal_route_paths(self.mount_path))

    def _warn_shadowed_business_routes(self) -> None:
        """YaoAPI 初始化之后才注册、且位于挂载路径之下的业务路由会被文档静态挂载覆盖而无法访问。

        初始化时的冲突检测覆盖不到这种情况，这里在生成 spec 时检测并记录警告（不删除其 Schema）。
        """
        shadowed = []
        internal = internal_route_paths(self.mount_path)
        for route in getattr(self.app, "routes", []) or []:
            path = getattr(route, "path", None)
            if not path or not is_under_mount(path, self.mount_path):
                continue
            # 跳过本工具自身注册的数据接口与静态挂载
            if path in internal or path == self.mount_path:
                continue
            shadowed.append(path)
        key = tuple(sorted(set(shadowed)))
        if key and key != tuple(self._warned_shadowed):
            self._warned_shadowed = set(key)
            logging.getLogger("yao_api_plus").warning(
                "以下业务路由位于文档挂载路径 %s 之下，已被文档静态挂载覆盖、无法访问：%s；"
                "请调整 mount_path 或业务路由（其 Schema 仍保留在文档中）",
                self.mount_path,
                ", ".join(key),
            )

    def _get_config(self, root_path: Optional[str] = None) -> Dict[str, Any]:
        return build_config(
            title=self.title,
            group_order=self.group_order,
            global_headers=self.global_headers,
            custom_docs=self.custom_docs,
            auth_enabled=self.auth_enabled,
            # 部署前缀取自 ASGI scope 的 root_path（uvicorn --root-path / FastAPI(root_path=...)），
            # 按当前请求获取，不读取客户端自定义头，也不从 URL 结构猜测
            root_path=root_path,
            openapi_url=self.openapi_url,
            allowed_connect_origins=self.allowed_connect_origins,
        )

    # ------------------------------------------------------------------ #
    # 路由
    # ------------------------------------------------------------------ #
    def _check_route_conflicts(self) -> None:
        """检测应用中已存在的、与挂载路径冲突的路由；冲突时明确报错而非静默覆盖。"""
        conflicts: List[str] = []
        for route in getattr(self.app, "routes", []) or []:
            path = getattr(route, "path", None)
            if not path:
                continue
            if conflicts_with(path, self.mount_path, container=isinstance(route, Mount)):
                conflicts.append(path)
        if conflicts:
            raise ValueError(format_conflicts(self.mount_path, conflicts))

    def _register_routes(self) -> None:
        self._check_route_conflicts()
        no_cache = {"Cache-Control": "no-store"}

        def _json(body, status_code: int = 200) -> JSONResponse:
            resp = JSONResponse(body, status_code=status_code, headers=no_cache)
            apply_to(resp.headers, self.allowed_connect_origins)  # 统一安全头（含实例级 CSP）
            return resp

        def _client_ip(req: Request) -> str:
            return req.client.host if req.client else "unknown"

        def auth_endpoint(request: Request):
            return _json({"required": self.auth_enabled, "type": "basic"})

        def _require_auth(req: Request) -> Optional[JSONResponse]:
            if not self.auth_enabled:
                return None
            # 先判断是否已被限速封禁，再校验凭证；封禁期间即使凭证正确也拒绝（防爆破）
            if self.rate_limiter is not None and self.rate_limiter.is_blocked(_client_ip(req)):
                resp = _json({"detail": "Too Many Requests"}, status_code=429)
                resp.headers["Retry-After"] = "60"
                return resp
            ok = verify(
                req.headers.get("Authorization"),
                self.doc_password,
                self.doc_username,
            )
            if ok:
                # 校验成功：清掉该 IP 的失败计数（不惩罚正常用户）
                if self.rate_limiter is not None:
                    self.rate_limiter.reset(_client_ip(req))
                return None
            # 校验失败：记录失败尝试；达到阈值的本次请求即 429（与 Flask / Django 适配器一致）
            if self.rate_limiter is not None:
                ip = _client_ip(req)
                self.rate_limiter.record_failure(ip)
                if self.rate_limiter.is_blocked(ip):
                    resp = _json({"detail": "Too Many Requests"}, status_code=429)
                    resp.headers["Retry-After"] = "60"
                    return resp
            # 前端自己渲染登录页，不带 WWW-Authenticate，避免浏览器弹原生框
            return _json({"detail": "Unauthorized"}, status_code=401)

        def openapi_endpoint(request: Request):
            forbidden = _require_auth(request)
            if forbidden is not None:
                return forbidden
            return _json(self._get_spec())

        def config_endpoint(request: Request):
            forbidden = _require_auth(request)
            if forbidden is not None:
                return forbidden
            return _json(self._get_config(root_path=request.scope.get("root_path", "")))

        def redirect_to_slash(request: Request) -> Response:
            """无末尾斜杠访问页面 → 带斜杠地址。使用**相对** Location（部署前缀 + 挂载路径 + 查询参数），
            不依赖请求的 scheme / Host，避免在 HTTPS 反向代理之后被重定向到内部 http 地址。"""
            location = f"{request.scope.get('root_path', '').rstrip('/')}{self.mount_path}/"
            if request.url.query:
                location += "?" + request.url.query
            resp = RedirectResponse(location, status_code=307)
            apply_to(resp.headers, self.allowed_connect_origins)
            return resp

        # 内部数据接口注册在挂载路径之下（精确路径，先于静态挂载注册）；
        # include_in_schema=False：只是 yao-api-plus 的内部契约，不混进 FastAPI 原生 /docs
        self.app.add_api_route(
            data_file_path(self.mount_path, "auth.json"), auth_endpoint, methods=["GET"], include_in_schema=False
        )
        self.app.add_api_route(
            data_file_path(self.mount_path, "openapi.json"),
            openapi_endpoint,
            methods=["GET"],
            include_in_schema=False,
        )
        self.app.add_api_route(
            data_file_path(self.mount_path, "config.json"),
            config_endpoint,
            methods=["GET"],
            include_in_schema=False,
        )
        # 无末尾斜杠的页面地址：显式相对重定向（先于静态挂载注册，优先于 StaticFiles 的绝对地址重定向）
        self.app.add_api_route(
            self.mount_path,
            redirect_to_slash,
            methods=["GET"],
            include_in_schema=False,
        )

    def _mount_ui(self, dist: Path) -> None:
        # 静态资源与 SPA 入口挂在 mount_path 下（无末尾斜杠访问由上方显式重定向路由处理）
        self.app.mount(
            self.mount_path,
            _SecureStaticFiles(directory=str(dist), html=True, allowed_connect_origins=self.allowed_connect_origins),
            name="yao_docs",
        )

    # ------------------------------------------------------------------ #
    # 便捷方法（供测试 / 调试）
    # ------------------------------------------------------------------ #
    def spec_json(self) -> str:
        return json.dumps(self._get_spec(), ensure_ascii=False, indent=2)

    def config_json(self) -> str:
        return json.dumps(self._get_config(), ensure_ascii=False, indent=2)
