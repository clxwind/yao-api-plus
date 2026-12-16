"""路径契约测试：文档页面、静态资源与内部数据接口统一位于 mount_path 之下。

覆盖 FastAPI / Flask / Django / CLI：默认路径、自定义与多层路径、显式旧页面路径、
末尾斜杠规范化与重定向、非法路径报错、路由冲突检测、业务路由不被覆盖或误过滤、
鉴权与安全头保留、旧 /yao-api/* 不再默认占用、原生文档不受影响。
"""

import base64
import re
from pathlib import Path
from urllib.parse import urlparse

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

import yaodoc
from yaodoc import YaoDjango, YaoDoc, YaoFlask
from yaodoc import cli as cli_mod
from yaodoc.cli import build_parser
from yaodoc.cli import main as cli_main
from yaodoc.paths import DEFAULT_MOUNT_PATH, normalize_mount_path

DIST = Path(yaodoc.__file__).resolve().parent / "ui" / "dist"
INDEX_HTML = (DIST / "index.html").read_text(encoding="utf-8")
ASSET_REFS = re.findall(r'(?:src|href)="(\./assets/[^\"]+)"', INDEX_HTML)
DATA_FILES = ("auth.json", "openapi.json", "config.json")
LEGACY_MOUNT = "/docs/yao-api"  # 旧版页面路径（显式使用时页面可用，但内部接口走新体系)


def _basic(password: str, user: str = "admin") -> str:
    return "Basic " + base64.b64encode(f"{user}:{password}".encode()).decode()


def _asset_content_type(ref: str) -> str:
    ext = ref.rsplit(".", 1)[-1]
    return {"js": "text/javascript", "css": "text/css", "svg": "image/svg+xml"}[ext]


def _json(resp):
    """兼容 Starlette（json() 方法）与 Flask（json 属性）的测试响应。"""
    body = resp.json
    return body() if callable(body) else body


def _fastapi_app():
    app = FastAPI(title="路径契约测试服务")

    @app.get("/ping", tags=["健康检查"], summary="Ping")
    def ping():
        return {"ok": True}

    @app.get("/yao-api/legacy", tags=["业务"], summary="旧前缀下的业务接口")
    def legacy_business():
        return {"business": True}

    return app


def _assert_full_contract(client, mount: str):
    """页面、全部静态资源、favicon 与三个内部数据接口均位于 mount 下。"""
    r = client.get(f"{mount}/")
    assert r.status_code == 200, r.text
    assert "text/html" in r.headers["content-type"]
    assert 'id="app"' in r.text and "./assets/" in r.text
    for ref in ASSET_REFS:
        rr = client.get(f"{mount}/{ref[2:]}")
        assert rr.status_code == 200, ref
        assert rr.headers["content-type"].startswith(_asset_content_type(ref)), (ref, rr.headers["content-type"])
    for f in DATA_FILES:
        rr = client.get(f"{mount}/{f}")
        assert rr.status_code == 200, f
        assert "application/json" in rr.headers["content-type"]
        assert _json(rr) is not None


# ---------------------------------------------------------------------- #
# 默认 / 自定义 / 多层 / 旧页面路径
# ---------------------------------------------------------------------- #
def test_default_init_serves_everything_under_yaodoc():
    app = _fastapi_app()
    YaoDoc(app)
    client = TestClient(app)
    _assert_full_contract(client, DEFAULT_MOUNT_PATH)
    # 旧版独立数据接口前缀不再由库默认占用
    for f in DATA_FILES:
        assert client.get(f"/yao-api/{f}").status_code == 404, f
    # 旧 yao-api-plus 默认路径不提供自动兼容
    assert client.get("/docs/yao-api-plus/").status_code == 404
    # 内部接口：响应结构与鉴权语义保持不变
    assert client.get(f"{DEFAULT_MOUNT_PATH}/auth.json").json() == {"required": False, "type": "basic"}
    cfg = client.get(f"{DEFAULT_MOUNT_PATH}/config.json").json()
    assert cfg["auth_enabled"] is False and cfg["custom_docs"] == []
    spec = client.get(f"{DEFAULT_MOUNT_PATH}/openapi.json").json()
    assert "/ping" in spec["paths"] and spec["info"]["title"] == "路径契约测试服务"


@pytest.mark.parametrize("mount", ["/api-reference", "/internal/tools/docs", LEGACY_MOUNT])
def test_custom_mount_serves_page_assets_and_data(mount):
    app = _fastapi_app()
    YaoDoc(app, mount_path=mount)
    client = TestClient(app)
    _assert_full_contract(client, mount)
    # 默认路径不再存在
    assert client.get(f"{DEFAULT_MOUNT_PATH}/").status_code == 404
    # 旧数据接口不因使用旧页面路径而复活
    for f in DATA_FILES:
        assert client.get(f"/yao-api/{f}").status_code == 404, f


# ---------------------------------------------------------------------- #
# 末尾斜杠规范化与重定向
# ---------------------------------------------------------------------- #
def test_trailing_slash_is_normalized_and_equivalent():
    app = _fastapi_app()
    yao = YaoDoc(app, mount_path="/api-reference/")
    assert yao.mount_path == "/api-reference"
    client = TestClient(app)
    _assert_full_contract(client, "/api-reference")


def test_no_slash_page_redirects_with_query_preserved():
    app = _fastapi_app()
    YaoDoc(app, mount_path="/api-reference")
    client = TestClient(app)
    r = client.get("/api-reference?token=1&tab=2", follow_redirects=False)
    assert r.status_code in (301, 307, 308)
    target = urlparse(r.headers["location"])
    assert target.path == "/api-reference/"
    assert target.query == "token=1&tab=2"
    # 跟随重定向后得到页面
    assert client.get("/api-reference?token=1", follow_redirects=True).status_code == 200


def test_redirect_keeps_request_path_prefix():
    """通过 root_path 模拟反代前缀：重定向目标应保留完整请求路径，不丢前缀。"""
    app = _fastapi_app()
    YaoDoc(app, mount_path="/api-reference")
    client = TestClient(app, root_path="/svc")
    r = client.get("/svc/api-reference?a=1", follow_redirects=False)
    assert r.status_code in (301, 307, 308)
    assert "/svc/api-reference/" in r.headers["location"]
    assert "a=1" in r.headers["location"]


# ---------------------------------------------------------------------- #
# 非法挂载路径
# ---------------------------------------------------------------------- #
@pytest.mark.parametrize(
    "bad",
    [
        "/",
        "//",
        "///",
        "",
        "   ",
        None,
        5,
        "docs/yaodoc",  # 缺少前导 /
        "http://host/docs",  # 完整 URL
        "https://host/docs",
        "//host/docs",  # 协议相对 URL
        "/docs?x=1",  # 查询参数
        "/docs#frag",  # 片段
        "/docs//yao",  # 空段
        "/docs/./yao",  # . 段
        "/docs/../yao",  # .. 段
        "/docs /yao",  # 空白
        "/docs\\yao",  # 反斜杠
        "/docs\x00yao",  # 控制字符
        "/docs/%2Fyao",  # 百分号编码的斜杠
        "/docs/%2e%2e/yao",  # 百分号编码的路径穿越
        "/docs/yao%20plus",  # 百分号编码的空格
        "/docs/{name}",  # FastAPI / Starlette 动态路径参数语法
        "/docs/<path:name>",  # Flask / Django 动态路径参数语法
        "/文档",  # 非 ASCII（浏览器会百分号编码）
        "/docs:a",  # 非未保留字符
        "/docs/a|b",
        "/docs/a@b",
        "/docs/a!b",
    ],
)
def test_invalid_mount_paths_raise_clear_error(bad):
    with pytest.raises(ValueError, match="mount_path"):
        normalize_mount_path(bad)
    with pytest.raises(ValueError, match="mount_path"):
        YaoDoc(FastAPI(), mount_path=bad)
    with pytest.raises(ValueError, match="mount_path"):
        YaoFlask(_flask_app(), mount_path=bad)
    with pytest.raises(ValueError, match="mount_path"):
        YaoDjango(mount_path=bad)


def test_invalid_cli_mount_path_reports_error(capsys):
    with pytest.raises(ValueError, match="mount_path"):
        cli_main(["--app", "example.cli_demo:app", "--mount-path", "/"])


@pytest.mark.parametrize(
    "value,expected",
    [
        ("/yaodoc", "/yaodoc"),
        ("/yaodoc/", "/yaodoc"),  # 一个末尾斜杠
        ("/internal/tools/docs", "/internal/tools/docs"),
        ("/v1.2_docs~x/YAO_API", "/v1.2_docs~x/YAO_API"),  # 未保留字符：字母数字 - . _ ~
    ],
)
def test_valid_mount_paths_normalize(value, expected):
    assert normalize_mount_path(value) == expected


# ---------------------------------------------------------------------- #
# 路由冲突检测与业务路由保护
# ---------------------------------------------------------------------- #
def test_conflicting_existing_route_raises_instead_of_silent_override():
    app = FastAPI()

    @app.get("/yaodoc/boom")
    def boom():
        return {"boom": True}

    with pytest.raises(ValueError, match="冲突"):
        YaoDoc(app)
    # 自定义路径同理
    app2 = FastAPI()

    @app2.get("/api-reference")
    def taken():
        return {}

    with pytest.raises(ValueError, match="冲突"):
        YaoDoc(app2, mount_path="/api-reference")


def test_parent_mount_that_would_swallow_docs_raises():
    sub = FastAPI()

    @sub.get("/anything")
    def anything():
        return {"sub": True}

    app = FastAPI()
    app.mount("/docs", sub)
    with pytest.raises(ValueError, match="冲突"):
        YaoDoc(app, mount_path="/docs/yaodoc")
    # 不在父级之下的挂载不受影响
    YaoDoc(app, mount_path="/api-reference")
    assert TestClient(app).get("/api-reference/").status_code == 200


def test_exact_sibling_native_docs_route_is_not_a_conflict():
    """FastAPI 原生 /docs 是精确路由，不会吞掉 /yaodoc/…，不视为冲突。"""
    app = _fastapi_app()  # 自带 /docs、/redoc、/openapi.json
    YaoDoc(app)
    client = TestClient(app)
    assert client.get("/docs").status_code == 200
    assert client.get(f"{DEFAULT_MOUNT_PATH}/").status_code == 200


def test_business_routes_not_overridden_and_not_filtered():
    app = _fastapi_app()
    YaoDoc(app)
    client = TestClient(app)
    # 旧前缀下的业务接口仍然可用，且不会被内部路由过滤误删
    assert client.get("/yao-api/legacy").json() == {"business": True}
    spec = client.get(f"{DEFAULT_MOUNT_PATH}/openapi.json").json()
    assert "/yao-api/legacy" in spec["paths"]
    assert "/ping" in spec["paths"]
    assert not any(p.startswith(DEFAULT_MOUNT_PATH) for p in spec["paths"])
    # 宿主原生 OpenAPI / Swagger / ReDoc 不受影响
    assert client.get("/openapi.json").status_code == 200
    assert client.get("/redoc").status_code == 200


def test_business_route_under_mount_registered_after_init_is_kept_in_schema_and_warned(caplog):
    """初始化之后才注册、且位于挂载路径之下的业务路由：Schema 不得被静默删除；
    但它会被文档静态挂载覆盖而无法访问，须在生成 spec 时记录警告。"""
    import logging

    app = _fastapi_app()
    YaoDoc(app)

    @app.get("/yaodoc/late-business", tags=["业务"], summary="初始化后注册的业务接口")
    def late():
        return {"late": True}

    client = TestClient(app)
    # 运行时被静态挂载覆盖（初始化时的冲突检测覆盖不到）
    assert client.get("/yaodoc/late-business").status_code == 404
    # Schema 保留，且不按前缀误删；仅精确剔除三个内部数据接口
    with caplog.at_level(logging.WARNING, logger="yaodoc"):
        spec = client.get(f"{DEFAULT_MOUNT_PATH}/openapi.json").json()
    assert "/yaodoc/late-business" in spec["paths"]
    internal = {f"{DEFAULT_MOUNT_PATH}/{f}" for f in DATA_FILES}
    assert not (internal & set(spec["paths"]))
    warnings = [r for r in caplog.records if "已被文档静态挂载覆盖" in r.getMessage()]
    assert warnings and "/yaodoc/late-business" in warnings[0].getMessage()
    # 同一集合只警告一次
    with caplog.at_level(logging.WARNING, logger="yaodoc"):
        client.get(f"{DEFAULT_MOUNT_PATH}/openapi.json")
    assert len([r for r in caplog.records if "已被文档静态挂载覆盖" in r.getMessage()]) == 1


def test_flask_business_route_under_mount_registered_after_init_still_reachable():
    """Werkzeug 按规则特异性匹配：挂载路径下的精确业务规则优先于 <path:filename>，不被静态文件覆盖。"""
    spec = {"openapi": "3.1.0", "info": {"title": "F"}, "paths": {f"{DEFAULT_MOUNT_PATH}/openapi.json": {}, "/biz": {}}}
    app = _flask_app()
    YaoFlask(app, spec=spec)
    app.add_url_rule(f"{DEFAULT_MOUNT_PATH}/late", "late", view_func=lambda: {"late": True})
    c = app.test_client()
    assert c.get(f"{DEFAULT_MOUNT_PATH}/late").get_json() == {"late": True}
    # 调用方提供的 spec 仅精确剔除内部数据接口路径，/biz 等业务接口保留
    served = c.get(f"{DEFAULT_MOUNT_PATH}/openapi.json").get_json()
    assert "/biz" in served["paths"] and f"{DEFAULT_MOUNT_PATH}/openapi.json" not in served["paths"]


def test_custom_static_file_named_like_data_endpoint_is_shadowed_by_data_route():
    """数据接口先于静态挂载注册：即使自定义 dist 内含同名文件，也以数据接口为准。"""
    import shutil
    import tempfile

    app = _fastapi_app()
    with tempfile.TemporaryDirectory() as tmp:
        shutil.copytree(DIST, tmp, dirs_exist_ok=True)
        (Path(tmp) / "config.json").write_text('{"from": "static"}', encoding="utf-8")
        YaoDoc(app, frontend_dist=tmp)
        client = TestClient(app)
        body = client.get(f"{DEFAULT_MOUNT_PATH}/config.json").json()
        assert "from" not in body and "auth_enabled" in body  # 来自数据接口，而非静态文件


# ---------------------------------------------------------------------- #
# 鉴权与安全头保留
# ---------------------------------------------------------------------- #
def test_auth_rate_limit_and_security_headers_preserved_under_mount():
    app = _fastapi_app()
    YaoDoc(app, doc_username="admin", doc_password="yao123", max_auth_failures=2)
    client = TestClient(app)
    data = f"{DEFAULT_MOUNT_PATH}/openapi.json"
    assert client.get(data).status_code == 401
    assert client.get(data).status_code == 429  # 第二次失败达到阈值
    assert client.get(data, headers={"Authorization": _basic("yao123")}).status_code == 429

    # 另一实例：凭证正确时数据接口可用，且页面与数据接口的安全头保留
    app_ok = _fastapi_app()
    YaoDoc(app_ok, doc_username="admin", doc_password="yao123")
    client = TestClient(app_ok)
    page = client.get(f"{DEFAULT_MOUNT_PATH}/")
    assert page.headers.get("X-Content-Type-Options") == "nosniff"
    assert "Content-Security-Policy" in page.headers
    ok = client.get(f"{DEFAULT_MOUNT_PATH}/config.json", headers={"Authorization": _basic("yao123")})
    assert ok.status_code == 200 and ok.headers.get("Cache-Control") == "no-store"
    asset = client.get(f"{DEFAULT_MOUNT_PATH}/{ASSET_REFS[0][2:]}")
    assert asset.headers.get("X-Content-Type-Options") == "nosniff"


# ---------------------------------------------------------------------- #
# Flask
# ---------------------------------------------------------------------- #
def _flask_app():
    try:
        from flask import Flask
    except ImportError:  # pragma: no cover
        pytest.skip("flask not installed")
    app = Flask("contract")

    @app.route("/yao-api/legacy")
    def legacy():
        return {"business": True}

    return app


def test_flask_contract_matches_fastapi():
    app = _flask_app()
    YaoFlask(app, spec={"openapi": "3.1.0", "info": {"title": "F"}, "paths": {"/x": {"get": {}}}})
    c = app.test_client()
    _assert_full_contract(c, DEFAULT_MOUNT_PATH)
    assert c.get("/yao-api/auth.json").status_code == 404
    assert c.get("/yao-api/legacy").get_json() == {"business": True}
    # 无斜杠 → 重定向（Werkzeug strict_slashes），保留查询参数
    r = c.get("/yaodoc?a=1", follow_redirects=False)
    assert r.status_code in (301, 308)
    assert "/yaodoc/" in r.headers["Location"] and "a=1" in r.headers["Location"]
    # 自定义与多层路径
    for mount in ("/api-reference", "/internal/tools/docs"):
        app2 = _flask_app()
        YaoFlask(app2, mount_path=mount, spec={"openapi": "3.1.0", "info": {"title": "F"}, "paths": {}})
        _assert_full_contract(app2.test_client(), mount)
    # 鉴权语义保留
    app3 = _flask_app()
    YaoFlask(app3, auth_username="admin", doc_password="yao123", spec={"openapi": "3.1.0", "info": {}, "paths": {}})
    c3 = app3.test_client()
    assert c3.get(f"{DEFAULT_MOUNT_PATH}/openapi.json").status_code == 401
    assert c3.get(f"{DEFAULT_MOUNT_PATH}/openapi.json", headers={"Authorization": _basic("yao123")}).status_code == 200


def test_flask_conflict_detection():
    app = _flask_app()
    app.add_url_rule("/api-reference/existing", "existing", view_func=lambda: {})
    with pytest.raises(ValueError, match="冲突"):
        YaoFlask(app, mount_path="/api-reference", spec={})
    # 通配规则会吞掉挂载路径
    app2 = _flask_app()
    app2.add_url_rule("/<path:rest>", "catch_all", view_func=lambda rest: rest)
    with pytest.raises(ValueError, match="冲突"):
        YaoFlask(app2, spec={})


# ---------------------------------------------------------------------- #
# Django
# ---------------------------------------------------------------------- #
def _django_request(query: str = ""):
    from django.conf import settings
    from django.http import HttpRequest

    if not settings.configured:
        settings.configure(DEBUG=True, DEFAULT_CHARSET="utf-8")
    req = HttpRequest()
    req.META = {"QUERY_STRING": query} if query else {}
    return req


def test_django_contract_matches_fastapi():
    try:
        import django  # noqa: F401
    except ImportError:  # pragma: no cover
        pytest.skip("django not installed")
    spec = {"openapi": "3.1.0", "info": {"title": "D"}, "paths": {"/x": {"get": {}}}}
    yao = YaoDjango(spec=spec)
    patterns = yao.urlpatterns
    # 顺序：数据接口 → 无斜杠重定向 → 页面根 → 静态文件
    expected = [
        "yaodoc/auth.json",
        "yaodoc/openapi.json",
        "yaodoc/config.json",
        "yaodoc",
        "yaodoc/",
        "yaodoc/<path:filename>",
    ]
    assert [str(p.pattern) for p in patterns] == expected
    # 视图直接调用：数据接口与重定向
    assert yao.auth_view(_django_request()).content == b'{"required": false, "type": "basic"}'
    assert yao.openapi_view(_django_request()).status_code == 200
    assert yao.ui_view(_django_request(), filename="").status_code == 200
    redirect = yao.redirect_to_slash(_django_request("a=1&b=2"))
    assert redirect.status_code in (301, 302)
    assert redirect["Location"].endswith("/yaodoc/?a=1&b=2")
    # 自定义路径与规范化
    custom = YaoDjango(mount_path="/internal/tools/docs/", spec=spec)
    assert custom.mount_path == "/internal/tools/docs"
    assert [str(p.pattern) for p in custom.urlpatterns][:3] == [
        "internal/tools/docs/auth.json",
        "internal/tools/docs/openapi.json",
        "internal/tools/docs/config.json",
    ]
    # 鉴权语义保留
    secured = YaoDjango(spec=spec, auth_username="admin", doc_password="yao123")
    assert secured.openapi_view(_django_request()).status_code == 401
    from django.http import HttpRequest

    req = HttpRequest()
    req.META = {"HTTP_AUTHORIZATION": _basic("yao123")}
    assert secured.openapi_view(req).status_code == 200


# ---------------------------------------------------------------------- #
# CLI
# ---------------------------------------------------------------------- #
def test_cli_default_mount_and_normalized_url(monkeypatch, capsys):
    args = build_parser().parse_args(["--app", "example.cli_demo:app"])
    assert args.mount_path == DEFAULT_MOUNT_PATH
    assert "/yaodoc" in build_parser().format_help()

    import uvicorn

    seen = {}

    def fake_run(app, host, port):
        seen["app"] = app

    monkeypatch.setattr(uvicorn, "run", fake_run)
    cli_main(["--app", "example.cli_demo:app", "--mount-path", "/api-reference/", "--port", "8099"])
    out = capsys.readouterr().out
    assert "http://0.0.0.0:8099/api-reference/" in out
    assert "文档认证未开启" in out
    assert TestClient(seen["app"]).get("/api-reference/").status_code == 200


def test_cli_accepts_positional_app_and_rejects_ambiguous_or_missing():
    parser = build_parser()
    positional = parser.parse_args(["example.cli_demo:app"])
    assert positional.app == "example.cli_demo:app"
    assert positional.app_option is None
    flag = parser.parse_args(["--app", "example.cli_demo:app"])
    assert flag.app is None
    assert flag.app_option == "example.cli_demo:app"

    with pytest.raises(SystemExit):
        cli_main([])
    with pytest.raises(SystemExit):
        cli_main(["example.cli_demo:app", "--app", "example.cli_demo:app"])


def test_cli_parser_removes_reload_option():
    parser = build_parser()
    assert "--reload" not in parser.format_help()
    assert "FastAPI" in parser.format_help()
    with pytest.raises(SystemExit):
        parser.parse_args(["--app", "example.cli_demo:app", "--reload"])


def test_cli_incomplete_auth_fails_before_importing_app(monkeypatch):
    def unexpected_import(_import_str):
        raise AssertionError("认证参数应在导入应用前校验")

    monkeypatch.setattr(cli_mod, "_import_app", unexpected_import)
    with pytest.raises(SystemExit) as exc:
        cli_main(["--app", "whatever:app", "--doc-username", "admin"])
    assert "文档认证配置错误" in str(exc.value)
    assert "认证配置不完整" in str(exc.value)

    with pytest.raises(SystemExit) as exc:
        cli_main(["--app", "whatever:app", "--doc-password", "super-secret-password"])
    assert "文档认证配置错误" in str(exc.value)
    assert "super-secret-password" not in str(exc.value)


def test_cli_rejects_non_fastapi_app_with_clear_error(monkeypatch):
    from starlette.applications import Starlette

    starlette_app = Starlette()
    routes_before = list(starlette_app.routes)
    monkeypatch.setattr(cli_mod, "_import_app", lambda _import_str: starlette_app)
    with pytest.raises(SystemExit, match="仅支持 FastAPI 应用") as exc:
        cli_main(["--app", "unsupported:app"])
    message = str(exc.value)
    assert "Starlette" in message
    assert "直接初始化 YaoDoc" not in message
    assert starlette_app.routes == routes_before


def test_cli_accepts_fastapi_subclass_and_reports_auth_state(monkeypatch, capsys):
    class DemoFastAPI(FastAPI):
        pass

    app = DemoFastAPI()
    seen = {}

    def fake_run(app_obj, host, port):
        seen["app"] = app_obj

    import uvicorn

    monkeypatch.setattr(cli_mod, "_import_app", lambda _import_str: app)
    monkeypatch.setattr(uvicorn, "run", fake_run)
    cli_main(
        [
            "--app",
            "subclass:app",
            "--doc-username",
            "admin",
            "--doc-password",
            "secret",
        ]
    )
    out = capsys.readouterr().out
    assert "文档登录保护已开启" in out
    assert "密码保护" not in out
    # Windows GBK 控制台可编码所有启动输出（不再包含 emoji）
    out.encode("gbk")
    assert TestClient(seen["app"]).get(f"{DEFAULT_MOUNT_PATH}/").status_code == 200
