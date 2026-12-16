"""请求安全补充（Path-02B-Fix）。

- allowed_connect_origins：仅接受明确的 http(s) Origin，去重规范化后加入文档页 CSP connect-src，
  三端适配器与 CLI 一致；默认同源不放宽；非法值明确报错；
- config.json 下发 allowed_connect_origins 供前端发送前提示；
- 聚合：同一 Path Item 来自多个来源时来源标记与 Operation 保持一致（整体替换，不出现错配）。
"""

import json
from urllib.parse import urlsplit

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from yao_api_plus import YaoAPI, YaoDjango, YaoFlask
from yao_api_plus.aggregate import SOURCE_KEY, merge_specs, sanitize_source_url
from yao_api_plus.cli import build_parser
from yao_api_plus.security import build_csp, normalize_allowed_connect_origins, normalize_origin

MOUNT = "/docs/yao-api-plus"


def _app():
    app = FastAPI(title="安全测试")

    @app.get("/ping")
    def ping():
        return {"ok": True}

    return app


@pytest.mark.parametrize(
    "raw,expected",
    [
        ("https://api.example.com", "https://api.example.com"),
        ("http://localhost:9000", "http://localhost:9000"),
        # 与浏览器 URL.origin 一致：省略默认端口，保留非默认端口与 IPv6 方括号
        ("HTTPS://API.Example.com:443/", "https://api.example.com"),
        ("http://h:80", "http://h"),
        ("http://h:8080", "http://h:8080"),
        ("https://[::1]:8443", "https://[::1]:8443"),
    ],
)
def test_normalize_origin_valid(raw, expected):
    assert normalize_origin(raw) == expected
    # 与浏览器 URL.origin 一致：结果中不出现默认端口后缀，主机为小写
    assert not expected.endswith(":443") and not expected.endswith(":80")
    parsed = urlsplit(expected)
    assert parsed.hostname == parsed.hostname.lower()


@pytest.mark.parametrize(
    "bad",
    [
        "*",
        "https://*.example.com",
        "https://example.com/api",
        "https://example.com?x=1",
        "https://example.com#f",
        "https://user:pass@example.com",
        "example.com",
        "ftp://example.com",
        "javascript:alert(1)",
        "https://a.com; script-src 'none'",
        "https://a.com,https://b.com",
        "https://a.com'https://b.com",
        "https ://a.com",
        "https://h:abc",
        "",
        None,
        42,
    ],
)
def test_normalize_origin_rejects_unsafe_values(bad):
    with pytest.raises(ValueError, match="allowed_connect_origins"):
        normalize_origin(bad)


def test_normalize_dedupes_and_keeps_order():
    assert normalize_allowed_connect_origins(["https://b.com", "https://a.com", "https://b.com/"]) == [
        "https://b.com",
        "https://a.com",
    ]
    assert normalize_allowed_connect_origins(None) == []


def test_build_csp_default_is_same_origin_only():
    csp = build_csp(None)
    assert "connect-src 'self'" in csp and "http://" not in csp and "https://" not in csp
    assert "script-src 'self' 'unsafe-inline'" in csp  # 其他指令不放宽
    relaxed = build_csp(["https://api.example.com"])
    assert "connect-src 'self' https://api.example.com" in relaxed
    assert relaxed.replace("connect-src 'self' https://api.example.com", "connect-src 'self'") == csp
    # 默认端口在 CSP 源表达式中同样被省略，与浏览器 origin 匹配
    assert "https://a.com" in build_csp(["https://a.com:443"]) and ":443" not in build_csp(["https://a.com:443"])


def test_fastapi_csp_and_config_reflect_allowed_origins():
    app = _app()
    YaoAPI(app, allowed_connect_origins=["https://api.example.com", "http://localhost:9000/"])
    client = TestClient(app)
    page = client.get(f"{MOUNT}/")
    csp = page.headers["content-security-policy"]
    assert "connect-src 'self' https://api.example.com http://localhost:9000" in csp
    assert "script-src 'self' 'unsafe-inline'" in csp
    data = client.get(f"{MOUNT}/openapi.json")
    assert "connect-src 'self' https://api.example.com" in data.headers["content-security-policy"]
    cfg = client.get(f"{MOUNT}/config.json").json()
    assert cfg["allowed_connect_origins"] == ["https://api.example.com", "http://localhost:9000"]
    # 无斜杠重定向也带同样的 CSP
    r = client.get(MOUNT, follow_redirects=False)
    assert "connect-src 'self' https://api.example.com" in r.headers["content-security-policy"]


def test_default_csp_unchanged_without_option():
    client = TestClient(_app_with_default())
    csp = client.get(f"{MOUNT}/").headers["content-security-policy"]
    assert csp.endswith("connect-src 'self'") and "connect-src 'self' http" not in csp
    assert client.get(f"{MOUNT}/config.json").json()["allowed_connect_origins"] == []


def _app_with_default():
    app = _app()
    YaoAPI(app)
    return app


def test_invalid_allowed_origins_raise_for_all_adapters():
    with pytest.raises(ValueError, match="allowed_connect_origins"):
        YaoAPI(_app(), allowed_connect_origins=["https://*.example.com"])
    try:
        from flask import Flask
    except ImportError:  # pragma: no cover
        pytest.skip("flask not installed")
    with pytest.raises(ValueError, match="allowed_connect_origins"):
        YaoFlask(Flask("x"), spec={}, allowed_connect_origins=["https://a.com/api"])
    with pytest.raises(ValueError, match="allowed_connect_origins"):
        YaoDjango(spec={}, allowed_connect_origins=["https://user:pw@a.com"])


def test_flask_and_django_csp_include_allowed_origins():
    from flask import Flask

    spec = {"openapi": "3.1.0", "info": {"title": "F"}, "paths": {}}
    app = Flask("csp")
    YaoFlask(app, spec=spec, allowed_connect_origins=["https://api.example.com"])
    c = app.test_client()
    assert "connect-src 'self' https://api.example.com" in c.get(f"{MOUNT}/").headers["Content-Security-Policy"]
    assert c.get(f"{MOUNT}/config.json").get_json()["allowed_connect_origins"] == ["https://api.example.com"]

    try:
        from django.conf import settings
        from django.http import HttpRequest
        from django.test import RequestFactory
    except ImportError:  # pragma: no cover
        pytest.skip("django not installed")
    if not settings.configured:
        settings.configure(DEBUG=True, DEFAULT_CHARSET="utf-8")
    yao = YaoDjango(spec=spec, allowed_connect_origins=["https://api.example.com"])
    rf = RequestFactory()
    page = yao.ui_view(rf.get(f"{MOUNT}/"))
    assert "connect-src 'self' https://api.example.com" in page["Content-Security-Policy"]
    assert json.loads(yao.config_view(rf.get(f"{MOUNT}/config.json")).content)["allowed_connect_origins"] == [
        "https://api.example.com"
    ]
    assert isinstance(HttpRequest, type)


def test_cli_allow_origin_repeatable():
    args = build_parser().parse_args(["--app", "m:app", "--allow-origin", "https://a.com", "--allow-origin", "http://b.com:9000"])
    assert args.allow_origin == ["https://a.com", "http://b.com:9000"]
    assert build_parser().parse_args(["--app", "m:app"]).allow_origin is None
    assert "--allow-origin" in build_parser().format_help()


def test_sanitize_source_url():
    assert sanitize_source_url("http://user:pw@h:8000/openapi.json?token=x#f") == "http://h:8000/openapi.json"
    assert sanitize_source_url("https://h") == "https://h"
    assert sanitize_source_url("http://[::1]:8000/x") == "http://[::1]:8000/x"
    assert sanitize_source_url("://bad") == "<invalid-url>"


def test_merge_same_path_from_two_sources_keeps_operation_and_source_consistent():
    primary = {"openapi": "3.1.0", "info": {"title": "P"}, "paths": {"/x": {"get": {"summary": "primary"}}}}
    a = {"paths": {"/x": {"get": {"summary": "from-a"}}}, "__yao_source__": {"name": "A", "url": "http://a/openapi.json"}, "servers": [{"url": "/a"}]}
    b = {"paths": {"/x": {"get": {"summary": "from-b"}}}, "__yao_source__": {"name": "B", "url": "http://b/openapi.json"}, "servers": [{"url": "/b"}]}
    merged = merge_specs(primary, [a, b])
    item = merged["paths"]["/x"]
    # 整体采用后者：Operation 与来源标记、servers 来自同一服务，不会出现 Operation 是 A 而服务器是 B
    assert item["get"]["summary"] == "from-b"
    assert item[SOURCE_KEY]["name"] == "B"
    assert item["servers"] == [{"url": "/b"}]
