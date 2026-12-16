"""部署前缀与业务 Base URL 支撑（Path-02B）。

- config.json 按当前请求下发 root_path（ASGI root_path / WSGI SCRIPT_NAME / Django script prefix）
  与 openapi_url；不读取客户端自定义头；
- 无末尾斜杠重定向使用相对 Location，保留部署前缀与查询参数，不依赖内部 scheme / Host；
- 聚合合并为远程 Path Item 标记来源（x-yao-api-source）并下沉远程全局 servers，
  供前端按所属 OpenAPI 文档来源解析相对服务器地址。
"""

import base64
from urllib.parse import urlparse

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from yao_api_plus import YaoAPI, YaoDjango, YaoFlask
from yao_api_plus.aggregate import SOURCE_KEY, merge_specs
from yao_api_plus.config import normalize_root_path

MOUNT = "/docs/yao-api-plus"


def _basic(password: str, user: str = "admin") -> str:
    return "Basic " + base64.b64encode(f"{user}:{password}".encode()).decode()


def _app():
    app = FastAPI(title="前缀测试")

    @app.get("/api/v1/users", tags=["用户"], summary="用户列表")
    def users():
        return []

    return app


# ---------------------------------------------------------------------- #
# FastAPI / ASGI：root_path 来自 scope
# ---------------------------------------------------------------------- #
def test_fastapi_config_reports_root_path_per_request():
    app = _app()
    YaoAPI(app, openapi_url="/openapi.json")
    # 根部署
    cfg = TestClient(app).get(f"{MOUNT}/config.json").json()
    assert cfg["root_path"] == "" and cfg["openapi_url"] == "/openapi.json"
    # 反向代理前缀（uvicorn --root-path / FastAPI(root_path=...)）
    resp2 = TestClient(app, root_path="/backend").get(f"/backend{MOUNT}/config.json")
    cfg2 = resp2.json()
    assert cfg2["root_path"] == "/backend"
    assert resp2.headers["Cache-Control"] == "no-store"  # 不同前缀之间不会互相缓存污染
    # 客户端自定义头不被信任
    cfg3 = TestClient(app).get(f"{MOUNT}/config.json", headers={"X-Forwarded-Prefix": "/evil"}).json()
    assert cfg3["root_path"] == ""


def test_fastapi_redirect_is_relative_and_keeps_prefix_and_query():
    app = _app()
    YaoAPI(app)
    r = TestClient(app, root_path="/backend").get(f"/backend{MOUNT}?a=1&b=2", follow_redirects=False)
    assert r.status_code == 307
    location = r.headers["location"]
    # 相对地址：不含 scheme / host，HTTPS 代理后不会被重定向到内部 http 地址
    assert not location.startswith(("http://", "https://"))
    assert urlparse(location).path == f"/backend{MOUNT}/"
    assert urlparse(location).query == "a=1&b=2"
    assert r.headers.get("X-Content-Type-Options") == "nosniff"
    # 跟随重定向后页面正常，静态资源与数据接口都在前缀之下
    client = TestClient(app, root_path="/backend")
    page = client.get(location)
    assert page.status_code == 200 and "./assets/" in page.text
    assert client.get(f"/backend{MOUNT}/openapi.json").status_code == 200
    # 宿主原生 OpenAPI 不受影响（不修改 servers）
    native = client.get("/backend/openapi.json").json()
    served = client.get(f"/backend{MOUNT}/openapi.json").json()
    assert native["paths"] and served["paths"] == native["paths"]
    # FastAPI 原生 /openapi.json 路由会在 root_path 下自行补充 servers=[{url: root_path}]；
    # 本工具不修改 schema（不补 servers），前端按 config.root_path 回退解析，结果一致
    assert "servers" not in served


def test_fastapi_redirect_route_is_not_reported_as_shadowed(caplog):
    """工具自身的无斜杠重定向路由位于挂载路径上，不应被覆盖告警逻辑误报为业务路由。"""
    import logging

    app = _app()
    YaoAPI(app)
    with caplog.at_level(logging.WARNING, logger="yao_api_plus"):
        assert TestClient(app).get(f"{MOUNT}/openapi.json").status_code == 200
    assert not [r for r in caplog.records if "已被文档静态挂载覆盖" in r.getMessage()]


# ---------------------------------------------------------------------- #
# Flask / WSGI：SCRIPT_NAME
# ---------------------------------------------------------------------- #
def _flask_app():
    try:
        from flask import Flask
    except ImportError:  # pragma: no cover
        pytest.skip("flask not installed")
    return Flask("prefix")


def test_flask_config_and_redirect_use_script_name():
    app = _flask_app()
    YaoFlask(app, spec={"openapi": "3.1.0", "info": {"title": "F"}, "paths": {"/x": {"get": {}}}}, openapi_url="/openapi.json")
    client = app.test_client()
    assert client.get(f"{MOUNT}/config.json").get_json()["root_path"] == ""
    prefixed = app.test_client()
    env = {"SCRIPT_NAME": "/backend"}
    cfg = prefixed.get(f"{MOUNT}/config.json", environ_overrides=env).get_json()
    assert cfg["root_path"] == "/backend" and cfg["openapi_url"] == "/openapi.json"
    r = prefixed.get(f"{MOUNT}?a=1", environ_overrides=env, follow_redirects=False)
    assert r.status_code == 308
    location = r.headers["Location"]
    assert not location.startswith(("http://", "https://"))
    assert urlparse(location).path == f"/backend{MOUNT}/" and urlparse(location).query == "a=1"


# ---------------------------------------------------------------------- #
# Django：script prefix（request.path 去掉 path_info）
# ---------------------------------------------------------------------- #
def test_django_config_and_redirect_use_script_prefix():
    try:
        import django  # noqa: F401
        from django.conf import settings
        from django.test import RequestFactory
    except ImportError:  # pragma: no cover
        pytest.skip("django not installed")
    if not settings.configured:
        settings.configure(DEBUG=True, DEFAULT_CHARSET="utf-8")
    yao = YaoDjango(spec={"openapi": "3.1.0", "info": {"title": "D"}, "paths": {"/x": {"get": {}}}}, openapi_url="/openapi.json")
    rf = RequestFactory()
    assert yao.config_view(rf.get(f"{MOUNT}/config.json")).content  # 根部署
    import json

    assert json.loads(yao.config_view(rf.get(f"{MOUNT}/config.json")).content)["root_path"] == ""
    req = rf.get(f"{MOUNT}/config.json", SCRIPT_NAME="/backend")
    assert json.loads(yao.config_view(req).content)["root_path"] == "/backend"
    redirect = yao.redirect_to_slash(rf.get(f"{MOUNT}?a=1", SCRIPT_NAME="/backend"))
    assert redirect.status_code == 302
    assert redirect["Location"] == f"/backend{MOUNT}/?a=1"
    assert not redirect["Location"].startswith(("http://", "https://"))


# ---------------------------------------------------------------------- #
# normalize_root_path / build_config
# ---------------------------------------------------------------------- #
@pytest.mark.parametrize(
    "raw,expected",
    [("backend", "/backend"), ("/backend/", "/backend"), ("/", ""), ("", ""), (None, ""), ("//x//", "/x")],
)
def test_normalize_root_path(raw, expected):
    assert normalize_root_path(raw) == expected


# ---------------------------------------------------------------------- #
# 聚合：来源标记与远程全局 servers 下沉
# ---------------------------------------------------------------------- #
def test_merge_specs_tags_source_and_sinks_remote_servers():
    primary = {"openapi": "3.1.0", "info": {"title": "P"}, "paths": {"/p": {"get": {}}}}
    remote = {
        "openapi": "3.1.0",
        "info": {"title": "R"},
        "servers": [{"url": "/v2"}],
        "paths": {
            "/r1": {"get": {}},  # 未声明 servers → 下沉远程全局 servers
            "/r2": {"servers": [{"url": "/own"}], "get": {}},  # 自行声明 → 保留
        },
        "__yao_source__": {"name": "用户服务", "url": "http://user-svc:8001/openapi.json"},
    }
    merged = merge_specs(primary, [remote])
    assert SOURCE_KEY not in merged["paths"]["/p"]  # 主文档不标记
    assert merged["paths"]["/r1"][SOURCE_KEY]["url"] == "http://user-svc:8001/openapi.json"
    assert merged["paths"]["/r1"]["servers"] == [{"url": "/v2"}]
    assert merged["paths"]["/r2"]["servers"] == [{"url": "/own"}]
    assert "servers" not in merged  # 不改动主文档的全局 servers
    # 主文档不被修改
    assert primary == {"openapi": "3.1.0", "info": {"title": "P"}, "paths": {"/p": {"get": {}}}}
