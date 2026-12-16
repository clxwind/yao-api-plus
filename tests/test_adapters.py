"""Flask / Django 适配器冒烟测试。

Flask：用 test_client 走完整路由（含 before_request 鉴权）。
Django：直接调用视图函数（构造 HttpRequest），避免搭建完整 URLConf。
依赖缺失时对应用例跳过。
"""

import base64
import json
from pathlib import Path

DIST = None  # None → 自动使用包内置 ui/dist（src/yao_api_plus/ui/dist，即便未自定义 build 也始终存在）
SPEC = {
    "openapi": "3.1.0",
    "info": {"title": "适配测试"},
    "paths": {"/x": {"get": {}}},
    "components": {"schemas": {"X": {"type": "object"}}},
    "tags": [{"name": "X"}],
}


def _basic(password: str, user: str = "admin") -> str:
    return "Basic " + base64.b64encode(f"{user}:{password}".encode()).decode()


def test_flask_adapter():
    try:
        from flask import Flask

        from yao_api_plus import YaoFlask
    except ImportError:
        print("SKIP test_flask_adapter (flask not installed)")
        return

    app = Flask(__name__)
    YaoFlask(app, frontend_dist=DIST, spec=SPEC, auth_username="admin", doc_password="yao123")
    c = app.test_client()

    assert c.get("/docs/yao-api-plus/auth.json").get_json()["required"] is True
    # 无凭证 → 401
    assert c.get("/docs/yao-api-plus/openapi.json").status_code == 401
    # 正确凭证 → 200
    r = c.get("/docs/yao-api-plus/openapi.json", headers={"Authorization": _basic("yao123")})
    assert r.status_code == 200
    assert r.get_json()["paths"] == {"/x": {"get": {}}}
    # SPA 挂载（页面、静态资源与数据接口统一位于挂载路径下）
    assert c.get("/docs/yao-api-plus/").status_code == 200
    # 数据接口不缓存
    r = c.get("/docs/yao-api-plus/openapi.json", headers={"Authorization": _basic("yao123")})
    assert r.headers.get("Cache-Control") == "no-store"


def test_django_adapter_views():
    try:
        from django.conf import settings
        from django.http import HttpRequest

        from yao_api_plus import YaoDjango
    except ImportError:
        print("SKIP test_django_adapter_views (django not installed)")
        return

    # HttpRequest 构造需要 Django settings 已配置
    if not settings.configured:
        settings.configure(DEBUG=True, DEFAULT_CHARSET="utf-8")

    yao = YaoDjango(frontend_dist=DIST, spec=SPEC, auth_username="admin", doc_password="yao123")

    # auth 视图（公开）
    req = HttpRequest()
    req.META = {}
    assert json.loads(yao.auth_view(req).content)["required"] is True

    # openapi 视图无凭证 → 401
    req = HttpRequest()
    req.META = {}
    assert yao.openapi_view(req).status_code == 401

    # openapi 视图带凭证 → 200
    req = HttpRequest()
    req.META = {"HTTP_AUTHORIZATION": _basic("yao123")}
    resp = yao.openapi_view(req)
    assert resp.status_code == 200
    assert json.loads(resp.content)["paths"] == {"/x": {"get": {}}}

    # config 视图带凭证 → 200，doc_password 仅布尔
    req = HttpRequest()
    req.META = {"HTTP_AUTHORIZATION": _basic("yao123")}
    cfg = json.loads(yao.config_view(req).content)
    assert cfg["auth_enabled"] is True

    # ui 视图 → 200
    req = HttpRequest()
    req.META = {}
    assert yao.ui_view(req, filename="").status_code == 200
    assert yao.ui_view(req, filename="").headers.get("Cache-Control") == "no-store"
    # 目录穿越：../ 与绝对路径均应 404（Django 适配器显式校验）
    from django.http import Http404

    outside = str(Path(__file__).resolve().parent.parent / "pyproject.toml")
    for bad in ("../pyproject.toml", "..%2F..%2Fpyproject.toml", outside):
        req = HttpRequest()
        req.META = {}
        try:
            resp = yao.ui_view(req, filename=bad)
            # 回退到 index.html 也只允许返回 dist 内文件：若返回 200，内容必须是 index.html
            if resp.status_code == 200:
                assert resp.getvalue().lstrip().startswith(b"<!doctype html"), bad
        except Http404:
            pass
    # 数据接口不缓存
    req = HttpRequest()
    req.META = {"HTTP_AUTHORIZATION": _basic("yao123")}
    assert yao.openapi_view(req).headers.get("Cache-Control") == "no-store"
    # 限速：封禁期间正确凭证也 429
    yao2 = YaoDjango(frontend_dist=DIST, spec=SPEC, auth_username="admin", doc_password="yao123", max_auth_failures=2)
    req = HttpRequest()
    req.META = {}
    assert yao2.openapi_view(req).status_code == 401
    assert yao2.openapi_view(req).status_code == 429  # 达到阈值后本次即封禁
    req = HttpRequest()
    req.META = {"HTTP_AUTHORIZATION": _basic("yao123")}
    assert yao2.openapi_view(req).status_code == 429

    # urlpatterns：3 个数据接口 + 无斜杠重定向 + 页面根 + 静态文件
    assert len(yao.urlpatterns) == 6


if __name__ == "__main__":
    import traceback

    for fn in (test_flask_adapter, test_django_adapter_views):
        try:
            fn()
            print(f"PASS {fn.__name__}")
        except Exception:
            print(f"FAIL {fn.__name__}")
            traceback.print_exc()
