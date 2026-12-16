"""Flask / WSGI 适配器。

Flask 没有 ``app.openapi()``，因此由调用方通过 ``spec``（OpenAPI 字典）或
``openapi_url``（拉取地址）提供主 spec。其余能力与 FastAPI 版一致：
挂载 SPA、内部数据接口、Basic 文档密码鉴权、可选聚合。

路径契约：页面 ``{mount_path}/``、静态资源 ``{mount_path}/assets/*`` 与内部数据接口
``{mount_path}/{auth,openapi,config}.json`` 统一位于同一挂载路径下；无末尾斜杠访问页面时
由 Werkzeug 重定向到带斜杠地址（保留查询参数与 SCRIPT_NAME 前缀）。

用法：

    from flask import Flask
    from yao_api_plus import YaoFlask

    app = Flask(__name__)
    YaoFlask(app, spec=my_openapi_dict, auth_username="admin", doc_password="yao123")
    # 自定义挂载路径：YaoFlask(app, mount_path="/api-reference", spec=...)
"""

from __future__ import annotations

import hashlib
import hmac
import json
from pathlib import Path
from typing import Any, Dict, List, Optional

from flask import Blueprint, Response, redirect, request, send_from_directory

from .aggregate import fetch_remote_specs, merge_specs
from .auth import AuthRateLimiter, parse_basic, resolve_auth_enabled
from .config import build_config
from .paths import (
    DEFAULT_MOUNT_PATH,
    conflicts_with,
    data_file_path,
    format_conflicts,
    internal_route_paths,
    normalize_mount_path,
)
from .security import apply_to, normalize_allowed_connect_origins
from .spec import normalize_openapi


def _blueprint_name(mount_path: str) -> str:
    """为文档实例生成稳定且带 yao-api-plus 命名空间的 Blueprint 名称。

    名称由规范化后的完整 mount_path 散列得到，避免把路径字符直接替换成下划线时
    发生碰撞（例如 ``/a-b`` 与 ``/a_b``）；同时不使用固定名称，使同一 Flask
    应用可以挂载多个文档实例，也能与原版 yao-api 的 ``yao_docs`` 共存。
    """
    digest = hashlib.sha256(mount_path.encode("utf-8")).hexdigest()
    return f"yao_api_plus_docs_{digest}"


class YaoFlask:
    def __init__(
        self,
        flask_app: Any,
        mount_path: str = DEFAULT_MOUNT_PATH,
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
        allowed_connect_origins: Optional[List[str]] = None,
    ) -> None:
        self.mount_path = normalize_mount_path(mount_path)
        # 跨源调试白名单：仅接受明确的 http(s) Origin，加入文档页 CSP connect-src（默认同源）
        self.allowed_connect_origins = normalize_allowed_connect_origins(allowed_connect_origins)
        self.doc_password = doc_password
        self.auth_username = auth_username
        # 用户名与密码成对配置才启用；只设置一项直接报错，禁止静默关闭认证
        self.auth_enabled = resolve_auth_enabled(auth_username, doc_password)
        # 失败尝试限速（防爆破）
        self.rate_limiter = (
            AuthRateLimiter(max_failures=max_auth_failures)
            if (self.auth_enabled and auth_rate_limit)
            else None
        )
        self.title = title
        self.group_order = group_order
        self.global_headers = global_headers

        dist = self._resolve_dist(frontend_dist)
        if not dist.exists():
            raise FileNotFoundError(f"前端构建产物不存在：{dist}")
        self.dist = dist

        self.custom_docs = self._load_custom_docs(custom_docs or [])
        self._spec = self._build_spec(spec, openapi_url, aggregation)
        # 宿主 OpenAPI 文档地址（仅用于前端解析相对 servers），随 config.json 下发
        self._openapi_url = openapi_url

        mp = self.mount_path
        self._check_route_conflicts(flask_app)
        # 每个挂载路径独立命名空间，支持同一应用多实例并与原版 yao-api 共存
        bp = Blueprint(_blueprint_name(mp), __name__, url_prefix=None)

        @bp.route(data_file_path(mp, "auth.json"))
        def auth_view():
            resp = Response(
                json.dumps({"required": self.auth_enabled, "type": "basic"}),
                mimetype="application/json",
            )
            apply_to(resp.headers, self.allowed_connect_origins)
            return resp

        @bp.route(data_file_path(mp, "openapi.json"))
        def openapi_view():
            forbidden = self._require_auth()
            if forbidden is not None:
                return forbidden
            resp = Response(self._spec_json(), mimetype="application/json")
            apply_to(resp.headers, self.allowed_connect_origins)
            resp.headers.setdefault("Cache-Control", "no-store")
            return resp

        @bp.route(data_file_path(mp, "config.json"))
        def config_view():
            forbidden = self._require_auth()
            if forbidden is not None:
                return forbidden
            resp = Response(self._config_json(), mimetype="application/json")
            apply_to(resp.headers, self.allowed_connect_origins)
            resp.headers.setdefault("Cache-Control", "no-store")
            return resp

        # 无末尾斜杠访问页面 → 带斜杠地址：相对 Location（SCRIPT_NAME 前缀 + 挂载路径 + 查询参数），
        # 不依赖请求 scheme / Host，避免 HTTPS 反向代理之后被重定向到内部 http 地址
        @bp.route(mp, methods=["GET"])
        def redirect_to_slash():
            location = f"{request.script_root.rstrip('/')}{mp}/"
            if request.query_string:
                location += "?" + request.query_string.decode("latin-1")
            resp = redirect(location, code=308)
            # 保持相对 Location，不由 Werkzeug 按内部环境补全为绝对地址
            resp.autocorrect_location_header = False
            apply_to(resp.headers, self.allowed_connect_origins)
            return resp

        # 页面与静态资源：精确的数据接口规则优先于 <path:filename>（Werkzeug 按规则特异性匹配）
        @bp.route(f"{mp}/")
        @bp.route(f"{mp}/<path:filename>")
        def ui_view(filename: str = ""):
            filename = filename or "index.html"
            target = self.dist / filename
            if target.exists() and target.is_file():
                resp = send_from_directory(str(self.dist), filename)
            else:
                # SPA 兜底：未知路径回退到 index.html
                resp = send_from_directory(str(self.dist), "index.html")
            apply_to(resp.headers, self.allowed_connect_origins)
            return resp

        flask_app.register_blueprint(bp)

    # ------------------------------------------------------------------ #
    def _check_route_conflicts(self, flask_app: Any) -> None:
        """注册前检查 url_map 中已有的冲突规则；冲突时明确报错而非静默覆盖。"""
        conflicts: List[str] = []
        for rule in flask_app.url_map.iter_rules():
            raw = rule.rule
            # 含转换器的规则可能吞掉挂载路径：以首个转换器之前的字面量作为前缀判断
            container = "<" in raw
            literal = raw.split("<", 1)[0]
            probe = literal if container else raw
            if container and not self.mount_path.startswith(literal):
                continue
            if conflicts_with(probe.rstrip("/"), self.mount_path, container=container):
                conflicts.append(raw)
        if conflicts:
            raise ValueError(format_conflicts(self.mount_path, conflicts))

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
        # spec 由调用方提供：仅精确剔除工具自身注册的数据接口路径，不按前缀剔除业务接口
        return normalize_openapi(primary, internal_paths=internal_route_paths(self.mount_path))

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
        apply_to(resp.headers, self.allowed_connect_origins)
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
        apply_to(resp.headers, self.allowed_connect_origins)
        return resp

    def _spec_json(self) -> str:
        return json.dumps(self._spec, ensure_ascii=False, indent=2)

    def _config_json(self) -> str:
        return json.dumps(
            build_config(
                title=self.title,
                group_order=self.group_order,
                global_headers=self.global_headers,
                custom_docs=self.custom_docs,
                auth_enabled=self.auth_enabled,
                # 部署前缀取自 WSGI SCRIPT_NAME（request.script_root），按当前请求获取（需在请求上下文内）
                root_path=request.script_root,
                openapi_url=self._openapi_url,
                allowed_connect_origins=self.allowed_connect_origins,
            ),
            ensure_ascii=False,
            indent=2,
        )
