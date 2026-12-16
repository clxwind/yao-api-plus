"""演示应用挂载路径回归测试。

背景：项目更名期间曾把 example/main.py 的 mount_path 误改为 /docs/yao-api-plus，
导致 `uvicorn example.main:app` 下 /docs/yao-api/ 404、/docs/yao-api-plus/ 白屏
（内置前端资源以 /docs/yao-api/ 为 base 构建）。本测试锁定契约：
默认挂载 /docs/yao-api/，数据接口 /yao-api/*，不存在 /docs/yao-api-plus 路由。
"""

import re
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

pytest.importorskip("example.main", reason="演示应用仅存在于仓库内")

import example.main as demo  # noqa: E402

import yao_api_plus  # noqa: E402

# 演示应用默认使用「已安装包」的内置前端产物（src 布局下位于 src/yao_api_plus/ui/dist），按包位置定位而非仓库相对路径
DIST = Path(yao_api_plus.__file__).resolve().parent / "ui" / "dist"


def test_demo_app_mounts_docs_at_contract_path():
    client = TestClient(demo.app)
    r = client.get("/docs/yao-api/")
    assert r.status_code == 200
    assert "text/html" in r.headers["content-type"]
    assert 'id="app"' in r.text
    # 页面品牌为 yao-api-plus，但资源前缀仍为契约路径 /docs/yao-api/
    assert "<title>yao-api-plus 文档</title>" in r.text
    assert "/docs/yao-api/assets/" in r.text
    assert "/docs/yao-api-plus/" not in r.text


def test_demo_app_serves_builtin_assets_referenced_by_index():
    client = TestClient(demo.app)
    index = (DIST / "index.html").read_text(encoding="utf-8")
    refs = re.findall(r'(?:src|href)="(/docs/yao-api/[^"]+)"', index)
    assert refs, "内置 index.html 未引用 /docs/yao-api/ 资源"
    for ref in refs:
        resp = client.get(ref)
        assert resp.status_code == 200, ref
        ct = resp.headers["content-type"].split(";")[0]
        allowed = {
            ".js": ("text/javascript", "application/javascript"),
            ".css": ("text/css",),
            ".svg": ("image/svg+xml",),
        }
        ext = "." + ref.rsplit(".", 1)[-1].lower()
        assert ext in allowed, f"未知的资源类型：{ref}"
        assert ct in allowed[ext], (ref, ct)


def test_demo_app_serves_favicon_under_mount_path_only():
    """站点图标：随 base 打包在挂载路径下，由 YaoAPI 静态服务提供；
    不注册 /favicon.ico 等根路径，避免覆盖业务应用自身的 favicon。"""
    client = TestClient(demo.app)
    index = (DIST / "index.html").read_text(encoding="utf-8")
    m = re.search(r'<link[^>]*rel="icon"[^>]*type="image/svg\+xml"[^>]*href="(/docs/yao-api/[^"]+\.svg)"', index)
    assert m, "内置 index.html 未声明 SVG 站点图标"
    resp = client.get(m.group(1))
    assert resp.status_code == 200
    assert resp.headers["content-type"].startswith("image/svg+xml")
    body = resp.text
    assert "<svg" in body and "#1677ff" in body
    # 图标不属于业务应用的根路径：/favicon.ico 不由 yao-api-plus 提供
    assert client.get("/favicon.ico").status_code == 404
    paths = {getattr(r, "path", "") for r in demo.app.routes}
    assert not any(p in ("/favicon.ico", "/favicon.svg") for p in paths)


def test_demo_app_data_endpoints_and_no_plus_routes():
    client = TestClient(demo.app)
    assert client.get("/yao-api/auth.json").status_code == 200
    assert client.get("/yao-api/openapi.json").status_code == 401  # 演示应用开启成对鉴权
    paths = {getattr(r, "path", "") for r in demo.app.routes}
    assert not any(p.startswith("/docs/yao-api-plus") for p in paths), sorted(
        p for p in paths if p.startswith("/docs")
    )


def test_demo_source_declares_contract_mount_path():
    """源码层面锁定：演示应用的 mount_path 必须与内置前端 base 一致。"""
    src = Path(demo.__file__).read_text(encoding="utf-8")
    m = re.search(r'mount_path="([^"]+)"', src)
    assert m and m.group(1) == "/docs/yao-api"
