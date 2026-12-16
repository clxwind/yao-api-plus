"""Flask / Django 适配器冒烟测试。

Flask：用 test_client 走完整路由（含 before_request 鉴权）。
Django：直接调用视图函数（构造 HttpRequest），避免搭建完整 URLConf。
依赖缺失时对应用例跳过。
"""

import base64
import json
from pathlib import Path

import pytest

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


def _flask_instance(app, mount_path, *, title, username, password, group_order, global_headers, allowed_origins):
    from yao_api_plus import YaoFlask

    YaoFlask(
        app,
        mount_path=mount_path,
        spec={"openapi": "3.1.0", "info": {"title": title}, "paths": {"/x": {"get": {}}}},
        title=title,
        auth_username=username,
        doc_password=password,
        group_order=group_order,
        global_headers=global_headers,
        allowed_connect_origins=allowed_origins,
    )


@pytest.mark.parametrize("order", [("a", "b"), ("b", "a")])
def test_flask_multiple_instances_are_isolated(order):
    from flask import Flask, url_for

    from yao_api_plus.flask_adapter import _blueprint_name

    app = Flask(f"multi-{order[0]}")
    instances = {
        "a": {
            "mount": "/docs/a",
            "title": "文档 A",
            "username": "alice",
            "password": "secret-a",
            "group_order": ["订单", "用户"],
            "global_headers": [{"name": "X-A"}],
            "origin": "https://a.example",
        },
        "b": {
            "mount": "/docs/b",
            "title": "文档 B",
            "username": "bob",
            "password": "secret-b",
            "group_order": ["商品"],
            "global_headers": [],
            "origin": "https://b.example",
        },
    }
    for key in order:
        item = instances[key]
        _flask_instance(
            app,
            item["mount"],
            title=item["title"],
            username=item["username"],
            password=item["password"],
            group_order=item["group_order"],
            global_headers=item["global_headers"],
            allowed_origins=[item["origin"]],
        )

    client = app.test_client()
    for key, item in instances.items():
        mount, username, password = item["mount"], item["username"], item["password"]
        assert client.get(f"{mount}/auth.json").get_json()["required"] is True
        assert client.get(f"{mount}/openapi.json").status_code == 401
        # 另一实例的凭证不能访问本实例
        other = instances["b" if key == "a" else "a"]
        assert client.get(
            f"{mount}/openapi.json", headers={"Authorization": _basic(other["password"], other["username"])}
        ).status_code == 401

        headers = {"Authorization": _basic(password, username)}
        spec = client.get(f"{mount}/openapi.json", headers=headers).get_json()
        config = client.get(f"{mount}/config.json", headers=headers).get_json()
        assert spec["info"]["title"] == item["title"]
        assert config["title"] == item["title"]
        assert config["group_order"] == item["group_order"]
        assert config["global_headers"] == item["global_headers"]
        assert config["allowed_connect_origins"] == [item["origin"]]
        # 页面 CSP 使用本实例白名单
        csp = client.get(f"{mount}/").headers["Content-Security-Policy"]
        assert item["origin"] in csp
        assert other["origin"] not in csp

        blueprint_name = _blueprint_name(mount)
        assert blueprint_name in app.blueprints
        with app.test_request_context():
            assert url_for(f"{blueprint_name}.auth_view") == f"{mount}/auth.json"
            assert url_for(f"{blueprint_name}.openapi_view") == f"{mount}/openapi.json"

    names = [name for name in app.blueprints if name.startswith("yao_api_plus_docs_")]
    assert len(names) == 2 and "yao_docs" not in app.blueprints


def test_flask_blueprint_name_is_stable_and_avoids_path_variant_collisions():
    from flask import Flask

    from yao_api_plus import YaoFlask
    from yao_api_plus.flask_adapter import _blueprint_name

    def instance(mount):
        app = Flask(mount)
        YaoFlask(app, mount_path=mount, spec=SPEC)
        return app

    first = _blueprint_name("/a-b")
    assert first == _blueprint_name("/a-b")
    assert first != _blueprint_name("/a_b")
    suffix = first.removeprefix("yao_api_plus_docs_")
    assert len(suffix) == 64 and all(ch in "0123456789abcdef" for ch in suffix)
    a = instance("/a-b")
    b = instance("/a_b")
    c = instance("/a-b")
    assert first in a.blueprints and first in c.blueprints
    assert first not in b.blueprints


def test_flask_duplicate_mount_still_detected():
    from flask import Flask

    from yao_api_plus import YaoFlask

    app = Flask("duplicate")
    YaoFlask(app, mount_path="/dup", spec=SPEC)
    with pytest.raises(ValueError, match="冲突"):
        YaoFlask(app, mount_path="/dup", spec=SPEC)
    # 规范化后等价路径同样视为冲突
    with pytest.raises(ValueError, match="冲突"):
        YaoFlask(app, mount_path="/dup/", spec=SPEC)


@pytest.mark.parametrize("ours_first", [True, False])
def test_flask_coexists_with_legacy_yao_docs_blueprint(ours_first):
    """模拟原版 yao-api 的固定 Blueprint('yao_docs') 与默认 /docs/yao-api 页面。"""
    from flask import Blueprint, Flask

    from yao_api_plus import YaoFlask

    app = Flask("legacy-mixed")

    def mount_legacy():
        legacy = Blueprint("yao_docs", __name__)

        @legacy.route("/docs/yao-api/")
        def legacy_page():
            return "legacy docs"

        @legacy.route("/yao-api/auth.json")
        def legacy_auth():
            return {"required": False, "type": "basic"}

        app.register_blueprint(legacy)

    def mount_ours():
        YaoFlask(app, spec=SPEC)

    if ours_first:
        mount_ours()
        mount_legacy()
    else:
        mount_legacy()
        mount_ours()

    client = app.test_client()
    assert client.get("/docs/yao-api/").get_data(as_text=True) == "legacy docs"
    assert client.get("/yao-api/auth.json").get_json()["required"] is False
    assert client.get("/docs/yao-api-plus/").status_code == 200
    assert client.get("/docs/yao-api-plus/auth.json").get_json()["required"] is False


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
