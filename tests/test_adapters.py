"""Flask / Django 适配器冒烟测试。

Flask：用 test_client 走完整路由（含 before_request 鉴权）。
Django：直接调用视图函数（构造 HttpRequest），避免搭建完整 URLConf。
依赖缺失时对应用例跳过。
"""

import base64
import json
import os
import sys

_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
for _p in (os.path.join(_ROOT, ".deps"), _ROOT):
    if _p not in sys.path:
        sys.path.insert(0, _p)

DIST = None  # None → 自动使用包内置 yao_api/ui/dist（即便未自定义 build 也始终存在）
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
        from yao_api import YaoFlask
    except ImportError:
        print("SKIP test_flask_adapter (flask not installed)")
        return

    app = Flask(__name__)
    YaoFlask(app, frontend_dist=DIST, spec=SPEC, auth_username="admin", doc_password="yao123")
    c = app.test_client()

    assert c.get("/yao-api/auth.json").get_json()["required"] is True
    # 无凭证 → 401
    assert c.get("/yao-api/openapi.json").status_code == 401
    # 正确凭证 → 200
    r = c.get("/yao-api/openapi.json", headers={"Authorization": _basic("yao123")})
    assert r.status_code == 200
    assert r.get_json()["paths"] == {"/x": {"get": {}}}
    # SPA 挂载
    assert c.get("/docs/yao-api/").status_code == 200


def test_django_adapter_views():
    try:
        from django.conf import settings
        from django.http import HttpRequest
        from yao_api import YaoDjango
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

    # urlpatterns 数量
    assert len(yao.urlpatterns) == 5


if __name__ == "__main__":
    import traceback

    for fn in (test_flask_adapter, test_django_adapter_views):
        try:
            fn()
            print(f"PASS {fn.__name__}")
        except Exception:
            print(f"FAIL {fn.__name__}")
            traceback.print_exc()
