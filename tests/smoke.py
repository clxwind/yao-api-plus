"""yao-api 服务层端到端冒烟测试。

运行：
    cd /e/workspace/yao-api
    PYTHONPATH=.deps:. python tests/smoke.py

覆盖：
- SPA 挂载（/docs/yao-api/ 返回 200）
- 鉴权状态接口（/yao-api/auth.json）
- 文档密码保护（无凭证 401，带 Basic 凭证 200）
- 配置下发（doc_password 仅下发布尔）
- 聚合逻辑（merge_specs 合并 paths/components/tags）
"""

import base64
import os
import sys

# 把本地依赖目录 (.deps，由 pip --target 生成) 注入 sys.path
# （managed python 会剥离 PYTHONPATH，故在脚本内注入）
_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
for _p in (os.path.join(_ROOT, ".deps"), _ROOT):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from fastapi import FastAPI
from fastapi.testclient import TestClient

from yao_api import YaoAPI
from yao_api.aggregate import merge_specs


def _make_app(doc_password=None, doc_username=None, frontend_dist=None, aggregation=None, max_auth_failures=50):
    app = FastAPI(title="冒烟测试服务")
    YaoAPI(
        app,
        mount_path="/docs/yao-api",
        frontend_dist=frontend_dist,
        title="冒烟 API",
        group_order=["订单", "用户"],
        global_headers=[{"name": "Authorization", "required": False}],
        doc_password=doc_password,
        doc_username=doc_username,
        max_auth_failures=max_auth_failures,
        custom_docs=[{"name": "指南", "markdown": "# hi"}],
        aggregation=aggregation,
    )
    return app


def _basic(password: str, user: str = "admin") -> str:
    return "Basic " + base64.b64encode(f"{user}:{password}".encode()).decode()


def test_mount_serves_spa():
    client = TestClient(_make_app())
    r = client.get("/docs/yao-api/")
    assert r.status_code == 200
    assert "text/html" in r.headers["content-type"]


def test_auth_status_public():
    client = TestClient(_make_app(doc_username="admin", doc_password="yao123"))
    r = client.get("/yao-api/auth.json")
    assert r.status_code == 200
    assert r.json()["required"] is True
    assert r.json()["type"] == "basic"


def test_openapi_requires_password():
    client = TestClient(_make_app(doc_username="admin", doc_password="yao123"))
    # 无凭证 → 401
    assert client.get("/yao-api/openapi.json").status_code == 401
    # 错误密码 → 401
    assert client.get("/yao-api/openapi.json", headers={"Authorization": _basic("wrong")}).status_code == 401
    # 正确密码 → 200
    r = client.get("/yao-api/openapi.json", headers={"Authorization": _basic("yao123")})
    assert r.status_code == 200
    assert "paths" in r.json()


def test_auth_rate_limit_returns_429():
    # 阈值=2：首次失败 401，第二次失败触发 429（验证限速已接入数据接口）
    client = TestClient(_make_app(doc_username="admin", doc_password="yao123", max_auth_failures=2))
    assert client.get("/yao-api/openapi.json").status_code == 401  # 记一次失败，未达阈值
    r = client.get("/yao-api/openapi.json")
    assert r.status_code == 429  # 第二次失败已达阈值
    assert r.headers.get("Retry-After") == "60"
    # 数据接口带基础安全头
    assert r.headers.get("X-Content-Type-Options") == "nosniff"


def test_spa_security_headers():
    client = TestClient(_make_app(doc_username="admin", doc_password="yao123"))
    r = client.get("/docs/yao-api/")
    assert r.status_code == 200
    assert r.headers.get("X-Content-Type-Options") == "nosniff"
    assert "Content-Security-Policy" in r.headers


def test_config_password_flag_only():
    client = TestClient(_make_app(doc_username="admin", doc_password="yao123"))
    r = client.get("/yao-api/config.json", headers={"Authorization": _basic("yao123")})
    assert r.status_code == 200
    cfg = r.json()
    # 仅下发 auth_enabled 布尔标记，绝不出现明文密码
    assert cfg["auth_enabled"] is True
    assert "yao123" not in str(cfg)
    assert cfg["custom_docs"][0]["name"] == "指南"
    assert cfg["custom_docs"][0]["markdown"] == "# hi"


def test_no_password_open():
    client = TestClient(_make_app(doc_password=None))
    assert client.get("/yao-api/auth.json").json()["required"] is False
    assert client.get("/yao-api/openapi.json").status_code == 200


def test_merge_specs():
    primary = {
        "openapi": "3.1.0",
        "info": {"title": "P"},
        "paths": {"/a": {"get": {}}},
        "components": {"schemas": {"A": {"type": "object"}}},
        "tags": [{"name": "A"}],
    }
    other = {
        "openapi": "3.1.0",
        "info": {"title": "O"},
        "paths": {"/b": {"post": {}}},
        "components": {"schemas": {"B": {"type": "object"}}},
        "tags": [{"name": "B"}],
    }
    merged = merge_specs(primary, [other])
    assert "/a" in merged["paths"] and "/b" in merged["paths"]
    assert "A" in merged["components"]["schemas"] and "B" in merged["components"]["schemas"]
    assert {t["name"] for t in merged["tags"]} == {"A", "B"}


def test_internal_routes_filtered_out():
    # yao-api 自身路由（/yao-api/auth.json 等）不应进入面向用户的 spec
    client = TestClient(_make_app(doc_username="admin", doc_password="yao123"))
    r = client.get("/yao-api/openapi.json", headers={"Authorization": _basic("yao123")})
    assert r.status_code == 200
    paths = r.json().get("paths", {})
    assert not any(k.startswith("/yao-api/") for k in paths), f"内部路由泄漏: {list(paths)}"


if __name__ == "__main__":
    # 允许直接 `python tests/smoke.py` 运行（无 pytest 时）
    import traceback

    fns = [v for k, v in sorted(globals().items()) if k.startswith("test_") and callable(v)]
    passed = failed = 0
    for fn in fns:
        try:
            fn()
            print(f"PASS {fn.__name__}")
            passed += 1
        except Exception:
            print(f"FAIL {fn.__name__}")
            traceback.print_exc()
            failed += 1
    print(f"\n{passed} passed, {failed} failed")
    sys.exit(1 if failed else 0)
