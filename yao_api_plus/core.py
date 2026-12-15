"""yao_api_plus 核心：把自研前端挂载到应用，并提供 spec / config / 鉴权。

典型用法（FastAPI）：

    from fastapi import FastAPI
    from yao_api_plus import YaoAPI

    app = FastAPI(title="订单服务")

    # 默认直接用包内置的前端（pip 安装时已随 wheel 打包进来），无需自己 build：
    YaoAPI(
        app,
        mount_path="/docs/yao-api",
        title="订单服务 API",
        description="订单、支付、用户相关接口文档",
        version="1.0.0",
        group_order=["订单", "支付", "用户"],
        doc_username="admin",    # 可选：与 doc_password 成对设置才开启登录
        doc_password="yao123",   # 可选：与 doc_username 成对设置才开启登录
        custom_docs=[{"name": "更新日志", "file": "docs/changelog.md"}],
        aggregation=[{"name": "用户服务", "url": "http://user-svc/openapi.json"}],
    )

    # 仅当你想用自己 build 的前端时才传 frontend_dist（相对/绝对路径均可）：
    # YaoAPI(app, frontend_dist="frontend/dist")


鉴权（可选）：``doc_username`` 与 ``doc_password`` **成对设置**才开启 HTTP Basic
鉴权；两者任一为空则文档完全公开（不提供默认用户名）。启用后，前端会先显示登录
页，凭证正确后才加载文档数据接口（spec / config 受保护，SPA 本身公开以便渲染
登录页）。凭证用恒定时间比较，防时序侧信道；生产环境请务必前置 HTTPS。
"""

from __future__ import annotations

import json
import logging
from pathlib import Path
from typing import Any, Dict, List, Optional

from starlette.requests import Request
from starlette.responses import JSONResponse
from starlette.staticfiles import StaticFiles

from .aggregate import fetch_remote_specs, merge_specs
from .auth import AuthRateLimiter, verify
from .config import build_config
from .security import apply_to
from .spec import normalize_openapi


class _SecureStaticFiles(StaticFiles):
    """给 SPA 静态资源统一追加安全响应头（CSP 等）。"""

    async def get_response(self, path: str, scope) -> "StaticFiles":  # type: ignore[name-defined]
        resp = await super().get_response(path, scope)
        apply_to(resp.headers)
        return resp


class YaoAPI:
    def __init__(
        self,
        app: Any,
        mount_path: str = "/docs/yao-api",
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
    ) -> None:
        self.app = app
        self.mount_path = mount_path.rstrip("/") or "/"
        self.openapi_url = openapi_url
        self.doc_password = doc_password
        self.doc_username = doc_username
        # 鉴权仅在用户名与密码都设置时启用；任一为空则公开
        self.auth_enabled = bool(doc_username and doc_password)
        if doc_password and not doc_username:
            logging.getLogger("yao_api_plus").warning(
                "doc_password 已设置但未设置 doc_username，文档鉴权未启用；"
                "请同时设置 doc_username 与 doc_password 才会开启登录。"
            )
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

        # 解析前端构建产物目录
        dist = self._resolve_dist(frontend_dist)
        if not dist.exists():
            raise FileNotFoundError(
                f"前端构建产物不存在：{dist}。请先 `vite build`（base={self.mount_path}/），"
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
        return normalize_openapi(base)

    def _get_config(self) -> Dict[str, Any]:
        return build_config(
            title=self.title,
            group_order=self.group_order,
            global_headers=self.global_headers,
            custom_docs=self.custom_docs,
            auth_enabled=self.auth_enabled,
        )

    # ------------------------------------------------------------------ #
    # 路由
    # ------------------------------------------------------------------ #
    def _register_routes(self) -> None:
        no_cache = {"Cache-Control": "no-store"}

        def _json(body, status_code: int = 200) -> JSONResponse:
            resp = JSONResponse(body, status_code=status_code, headers=no_cache)
            apply_to(resp.headers)  # 统一安全头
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
            if not self.auth_enabled:
                return None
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
            return _json(self._get_config())

        # 注册到应用根路径（前端按 /yao-api/* 绝对路径请求）
        # include_in_schema=False：这些只是 yao-api-plus 内部契约，不混进 FastAPI 原生 /docs
        self.app.add_api_route(
            "/yao-api/auth.json", auth_endpoint, methods=["GET"], include_in_schema=False
        )
        self.app.add_api_route(
            "/yao-api/openapi.json", openapi_endpoint, methods=["GET"], include_in_schema=False
        )
        self.app.add_api_route(
            "/yao-api/config.json", config_endpoint, methods=["GET"], include_in_schema=False
        )

    def _mount_ui(self, dist: Path) -> None:
        self.app.mount(
            self.mount_path,
            _SecureStaticFiles(directory=str(dist), html=True),
            name="yao_docs",
        )

    # ------------------------------------------------------------------ #
    # 便捷方法（供测试 / 调试）
    # ------------------------------------------------------------------ #
    def spec_json(self) -> str:
        return json.dumps(self._get_spec(), ensure_ascii=False, indent=2)

    def config_json(self) -> str:
        return json.dumps(self._get_config(), ensure_ascii=False, indent=2)
