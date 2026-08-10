"""yao-api 核心模块单测（auth / spec / aggregate / config）。

不依赖 Flask/Django/FastAPI，纯函数级测试，可在任意 venv 直接 `python tests/test_units.py` 运行。

覆盖：
- auth：成对鉴权语义、恒定时间比较、错误用户/密码/缺头均拒、公开（空密码）放行
- spec：剥离内部 /yao-api/* 路由、3.1 可空类型归一、nullable 清除
- aggregate：merge_specs 合并 paths/components/tags、tag 去重、错误服务保留 tag；fetch_remote_specs 容错
- config：仅下发布尔标记、绝不出现明文密码、自定义文档 id 兜底
"""

import base64
import os
import sys

_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
for _p in (os.path.join(_ROOT, ".deps"), _ROOT):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from yao_api import auth as auth_mod
from yao_api import aggregate as agg_mod
from yao_api import config as cfg_mod
from yao_api import spec as spec_mod


# ---------------------------------------------------------------------- #
# auth
# ---------------------------------------------------------------------- #
def test_basic_credentials_roundtrip():
    header = auth_mod.basic_credentials("sekret", "admin")
    assert header.startswith("Basic ")
    assert auth_mod.parse_basic(header) == ("admin", "sekret")


def test_parse_basic_invalid():
    assert auth_mod.parse_basic(None) is None
    assert auth_mod.parse_basic("Bearer xxx") is None
    assert auth_mod.parse_basic("Basic not-base64!!") is None
    # 缺少冒号
    bad = "Basic " + base64.b64encode(b"nocolon").decode()
    assert auth_mod.parse_basic(bad) is None


def test_verify_paired_ok():
    header = auth_mod.basic_credentials("pw", "admin")
    assert auth_mod.verify(header, "pw", "admin") is True


def test_verify_wrong_password():
    header = auth_mod.basic_credentials("pw", "admin")
    assert auth_mod.verify(header, "wrong", "admin") is False


def test_verify_wrong_username():
    # 用户名不匹配也必须拒绝（成对鉴权，缺一不可）
    header = auth_mod.basic_credentials("pw", "admin")
    assert auth_mod.verify(header, "pw", "root") is False


def test_verify_missing_header():
    assert auth_mod.verify(None, "pw", "admin") is False
    assert auth_mod.verify("", "pw", "admin") is False


def test_verify_public_when_password_empty():
    # 仅当 password 为空（即未启用鉴权）时放行——核心层只在 both 非空时调用 verify
    assert auth_mod.verify(None, "", "admin") is True


# ---------------------------------------------------------------------- #
# spec
# ---------------------------------------------------------------------- #
def test_normalize_strips_internal_routes():
    spec = {
        "openapi": "3.1.0",
        "info": {"title": "T"},
        "paths": {
            "/yao-api/auth.json": {"get": {}},
            "/yao-api/openapi.json": {"get": {}},
            "/yao-api/config.json": {"get": {}},
            "/real": {"get": {}},
        },
    }
    out = spec_mod.normalize_openapi(spec)
    assert not any(k.startswith("/yao-api/") for k in out["paths"])
    assert "/real" in out["paths"]
    # 不污染入参
    assert "/yao-api/auth.json" in spec["paths"]


def test_normalize_collapses_nullable_type():
    spec = {
        "openapi": "3.1.0",
        "info": {"title": "T"},
        "paths": {
            "/x": {
                "get": {
                    "responses": {
                        "200": {
                            "description": "ok",
                            "content": {
                                "application/json": {
                                    "schema": {
                                        "type": ["string", "null"],
                                        "nullable": True,
                                    }
                                }
                            },
                        }
                    }
                }
            }
        },
    }
    out = spec_mod.normalize_openapi(spec)
    schema = out["paths"]["/x"]["get"]["responses"]["200"]["content"]["application/json"]["schema"]
    assert schema["type"] == "string"
    assert "nullable" not in schema


# ---------------------------------------------------------------------- #
# aggregate
# ---------------------------------------------------------------------- #
def test_merge_specs_combines():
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
    merged = agg_mod.merge_specs(primary, [other])
    assert "/a" in merged["paths"] and "/b" in merged["paths"]
    assert "A" in merged["components"]["schemas"] and "B" in merged["components"]["schemas"]
    assert {t["name"] for t in merged["tags"]} == {"A", "B"}
    # 不污染 primary
    assert "/b" not in primary["paths"]


def test_merge_specs_dedup_tags():
    primary = {"openapi": "3.1.0", "info": {}, "paths": {}, "tags": [{"name": "X"}]}
    others = [
        {"openapi": "3.1.0", "info": {}, "paths": {}, "tags": [{"name": "X"}, {"name": "Y"}]},
    ]
    merged = agg_mod.merge_specs(primary, others)
    names = [t["name"] for t in merged["tags"]]
    assert names == ["X", "Y"]


def test_merge_specs_keeps_error_service_tag():
    primary = {"openapi": "3.1.0", "info": {}, "paths": {}}
    errored = {"__yao_error__": "ConnectionError", "title": "user-svc", "paths": {}}
    merged = agg_mod.merge_specs(primary, [errored])
    assert merged["tags"][0]["name"] == "user-svc"
    assert "ConnectionError" in merged["tags"][0]["description"]


def test_fetch_remote_specs_tolerates_failure(monkeypatch=None):
    # 用假 client 替换 httpx.Client，验证「单个失败不影响其余」与错误标记
    class _Resp:
        def __init__(self, data, ok=True):
            self._data = data
            self._ok = ok

        def raise_for_status(self):
            if not self._ok:
                raise RuntimeError("http 500")

        def json(self):
            return self._data

    class _Client:
        def __init__(self, *a, **k):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

        def get(self, url):
            if url.endswith("fail"):
                raise RuntimeError("dns")
            return _Resp({"openapi": "3.1.0", "info": {"title": url}, "paths": {"/ok": {}}})

    # 兼容直跑（无 monkeypatch 参数）与 pytest（传入 monkeypatch fixture）
    target = monkeypatch if monkeypatch is not None else None
    import unittest.mock as mock

    if target is not None:
        target.setattr(agg_mod.httpx, "Client", _Client)
    else:
        mock.patch.object(agg_mod.httpx, "Client", _Client).start()

    specs = agg_mod.fetch_remote_specs(
        [{"name": "ok", "url": "http://a/openapi.json"}, {"name": "fail", "url": "http://a/fail"}]
    )
    assert specs[0]["info"]["title"] == "http://a/openapi.json"
    assert specs[1]["__yao_error__"] == "dns"


# ---------------------------------------------------------------------- #
# config
# ---------------------------------------------------------------------- #
def test_build_config_no_plaintext_password():
    cfg = cfg_mod.build_config(
        title="T",
        group_order=["订单"],
        global_headers=[{"name": "X"}],
        custom_docs=[],
        auth_enabled=True,
    )
    assert cfg["auth_enabled"] is True
    assert cfg["title"] == "T"
    assert "password" not in str(cfg).lower()
    assert "doc_password" not in cfg


def test_build_config_custom_docs_id_fallback():
    cfg = cfg_mod.build_config(
        title=None,
        group_order=None,
        global_headers=None,
        custom_docs=[{"name": "指南", "markdown": "# hi"}, {"markdown": "no name"}],
        auth_enabled=False,
    )
    docs = cfg["custom_docs"]
    assert docs[0]["id"] == "doc-0" and docs[0]["name"] == "指南"
    assert docs[1]["id"] == "doc-1" and docs[1]["name"] == "自定义文档 2"
    assert docs[1]["markdown"] == "no name"


# ---------------------------------------------------------------------- #
# auth rate limiter
# ---------------------------------------------------------------------- #
def test_rate_limiter_blocks_after_threshold():
    rl = auth_mod.AuthRateLimiter(max_failures=3, window_seconds=60)
    ip = "1.2.3.4"
    for _ in range(3):
        rl.record_failure(ip)
    assert rl.is_blocked(ip) is True
    # 未达阈值前不锁
    rl2 = auth_mod.AuthRateLimiter(max_failures=3, window_seconds=60)
    rl2.record_failure(ip)
    rl2.record_failure(ip)
    assert rl2.is_blocked(ip) is False


def test_rate_limiter_reset_clears():
    rl = auth_mod.AuthRateLimiter(max_failures=2, window_seconds=60)
    ip = "9.9.9.9"
    rl.record_failure(ip)
    rl.record_failure(ip)
    assert rl.is_blocked(ip) is True
    rl.reset(ip)
    assert rl.is_blocked(ip) is False


def test_rate_limiter_prunes_expired():
    rl = auth_mod.AuthRateLimiter(max_failures=2, window_seconds=1)
    ip = "5.5.5.5"
    rl.record_failure(ip)
    rl.record_failure(ip)
    assert rl.is_blocked(ip) is True
    # 超过窗口后旧记录过期，重置计数
    import time as _time

    _time.sleep(1.1)
    rl.record_failure(ip)  # 触发一次 prune
    assert rl.is_blocked(ip) is False


# ---------------------------------------------------------------------- #
# security headers
# ---------------------------------------------------------------------- #
def test_security_apply_to_sets_headers():
    class _H:
        def __init__(self):
            self.d = {}

        def setdefault(self, k, v):
            self.d.setdefault(k, v)

    h = _H()
    cfg_mod_security = __import__("yao_api.security", fromlist=["apply_to"])
    cfg_mod_security.apply_to(h)
    assert h.d.get("X-Content-Type-Options") == "nosniff"
    assert "Content-Security-Policy" in h.d
    assert "frame-ancestors 'none'" in h.d["Content-Security-Policy"]


def test_parse_aggregation():
    from yao_api import cli as cli_mod

    assert cli_mod.parse_aggregation(None) is None
    assert cli_mod.parse_aggregation([]) is None
    out = cli_mod.parse_aggregation(["用户服务=http://svc/openapi.json"])
    assert out == [{"name": "用户服务", "url": "http://svc/openapi.json"}]
    # 仅传 URL 时以 URL 作为名称
    out2 = cli_mod.parse_aggregation(["http://svc/openapi.json"])
    assert out2 == [{"name": "http://svc/openapi.json", "url": "http://svc/openapi.json"}]
    # 多条
    out3 = cli_mod.parse_aggregation(["A=http://a", "B=http://b"])
    assert len(out3) == 2


if __name__ == "__main__":
    import traceback

    fns = [v for k, v in sorted(globals().items()) if k.startswith("test_") and callable(v)]
    passed = failed = 0
    for fn in fns:
        try:
            if "monkeypatch" in __import__("inspect").signature(fn).parameters:
                # 直跑时给 monkeypatch 参数传 None
                fn(None)
            else:
                fn()
            print(f"PASS {fn.__name__}")
            passed += 1
        except Exception:
            print(f"FAIL {fn.__name__}")
            traceback.print_exc()
            failed += 1
    print(f"\n{passed} passed, {failed} failed")
    sys.exit(1 if failed else 0)
