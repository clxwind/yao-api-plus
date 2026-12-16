"""文档认证配置规则（Path-02C）：成对启用、不完整配置直接报错。

覆盖 FastAPI / Flask / Django 的完整、未配置与仅配置一项场景；CLI 的启动前
校验在 tests/test_paths.py 中覆盖。
"""

import base64
import json

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from yao_api_plus import YaoAPI, YaoDjango, YaoFlask
from yao_api_plus.auth import resolve_auth_enabled

SPEC = {"openapi": "3.1.0", "info": {"title": "Auth"}, "paths": {"/x": {"get": {}}}}
MOUNT = "/docs/yao-api-plus"


def _basic(password: str, user: str = "admin") -> str:
    return "Basic " + base64.b64encode(f"{user}:{password}".encode()).decode()


def test_resolve_auth_enabled_only_accepts_both_or_neither():
    assert resolve_auth_enabled(None, None) is False
    assert resolve_auth_enabled("", "") is False
    assert resolve_auth_enabled(None, "") is False
    assert resolve_auth_enabled("admin", "secret") is True
    # 空白字符属于明确配置的内容，不能静默视为空值或改动密码
    assert resolve_auth_enabled(" ", " ") is True
    assert resolve_auth_enabled("admin", " ") is True
    for username, password in (("admin", None), (None, "secret"), ("admin", ""), ("", "secret")):
        with pytest.raises(ValueError, match="认证配置不完整"):
            resolve_auth_enabled(username, password)


@pytest.mark.parametrize(
    "username,password",
    [
        ("admin", None),
        (None, "super-secret-password"),
        ("admin", ""),
        ("", "super-secret-password"),
    ],
)
def test_all_adapters_reject_incomplete_auth_without_leaking_password(username, password):
    cases = [
        lambda: YaoAPI(FastAPI(), doc_username=username, doc_password=password),
        lambda: YaoFlask(None, spec=SPEC, auth_username=username, doc_password=password),
        lambda: YaoDjango(spec=SPEC, auth_username=username, doc_password=password),
    ]
    for make in cases:
        with pytest.raises(ValueError, match="认证配置不完整") as exc:
            make()
        assert "super-secret-password" not in str(exc.value)


@pytest.mark.parametrize("username,password", [(None, None), ("", ""), ("admin", "secret")])
def test_fastapi_auth_matrix(username, password):
    app = FastAPI()
    YaoAPI(app, doc_username=username, doc_password=password)
    client = TestClient(app)
    required = bool(username and password)
    assert client.get(f"{MOUNT}/auth.json").json()["required"] is required
    protected = client.get(f"{MOUNT}/openapi.json")
    if required:
        assert protected.status_code == 401
        ok = client.get(f"{MOUNT}/openapi.json", headers={"Authorization": _basic(password)})
        assert ok.status_code == 200
    else:
        assert protected.status_code == 200
        assert client.get(f"{MOUNT}/config.json").status_code == 200


@pytest.mark.parametrize("username,password", [(None, None), ("", ""), ("admin", "secret")])
def test_flask_auth_matrix(username, password):
    from flask import Flask

    app = Flask("auth-matrix")
    YaoFlask(app, spec=SPEC, auth_username=username, doc_password=password)
    client = app.test_client()
    required = bool(username and password)
    assert client.get(f"{MOUNT}/auth.json").get_json()["required"] is required
    protected = client.get(f"{MOUNT}/openapi.json")
    if required:
        assert protected.status_code == 401
        ok = client.get(f"{MOUNT}/openapi.json", headers={"Authorization": _basic(password)})
        assert ok.status_code == 200
    else:
        assert protected.status_code == 200
        assert client.get(f"{MOUNT}/config.json").status_code == 200


@pytest.mark.parametrize("username,password", [(None, None), ("", ""), ("admin", "secret")])
def test_django_auth_matrix(username, password):
    from django.conf import settings
    from django.http import HttpRequest

    if not settings.configured:
        settings.configure(DEBUG=True, DEFAULT_CHARSET="utf-8")
    yao = YaoDjango(spec=SPEC, auth_username=username, doc_password=password)
    required = bool(username and password)
    req = HttpRequest()
    req.META = {}
    assert json.loads(yao.auth_view(req).content)["required"] is required
    protected = yao.openapi_view(req)
    if required:
        assert protected.status_code == 401
        req = HttpRequest()
        req.META = {"HTTP_AUTHORIZATION": _basic(password)}
        assert yao.openapi_view(req).status_code == 200
    else:
        assert protected.status_code == 200
        assert yao.config_view(req).status_code == 200
