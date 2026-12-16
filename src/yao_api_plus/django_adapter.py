"""Django 适配器（基础可用版）。

Django 同样没有 ``app.openapi()``，由调用方通过 ``spec`` 或 ``openapi_url``
提供主 spec。本适配器提供视图与 URLConf，把 SPA 挂载到 ``mount_path``（默认
``/docs/yao-api-plus``），内部数据接口 ``{mount_path}/{auth,openapi,config}.json``
与页面、静态资源位于同一挂载路径下，并支持 Basic 文档密码。生产环境建议静态文件交由
WhiteNoise / nginx 托管，这里仅做开发/演示可用的简单文件服务。

用法（urls.py）：

    from yao_api_plus import YaoDjango
    yao = YaoDjango(spec=my_openapi_dict, auth_username="admin", doc_password="yao123")
    urlpatterns = [path("", include(yao.urlpatterns))]
    # 自定义挂载路径：YaoDjango(mount_path="/api-reference", spec=...)
"""

from __future__ import annotations

import hmac
from pathlib import Path
from typing import Any, Dict, List, Optional

from .aggregate import fetch_remote_specs, merge_specs
from .auth import AuthRateLimiter, parse_basic, resolve_auth_enabled
from .config import build_config
from .paths import DEFAULT_MOUNT_PATH, data_file_path, internal_route_paths, normalize_mount_path
from .security import apply_to, normalize_allowed_connect_origins
from .spec import normalize_openapi


class YaoDjango:
    def __init__(
        self,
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
        # spec 由调用方提供：仅精确剔除工具自身注册的数据接口路径，不按前缀剔除业务接口
        return normalize_openapi(primary, internal_paths=internal_route_paths(self.mount_path))

    # ------------------------------------------------------------------ #
    # Django 视图
    # ------------------------------------------------------------------ #
    def _require_auth(self, request):
        """先判断是否已被限速封禁，再校验凭证；封禁期间即使凭证正确也拒绝（防爆破）。"""
        if not self.auth_enabled:
            return None
        ip = request.META.get("REMOTE_ADDR", "unknown")
        if self.rate_limiter is not None and self.rate_limiter.is_blocked(ip):
            return self._too_many_requests()
        if not self._authorized(request):
            return self._challenge(request)
        return None

    def _too_many_requests(self):
        from django.http import JsonResponse

        resp = JsonResponse({"detail": "Too Many Requests"}, status=429)
        resp["Retry-After"] = "60"
        apply_to(resp.headers, self.allowed_connect_origins)
        return resp

    def _authorized(self, request) -> bool:
        if not self.auth_enabled:
            return True
        creds = parse_basic(request.META.get("HTTP_AUTHORIZATION"))
        if creds is None:
            return False
        ok = hmac.compare_digest(creds[0], self.auth_username or "") and hmac.compare_digest(
            creds[1], self.doc_password or ""
        )
        if ok and self.rate_limiter is not None:
            self.rate_limiter.reset(request.META.get("REMOTE_ADDR", "unknown"))
        return ok

    def _challenge(self, request=None):
        from django.http import JsonResponse

        # 失败尝试限速（防爆破）
        if self.rate_limiter is not None and request is not None:
            ip = request.META.get("REMOTE_ADDR", "unknown")
            self.rate_limiter.record_failure(ip)
            if self.rate_limiter.is_blocked(ip):
                return self._too_many_requests()
        # 前端自己渲染登录页，不带 WWW-Authenticate，避免浏览器弹原生框
        resp = JsonResponse({"detail": "Unauthorized"}, status=401)
        apply_to(resp.headers, self.allowed_connect_origins)
        return resp

    def auth_view(self, request):
        from django.http import JsonResponse

        resp = JsonResponse({"required": self.auth_enabled, "type": "basic"})
        apply_to(resp.headers, self.allowed_connect_origins)
        return resp

    def openapi_view(self, request):
        from django.http import JsonResponse

        forbidden = self._require_auth(request)
        if forbidden is not None:
            return forbidden
        resp = JsonResponse(self._spec, json_dumps_params={"ensure_ascii": False, "indent": 2})
        apply_to(resp.headers, self.allowed_connect_origins)
        resp.headers.setdefault("Cache-Control", "no-store")
        return resp

    def config_view(self, request):
        from django.http import JsonResponse

        forbidden = self._require_auth(request)
        if forbidden is not None:
            return forbidden
        cfg = build_config(
            title=self.title,
            group_order=self.group_order,
            global_headers=self.global_headers,
            custom_docs=self.custom_docs,
            auth_enabled=self.auth_enabled,
            # 部署前缀取自请求的脚本前缀（request.path 去掉 path_info），等价于 Django 的 script prefix
            root_path=self._script_prefix(request),
            openapi_url=self._openapi_url,
            allowed_connect_origins=self.allowed_connect_origins,
        )
        resp = JsonResponse(cfg, json_dumps_params={"ensure_ascii": False, "indent": 2})
        apply_to(resp.headers, self.allowed_connect_origins)
        resp.headers.setdefault("Cache-Control", "no-store")
        return resp

    @staticmethod
    def _script_prefix(request) -> str:
        """当前请求的部署前缀（SCRIPT_NAME），如 "/backend"；根部署返回 ""。"""
        path, path_info = request.path, request.path_info
        if path_info and path.endswith(path_info):
            return path[: len(path) - len(path_info)]
        from django.urls import get_script_prefix

        return get_script_prefix().rstrip("/")

    def redirect_to_slash(self, request):
        """无末尾斜杠访问页面时重定向到带斜杠地址，保留查询参数与脚本前缀（SCRIPT_NAME）。"""
        from django.http import HttpResponseRedirect

        query = request.META.get("QUERY_STRING", "")
        location = f"{self._script_prefix(request).rstrip('/')}{self.mount_path}/"
        if query:
            location += "?" + query
        return HttpResponseRedirect(location)

    def ui_view(self, request, filename: str = ""):
        from django.http import FileResponse, Http404

        filename = filename or "index.html"
        # 目录穿越防护：解析真实路径后必须仍位于 dist 目录内（拒绝 ../、绝对路径、符号链接逃逸）
        root = self.dist.resolve()
        target = (self.dist / filename).resolve()
        if target != root and root not in target.parents:
            raise Http404()
        if not (target.exists() and target.is_file()):
            target = root / "index.html"
        if not target.exists():
            raise Http404()
        resp = FileResponse(open(target, "rb"))  # noqa: SIM115 - FileResponse 负责关闭
        apply_to(resp.headers, self.allowed_connect_origins)
        resp.headers.setdefault("Cache-Control", "no-store")
        return resp

    # ------------------------------------------------------------------ #
    @property
    def urlpatterns(self):
        """按匹配顺序排列：数据接口（精确）→ 无斜杠重定向 → 页面 / 静态资源（前缀）。"""
        from django.urls import path

        mp = self.mount_path.lstrip("/")
        return [
            path(data_file_path(self.mount_path, "auth.json").lstrip("/"), self.auth_view, name="yao_docs_auth"),
            path(
                data_file_path(self.mount_path, "openapi.json").lstrip("/"),
                self.openapi_view,
                name="yao_docs_openapi",
            ),
            path(
                data_file_path(self.mount_path, "config.json").lstrip("/"),
                self.config_view,
                name="yao_docs_config",
            ),
            path(mp, self.redirect_to_slash, name="yao_docs_redirect"),
            path(f"{mp}/", self.ui_view, name="yao_ui_root"),
            path(f"{mp}/<path:filename>", self.ui_view, name="yao_ui"),
        ]
