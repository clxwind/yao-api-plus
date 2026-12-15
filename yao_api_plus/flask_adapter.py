"""Flask / WSGI 适配器。

Flask 没有 ``app.openapi()``，因此由调用方通过 ``spec``（OpenAPI 字典）或
``openapi_url``（拉取地址）提供主 spec。其余能力与 FastAPI 版一致：
挂载 SPA、``/yao-api/*`` 数据接口、Basic 文档密码鉴权、可选聚合。

用法：

    from flask import Flask
    from yao_api_plus import YaoFlask

    app = Flask(__name__)
    YaoFlask(app, frontend_dist="frontend/dist", spec=my_openapi_dict,
             doc_password="yao123")
"""

from __future__ import annotations

import hmac
import json
from pathlib import Path
from typing import Any, Dict, List, Optional

from flask import Blueprint, Response, request, send_from_directory

from .aggregate import fetch_remote_specs, merge_specs
from .auth import AuthRateLimiter, parse_basic
from .config import build_config
from .security import apply_to
from .spec import normalize_openapi


class YaoFlask:
    def __init__(
        self,
        flask_app: Any,
        mount_path: str = "/docs/yao-api",
        frontend_dist: Optional[str] = None,
        spec: Optional[Dict[str, Any]] = None,
        openapi_url: Optional[str] = None,
        title: Optional[str] = None,
        group_order: Optional[List[str]] = None,
        global_headers: Optional[List[Dict[str, Any]]] = None,
        doc_password: Optional[str] = None,
        custom_docs: Optional[List[Dict[str, Any]]] = None,
        aggregation: Optional[List[Dict[str, str]]] = None,
        auth_username: Optional[str] = None,
        auth_rate_limit: bool = True,
        max_auth_failures: int = 50,
    ) -> None:
        self.mount_path = mount_path.rstrip("/") or "/"
        self.doc_password = doc_password
        self.auth_username = auth_username
        # 鉴权仅在用户名与密码都设置时启用
        self.auth_enabled = bool(auth_username and doc_password)
        # 失败尝试限速（防爆破）
        self.rate_limiter = (
            AuthRateLimiter(max_failures=max_auth_failures)
            if (self.auth_enabled and auth_rate_limit)
            else None
        )
        self.title = title

        dist = self._resolve_dist(frontend_dist)
        if not dist.exists():
            raise FileNotFoundError(f"前端构建产物不存在：{dist}")
        self.dist = dist

        self.custom_docs = self._load_custom_docs(custom_docs or [])
        self._spec = self._build_spec(spec, openapi_url, aggregation)

        bp = Blueprint("yao_docs", __name__, url_prefix=None)

        @bp.route("/yao-api/auth.json")
        def auth_view():
            resp = Response(
                json.dumps({"required": self.auth_enabled, "type": "basic"}),
                mimetype="application/json",
            )
            apply_to(resp.headers)
            return resp

        @bp.route("/yao-api/openapi.json")
        def openapi_view():
            forbidden = self._require_auth()
            if forbidden is not None:
                return forbidden
            resp = Response(self._spec_json(), mimetype="application/json")
            apply_to(resp.headers)
            resp.headers.setdefault("Cache-Control", "no-store")
            return resp

        @bp.route("/yao-api/config.json")
        def config_view():
            forbidden = self._require_auth()
            if forbidden is not None:
                return forbidden
            resp = Response(self._config_json(), mimetype="application/json")
            apply_to(resp.headers)
            resp.headers.setdefault("Cache-Control", "no-store")
            return resp

        @bp.route(f"{self.mount_path}/")
        @bp.route(f"{self.mount_path}/<path:filename>")
        def ui_view(filename: str = ""):
            filename = filename or "index.html"
            target = self.dist / filename
            if target.exists() and target.is_file():
                resp = send_from_directory(str(self.dist), filename)
            else:
                # SPA 兜底：未知路径回退到 index.html
                resp = send_from_directory(str(self.dist), "index.html")
            apply_to(resp.headers)
            return resp

        flask_app.register_blueprint(bp)

    # ------------------------------------------------------------------ #
    def _resolve_dist(self, frontend_dist: Optional[str]) -> Path:
        if frontend_dist:
            p = Path(frontend_dist)
            if not p.is_absolute():
                p = Path.cwd() / p
            return p.resolve()
        return (Path(__file__).parent / "ui" / "dist").resolve()

    def _load_custom_docs(self, docs):
        out = []
        for d in docs:
            item = dict(d)
            if "file" in item and "markdown" not in item:
                fp = Path(item["file"])
                if not fp.is_absolute():
                    fp = Path.cwd() / fp
                item["markdown"] = fp.read_text(encoding="utf-8") if fp.exists() else ""
            out.append(item)
        return out

    def _build_spec(self, spec, openapi_url, aggregation):
        primary = spec
        if primary is None and openapi_url:
            try:
                import httpx

                primary = httpx.get(openapi_url, timeout=5.0).json()
            except Exception:
                primary = {"openapi": "3.1.0", "info": {"title": self.title or "API"}, "paths": {}}
        if primary is None:
            primary = {"openapi": "3.1.0", "info": {"title": self.title or "API"}, "paths": {}}
        if aggregation:
            remotes = fetch_remote_specs(aggregation)
            primary = merge_specs(primary, remotes)
        return normalize_openapi(primary)

    def _require_auth(self):
        """先判断是否已被限速封禁，再校验凭证；封禁期间即使凭证正确也拒绝（防爆破）。"""
        if not self.auth_enabled:
            return None
        ip = request.remote_addr or "unknown"
        if self.rate_limiter is not None and self.rate_limiter.is_blocked(ip):
            return self._too_many_requests()
        if not self._authorized():
            return self._challenge()
        return None

    def _authorized(self) -> bool:
        if not self.auth_enabled:
            return True
        creds = parse_basic(request.headers.get("Authorization"))
        if creds is None:
            return False
        ok = hmac.compare_digest(creds[0], self.auth_username or "") and hmac.compare_digest(
            creds[1], self.doc_password or ""
        )
        # 校验成功：清掉该 IP 的失败计数
        if ok and self.rate_limiter is not None:
            self.rate_limiter.reset(request.remote_addr or "unknown")
        return ok

    def _too_many_requests(self):
        resp = Response(
            json.dumps({"detail": "Too Many Requests"}),
            status=429,
            mimetype="application/json",
        )
        resp.headers["Retry-After"] = "60"
        apply_to(resp.headers)
        return resp

    def _challenge(self):
        # 失败尝试限速（防爆破）
        if self.rate_limiter is not None:
            ip = request.remote_addr or "unknown"
            self.rate_limiter.record_failure(ip)
            if self.rate_limiter.is_blocked(ip):
                return self._too_many_requests()
        # 前端自己渲染登录页，不带 WWW-Authenticate，避免浏览器弹原生框
        resp = Response(
            json.dumps({"detail": "Unauthorized"}),
            status=401,
            mimetype="application/json",
        )
        apply_to(resp.headers)
        return resp

    def _spec_json(self) -> str:
        return json.dumps(self._spec, ensure_ascii=False, indent=2)

    def _config_json(self) -> str:
        return json.dumps(
            build_config(
                title=self.title,
                group_order=None,
                global_headers=None,
                custom_docs=self.custom_docs,
                auth_enabled=self.auth_enabled,
            ),
            ensure_ascii=False,
            indent=2,
        )
