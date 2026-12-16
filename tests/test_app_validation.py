"""YaoAPI 宿主应用类型校验（Path-02C-Final）。

Python API 与 CLI 共用同一校验逻辑：只接受 FastAPI 及其子类；不支持的宿主
在注册路由或修改应用之前报错。
"""

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from starlette.applications import Starlette

from yao_api_plus import YaoAPI
from yao_api_plus.core import UnsupportedAppError, validate_host_app


def test_yaoapi_rejects_starlette_before_touching_app():
    app = Starlette()
    routes_before = list(app.routes)
    with pytest.raises(UnsupportedAppError, match="YaoAPI 仅支持 FastAPI 应用") as exc:
        YaoAPI(app)
    assert "starlette.applications.Starlette" in str(exc.value)
    assert "不支持纯 Starlette" in str(exc.value)
    assert app.routes == routes_before


def test_yaoapi_rejects_other_unsupported_apps():
    with pytest.raises(UnsupportedAppError, match="builtins.object"):
        YaoAPI(object())


def test_yaoapi_accepts_fastapi_subclass():
    class CustomFastAPI(FastAPI):
        pass

    app = CustomFastAPI()
    YaoAPI(app)
    assert TestClient(app).get("/docs/yao-api-plus/").status_code == 200


def test_cli_and_python_api_share_validation_logic():
    app = Starlette()
    with pytest.raises(UnsupportedAppError) as api_exc:
        validate_host_app(app)
    with pytest.raises(UnsupportedAppError) as direct_exc:
        YaoAPI(app)
    assert str(api_exc.value) == str(direct_exc.value)
