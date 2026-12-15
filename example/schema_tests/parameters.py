"""测试 · 参数来源：Path / Query / Header / Cookie 参数的各种组合。

FastAPI 可自然生成的参数案例在此覆盖；PathItem 级参数、Operation 覆盖、Parameter Object
引用等场景见 fixture（schema-features.openapi.json）。
"""
from __future__ import annotations

from enum import Enum
from typing import Annotated, Any

from fastapi import APIRouter, Body, Cookie, Header, Path, Query, Request
from pydantic import BaseModel, Field

TAG = "测试 · 参数来源"
DESCRIPTION = "无参数 / 单个与多个 Path / Query / Header / Cookie / 四类同时存在 / 参数 + 请求体 / 数组与枚举 Query / 别名与连字符 Header"
router = APIRouter(prefix="/schema-tests/params", tags=[TAG])


class SortOrder(str, Enum):
    asc = "asc"
    desc = "desc"


class Payload(BaseModel):
    title: str = Field(..., min_length=1, max_length=50, description="标题")
    done: bool = Field(False, description="是否完成")


@router.get("/none", summary="无任何请求参数", description="既无 Path/Query/Header/Cookie，也无请求体")
def no_params() -> dict:
    return {"ok": True}


@router.get("/path/single/{id}", summary="单个 Path 参数")
def single_path(id: int) -> dict:
    """`id` 为必填的 Path 参数（规范要求 path 参数必须 required）。"""
    return {"id": id}


@router.get("/path/multi/{tenant}/{user_id}", summary="多个 Path 参数", description="两个 Path 参数，不同类型与描述")
def multi_path(
    tenant: Annotated[str, Path(..., description="租户编码", min_length=2, max_length=16)],
    user_id: Annotated[int, Path(..., description="用户 ID", ge=1)],
) -> dict:
    return {"tenant": tenant, "user_id": user_id}


@router.get("/query", summary="Query 参数：可选、布尔、数组、枚举、默认值与约束")
def query_params(
    keyword: Annotated[str | None, Query(description="可选关键字")] = None,
    verbose: Annotated[bool, Query(description="布尔参数（?verbose=true）")] = False,
    tags: Annotated[list[str], Query(description="字符串数组（?tags=a&tags=b）")] = [],  # noqa: B006
    limit: Annotated[int, Query(ge=1, le=100, description="每页条数 1~100")] = 20,
    offset: Annotated[int, Query(ge=0)] = 0,
    sort: Annotated[SortOrder, Query(description="排序方向枚举")] = SortOrder.asc,
    ids: Annotated[list[int], Query(description="整数数组")] = [],  # noqa: B006
) -> dict:
    return {"keyword": keyword, "verbose": verbose, "tags": tags, "limit": limit, "offset": offset, "sort": sort, "ids": ids}


@router.get("/header", summary="Header 参数：别名与连字符", description="X-Request-Id / X-Tenant-Id 为连字符 Header；别名 tenant 为 X-Tenant-Id")
def header_params(
    x_request_id: Annotated[str | None, Header(alias="X-Request-Id", description="请求追踪 ID")] = None,
    tenant: Annotated[str, Header(alias="X-Tenant-Id", description="租户 ID（Python 名 tenant，Header 名 X-Tenant-Id）")] = "default",
    x_client_version: Annotated[str | None, Header(alias="X-Client-Version")] = None,
) -> dict:
    return {"request_id": x_request_id, "tenant": tenant, "client_version": x_client_version}


@router.get("/cookie", summary="Cookie 参数", description="session_id / theme / 可选 tracking")
def cookie_params(
    session_id: Annotated[str, Cookie(description="会话 ID Cookie")],
    theme: Annotated[str, Cookie(description="主题 Cookie")] = "light",
    tracking: Annotated[str | None, Cookie(description="可选追踪 Cookie")] = None,
) -> dict:
    return {"session_id": session_id, "theme": theme, "tracking": tracking}


@router.post("/all/{resource_id}", summary="Path + Query + Header + Cookie + 请求体同时存在")
def all_sources(
    resource_id: Annotated[int, Path(ge=1, description="资源 ID")],
    dry_run: Annotated[bool, Query(description="是否试运行")] = False,
    x_trace: Annotated[str | None, Header(alias="X-Trace", description="追踪 Header")] = None,
    session: Annotated[str | None, Cookie(description="会话 Cookie")] = None,
    payload: Payload = Body(..., description="JSON 请求体"),
) -> dict:
    return {"resource_id": resource_id, "dry_run": dry_run, "trace": x_trace, "session": session, "payload": payload.model_dump()}


@router.put("/query-with-body", summary="Query 参数与 JSON 请求体同时存在")
def query_with_body(
    confirm: Annotated[bool, Query(description="是否确认")] = True,
    payload: Payload = Body(...),
) -> dict:
    return {"confirm": confirm, "payload": payload.model_dump()}


@router.get("/defaults", summary="带默认值与约束的参数", description="字符串 / 整数 / 浮点 / 布尔 / 枚举默认值；minLength / ge / le 约束")
def defaults_and_constraints(
    name: Annotated[str, Query(min_length=2, max_length=8, description="2~8 个字符")] = "ab",
    count: Annotated[int, Query(ge=0, le=10)] = 5,
    ratio: Annotated[float, Query(ge=0.0, le=1.0, description="0.0 ~ 1.0")] = 0.5,
    enabled: Annotated[bool, Query()] = False,
    order: Annotated[SortOrder, Query()] = SortOrder.desc,
) -> dict:
    return {"name": name, "count": count, "ratio": ratio, "enabled": enabled, "order": order}


# ---------------------------------------------------------------------------
# 请求回显：验证调试区实际发送的 Path / Query / Header / Cookie / 表单 / JSON。
# 仅回显受控字段；Authorization 等敏感值只返回掩码，不暴露真实凭证。
# ---------------------------------------------------------------------------
_SENSITIVE = ("authorization", "proxy-authorization", "x-api-key", "api-key", "token", "x-auth-token", "cookie")
_SKIP_HEADERS = {"host", "connection", "content-length", "accept-encoding", "user-agent", "postman-token"}


def _mask(v: str) -> str:
    return v if len(v) <= 8 else f"{v[:4]}••••{v[-2:]}"


async def _echo(request: Request, path_params: dict[str, Any]) -> dict:
    import json

    headers = {
        k: (_mask(v) if k.lower() in _SENSITIVE else v)
        for k, v in request.headers.items()
        if k.lower() not in _SKIP_HEADERS
    }
    query = {
        k: (_mask(v) if any(s in k.lower() for s in ("token", "key", "password", "secret")) else v)
        for k, v in request.query_params.items()
    }
    ct = request.headers.get("content-type", "")
    body: Any
    if ct.startswith("application/json"):
        raw = await request.body()
        try:
            body = json.loads(raw) if raw else None
        except ValueError:
            body = {"_invalid_json": raw.decode("utf-8", errors="replace")[:200]}
    elif ct.startswith(("multipart/form-data", "application/x-www-form-urlencoded")):
        form = await request.form()
        body = {
            "fields": {k: str(v) for k, v in form.multi_items() if not hasattr(v, "filename")},
            "files": [
                {"field": k, "filename": v.filename, "size": v.size}
                for k, v in form.multi_items()
                if hasattr(v, "filename")
            ],
        }
    else:
        raw = await request.body()
        body = {"content_type": ct, "size": len(raw), "preview": raw[:64].decode("utf-8", errors="replace")}
    return {
        "method": request.method,
        "path": request.url.path,
        "path_params": path_params,
        "query": query,
        "headers": headers,
        "cookies": dict(request.cookies),
        "body": body,
    }


_ECHO_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"]
_ECHO_DESCRIPTION = (
    "回显服务端实际收到的 method / path / query / header / cookie / body，用于验证调试区发送行为。"
    "Authorization、X-API-Key 等敏感 Header 仅返回掩码（前 4 位 + •••• + 后 2 位）。"
)


async def echo(request: Request) -> dict:
    return await _echo(request, {})


async def echo_item(item_id: Annotated[str, Path(description="任意路径片段")], request: Request) -> dict:
    return await _echo(request, {"item_id": item_id})


# 每个方法单独注册并指定 operation_id（多方法共用函数名会触发 FastAPI 的重复 operationId 警告）
for _m in _ECHO_METHODS:
    router.add_api_route(
        "/echo",
        echo,
        methods=[_m],
        operation_id=f"echo_{_m.lower()}",
        summary=f"请求回显 {_m}（敏感 Header 掩码）",
        description=_ECHO_DESCRIPTION,
    )
    router.add_api_route(
        "/echo/{item_id}",
        echo_item,
        methods=[_m],
        operation_id=f"echo_item_{_m.lower()}",
        summary=f"带 Path 参数的请求回显 {_m}",
        description="同 /echo，并回显 path 参数 item_id（可校验未填写的占位符是否被阻止发送）。",
    )
