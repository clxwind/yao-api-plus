"""演示应用挂载路径回归测试（路径契约 Path-01）。

背景：项目曾经历路径体系调整（固定 /docs/yao-api/ + /yao-api/*，再到统一的 /docs/yao-api-plus）。
本测试锁定当前契约：演示应用挂在 /docs/yao-api-plus/，页面引用的静态资源均为相对路径并能在
挂载路径下访问，内部数据接口位于同一挂载路径下，不再注册 /yao-api/* 路由，宿主原生文档不受影响。
"""

import base64
import json
import re
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

pytest.importorskip("example.main", reason="演示应用仅存在于仓库内")

import example.main as demo  # noqa: E402

import yao_api_plus  # noqa: E402

# 演示应用默认使用「已安装包」的内置前端产物（src 布局下位于 src/yao_api_plus/ui/dist），按包位置定位而非仓库相对路径
DIST = Path(yao_api_plus.__file__).resolve().parent / "ui" / "dist"
MOUNT = "/docs/yao-api-plus"


def _asset_refs(index_html: str) -> list:
    return re.findall(r'(?:src|href)="(\./assets/[^\"]+)"', index_html)


def test_demo_app_mounts_docs_at_contract_path():
    client = TestClient(demo.app)
    r = client.get(f"{MOUNT}/")
    assert r.status_code == 200
    assert "text/html" in r.headers["content-type"]
    assert 'id="app"' in r.text
    assert "<title>yao-api-plus 文档</title>" in r.text
    # 资源引用为相对路径（同一产物可挂任意路径），不存在旧的绝对前缀
    assert "./assets/" in r.text
    assert "/docs/yao-api/" not in r.text
    assert "/yao-api/" not in r.text


def test_demo_app_serves_builtin_assets_referenced_by_index():
    client = TestClient(demo.app)
    index = (DIST / "index.html").read_text(encoding="utf-8")
    refs = _asset_refs(index)
    assert len(refs) >= 3, "内置 index.html 未引用 ./assets/ 相对资源"
    for ref in refs:
        resp = client.get(f"{MOUNT}/{ref[2:]}")
        assert resp.status_code == 200, ref
        ct = resp.headers["content-type"].split(";")[0]
        ext = "." + ref.rsplit(".", 1)[-1].lower()
        allowed = {
            ".js": ("text/javascript", "application/javascript"),
            ".css": ("text/css",),
            ".svg": ("image/svg+xml",),
        }
        assert ext in allowed, f"未知的资源类型：{ref}"
        assert ct in allowed[ext], (ref, ct)


def test_demo_app_serves_favicon_under_mount_path_only():
    """站点图标：随挂载路径提供，由 YaoAPI 静态服务提供；不注册 /favicon.ico 等根路径。"""
    client = TestClient(demo.app)
    index = (DIST / "index.html").read_text(encoding="utf-8")
    m = re.search(r'<link[^>]*rel="icon"[^>]*type="image/svg\+xml"[^>]*href="(\./assets/[^"]+\.svg)"', index)
    assert m, "内置 index.html 未声明 SVG 站点图标"
    resp = client.get(f"{MOUNT}/{m.group(1)[2:]}")
    assert resp.status_code == 200
    assert resp.headers["content-type"].startswith("image/svg+xml")
    assert "<svg" in resp.text and "#1677ff" in resp.text
    assert client.get("/favicon.ico").status_code == 404
    paths = {getattr(r, "path", "") for r in demo.app.routes}
    assert not any(p in ("/favicon.ico", "/favicon.svg") for p in paths)


def test_demo_app_data_endpoints_under_mount_and_no_legacy_routes():
    client = TestClient(demo.app)
    assert client.get(f"{MOUNT}/auth.json").status_code == 200
    assert client.get(f"{MOUNT}/openapi.json").status_code == 401  # 演示应用开启成对鉴权
    # 旧版独立数据接口前缀不再由库默认占用
    for legacy in ("/yao-api/auth.json", "/yao-api/openapi.json", "/yao-api/config.json"):
        assert client.get(legacy).status_code == 404, legacy
    paths = {getattr(r, "path", "") for r in demo.app.routes}
    assert not any(p.startswith("/yao-api/") for p in paths), sorted(p for p in paths if "yao-api" in p)


def test_demo_app_native_docs_unaffected():
    """宿主 FastAPI 原生 /docs、/redoc、/openapi.json 不受文档工具影响。"""
    client = TestClient(demo.app)
    assert client.get("/docs").status_code == 200
    assert client.get("/redoc").status_code == 200
    native = client.get("/openapi.json")
    assert native.status_code == 200
    native_paths = native.json()["paths"]
    # 原生 spec 不混入文档工具的内部数据接口（include_in_schema=False）
    assert not any(p.startswith(MOUNT) for p in native_paths)


def test_demo_source_declares_contract_mount_path():
    """源码层面锁定：演示应用显式使用默认契约路径。"""
    src = Path(demo.__file__).read_text(encoding="utf-8")
    m = re.search(r'mount_path="([^"]+)"', src)
    assert m and m.group(1) == MOUNT


def test_demo_docs_config_preserves_example_settings():
    """普通示例与 Compose 都应保留原有认证、分组、全局 Header 与自定义文档。"""
    client = TestClient(demo.app)
    assert client.get(f"{MOUNT}/config.json").status_code == 401
    auth = {"Authorization": "Basic " + base64.b64encode(b"admin:yao123").decode()}
    config = client.get(f"{MOUNT}/config.json", headers=auth).json()
    assert config["auth_enabled"] is True
    assert config["group_order"][:11] == [
        "用户管理",
        "角色管理",
        "部门管理",
        "商品管理",
        "订单管理",
        "文件管理",
        "系统配置",
        "消息管理",
        "数据统计",
        "慢请求",
        "压力测试",
    ]
    assert config["global_headers"] == [{"name": "Authorization", "required": False, "example": "Bearer "}]
    assert config["custom_docs"][0]["name"] == "更新日志"
    spec = client.get(f"{MOUNT}/openapi.json", headers=auth).json()
    assert "/users" in spec["paths"]
    # 普通示例默认不聚合；/ping 仅存在于 Compose 注入的 user-svc 演示中
    assert "/ping" not in spec["paths"]
    source = Path(demo.__file__).read_text(encoding="utf-8")
    assert "YAO_API_PLUS_EXAMPLE_SKIP_DOCS" not in source


def test_demo_aggregation_env_format(monkeypatch):
    monkeypatch.delenv("YAO_API_PLUS_EXAMPLE_AGGREGATION", raising=False)
    assert demo._aggregation_from_env() is None

    configured = [{"name": "用户服务", "url": "http://user-svc:8001/openapi.json"}]
    monkeypatch.setenv("YAO_API_PLUS_EXAMPLE_AGGREGATION", json.dumps(configured, ensure_ascii=False))
    assert demo._aggregation_from_env() == configured

    monkeypatch.setenv("YAO_API_PLUS_EXAMPLE_AGGREGATION", "{}")
    with pytest.raises(ValueError, match="JSON 数组"):
        demo._aggregation_from_env()

    monkeypatch.setenv("YAO_API_PLUS_EXAMPLE_AGGREGATION", "{not-json")
    with pytest.raises(ValueError, match="合法的 JSON 数组"):
        demo._aggregation_from_env()
