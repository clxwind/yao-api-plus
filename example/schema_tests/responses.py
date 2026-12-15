"""测试 · 响应与状态码：各状态码、不同结构的响应、响应 Header、文本 / 二进制、多 Content-Type、无 Schema。

default / 2XX 等范围响应由 fixture（schema-features.openapi.json）覆盖。
"""

from typing import Annotated, Any

from fastapi import APIRouter, HTTPException, Path, Query, Response, status
from fastapi.responses import JSONResponse, PlainTextResponse
from pydantic import BaseModel, Field

TAG = "测试 · 响应与状态码"
DESCRIPTION = "200 / 201 / 204 / 400 / 401 / 403 / 404 / 409 / 422 / 500 / 503，多状态码不同结构，响应 Header，文本 / 二进制响应，多 Content-Type，无 Schema"
router = APIRouter(prefix="/schema-tests/responses", tags=[TAG])


class Item(BaseModel):
    id: int
    name: str


class CreatedItem(Item):
    created_at: str = Field(..., description="创建时间（仅 201 响应）")


class BusinessError(BaseModel):
    code: str = Field(..., description="业务错误码")
    message: str = Field(..., description="错误描述")


class AuthError(BaseModel):
    code: str = Field("AUTH_REQUIRED", description="认证错误码")
    login_url: str = Field(..., description="登录地址（仅 401 响应）")


class PermissionError(BaseModel):
    code: str = Field("FORBIDDEN", description="权限错误码")
    required_role: str = Field(..., description="所需角色（仅 403 响应）")


class NotFoundError(BaseModel):
    code: str = Field("NOT_FOUND", description="资源不存在错误码")
    resource: str = Field(..., description="资源类型（仅 404 响应）")


class ConflictError(BaseModel):
    code: str = Field("CONFLICT", description="冲突错误码")
    existing_id: int = Field(..., description="已存在的资源 ID（仅 409 响应）")


class ServerError(BaseModel):
    code: str = Field("INTERNAL", description="服务端错误码")
    trace_id: str = Field(..., description="追踪 ID（仅 5xx 响应）")


class ValidationError(BaseModel):
    field: str = Field(..., description="出错字段")
    reason: str = Field(..., description="校验失败原因")


# 各状态码的响应声明：每个状态码使用**不同的数据结构**
MULTI_STATUS_RESPONSES = {
    200: {"model": Item, "description": "成功（Item）"},
    201: {"model": CreatedItem, "description": "已创建（CreatedItem，多一个 created_at）"},
    204: {"description": "无内容（No Content）"},
    400: {"model": BusinessError, "description": "业务参数错误（BusinessError）"},
    401: {"model": AuthError, "description": "未认证（AuthError）"},
    403: {"model": PermissionError, "description": "无权限（PermissionError）"},
    404: {"model": NotFoundError, "description": "资源不存在（NotFoundError）"},
    409: {"model": ConflictError, "description": "数据冲突（ConflictError）"},
    422: {"model": ValidationError, "description": "参数校验错误（ValidationError，本接口自定义声明）"},
    500: {"model": ServerError, "description": "服务端异常（ServerError）"},
    503: {"model": ServerError, "description": "服务不可用（复用 ServerError）"},
}


@router.get("/status/{code}", summary="按路径参数返回对应状态码与不同结构", description=(
    "每个状态码使用独立 Schema：200 Item / 201 CreatedItem / 204 无响应体 / 400 BusinessError / "
    "401 AuthError / 403 PermissionError / 404 NotFoundError / 409 ConflictError / 422 ValidationError / 500、503 ServerError"
), responses=MULTI_STATUS_RESPONSES)
def status_demo(code: Annotated[int, Path(ge=200, le=503, description="要返回的状态码")]) -> Any:
    """直接以 JSONResponse 返回各状态码的**真实响应体**，与 responses 中声明的 Schema 一致（不套 detail 包装）。"""
    if code == 200:
        return Item(id=1, name="示例")
    if code == 201:
        return CreatedItem(id=2, name="新建", created_at="2026-05-01T00:00:00Z")
    if code == 204:
        return Response(status_code=status.HTTP_204_NO_CONTENT)
    if code == 400:
        return JSONResponse(status_code=400, content=BusinessError(code="BAD_REQUEST", message="参数不合法").model_dump())
    if code == 401:
        return JSONResponse(status_code=401, content=AuthError(login_url="/login").model_dump())
    if code == 403:
        return JSONResponse(status_code=403, content=PermissionError(required_role="admin").model_dump())
    if code == 404:
        return JSONResponse(status_code=404, content=NotFoundError(resource="item").model_dump())
    if code == 409:
        return JSONResponse(status_code=409, content=ConflictError(existing_id=42).model_dump())
    if code == 422:
        return JSONResponse(status_code=422, content=[ValidationError(field="code", reason="演示校验错误").model_dump()])
    if code in (500, 503):
        return JSONResponse(status_code=code, content=ServerError(trace_id="trace-0001").model_dump())
    raise HTTPException(400, detail={"code": "UNSUPPORTED", "message": f"不支持的状态码 {code}"})


@router.post("/created", summary="201 Created", status_code=status.HTTP_201_CREATED, response_model=CreatedItem)
def created(body: Item) -> CreatedItem:
    return CreatedItem(**body.model_dump(), created_at="2026-05-01T00:00:00Z")


@router.delete("/gone", summary="204 No Content", status_code=status.HTTP_204_NO_CONTENT, response_class=Response)
def gone() -> Response:
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/headers", summary="带响应 Header 的 200 响应", description="X-Request-Id / X-RateLimit-Remaining / X-Custom-Header 由 responses.headers 声明并在响应中真实返回", responses={
    200: {
        "description": "OK",
        "headers": {
            "X-Request-Id": {"schema": {"type": "string"}, "description": "请求追踪 ID"},
            "X-RateLimit-Remaining": {"schema": {"type": "integer"}, "description": "剩余配额"},
            "X-Custom-Header": {"schema": {"type": "string", "nullable": True}, "description": "自定义响应头（可空）"},
        },
    }
})
def headers(response: Response) -> Item:
    response.headers["X-Request-Id"] = "req-0001"
    response.headers["X-RateLimit-Remaining"] = "42"
    response.headers["X-Custom-Header"] = ""
    return Item(id=1, name="带响应头的响应")


@router.get("/text", summary="纯文本响应", response_class=PlainTextResponse, responses={200: {"description": "纯文本", "content": {"text/plain": {"schema": {"type": "string"}, "example": "hello"}}}})
def text() -> PlainTextResponse:
    return PlainTextResponse("hello from yao-api-plus")


@router.get("/binary", summary="二进制响应 / 文件下载", response_class=Response, responses={200: {"description": "二进制内容", "content": {"application/octet-stream": {"schema": {"type": "string", "format": "binary"}}}}})
def binary() -> Response:
    return Response(content=b"\x00\x01\x02yao", media_type="application/octet-stream", headers={"Content-Disposition": 'attachment; filename="sample.bin"'})


@router.get("/multi-content-type", summary="同一状态码支持多个响应 Content-Type", description="通过 format 查询参数选择 application/json 或 text/plain；文档中同时声明两种 content", responses={
    200: {
        "description": "成功",
        "content": {
            "application/json": {"schema": {"$ref": "#/components/schemas/Item"}},
            "text/plain": {"schema": {"type": "string"}},
        },
    }
})
def multi_content_type(format: Annotated[str, Query(description="json 或 text")] = "json") -> Response:
    if format == "text":
        return PlainTextResponse("id=1; name=示例")
    return Response(content='{"id":1,"name":"示例"}', media_type="application/json")


@router.get(
    "/no-schema",
    summary="响应 content 未声明类型（schema 为空对象）",
    response_model=None,
    description=(
        "FastAPI 对 JSON 路由总是注入 `content`，此处 schema 为空对象 `{}`（无类型约束）。"
        "文档应显示类型 `any`、提示无法生成示例，而**不推测**数据结构。"
        "完全无 `content` 的响应见 fixture（`default: {description}`）。"
    ),
    responses={200: {"description": "返回任意内容（schema 无类型约束）"}},
)
def no_schema() -> Any:
    return {"anything": ["goes", 1, True, None]}


@router.get("/empty-array", summary="空数组响应", response_model=list[str], description="类型为 string[]，实际返回 []")
def empty_array() -> list[str]:
    return []


@router.get("/empty-object", summary="空对象响应（无属性定义）", response_model=dict[str, Any], description="类型为 object(additionalProperties: true)，实际返回 {}")
def empty_object() -> dict[str, Any]:
    return {}


@router.get("/scalar", summary="单值响应", response_model=str, description="响应为单个字符串")
def scalar() -> str:
    return "single value"
