"""测试 · 请求媒体类型：application/json、x-www-form-urlencoded、multipart 各类、octet-stream、text/plain、xml、多 Content-Type。

说明：octet-stream / text/plain / xml / 多 Content-Type 无法由 FastAPI 的声明式参数自然生成，
这里通过 openapi_extra 以合法 OpenAPI 补充 requestBody 描述；接口本身可正常调用。
"""
from __future__ import annotations

from typing import Annotated
from xml.etree import ElementTree as ET

from fastapi import APIRouter, File, Form, Request, UploadFile
from fastapi.responses import PlainTextResponse, Response
from pydantic import BaseModel, Field

TAG = "测试 · 请求媒体类型"
DESCRIPTION = "json / x-www-form-urlencoded / multipart（单文件、自定义字段名、混合字段、多文件、文件数组、可选文件）/ octet-stream / text/plain / xml / 多 Content-Type"
router = APIRouter(prefix="/schema-tests/media", tags=[TAG])


class JsonBody(BaseModel):
    name: str = Field(..., description="名称")
    value: int = Field(0, description="数值")


def _octet_request_body(description: str) -> dict:
    return {
        "requestBody": {
            "required": True,
            "description": description,
            "content": {"application/octet-stream": {"schema": {"type": "string", "format": "binary"}}},
        }
    }


# ---------------------------------------------------------------------------
# JSON / Form
# ---------------------------------------------------------------------------
@router.post("/json", summary="application/json 请求体", description="标准 JSON DTO")
async def json_body(body: JsonBody) -> JsonBody:
    return body


@router.post("/urlencoded", summary="application/x-www-form-urlencoded", description="表单字段：name / count / enabled，由 Form 声明自然生成")
async def urlencoded(
    name: Annotated[str, Form(min_length=1, max_length=32, description="名称")],
    count: Annotated[int, Form(ge=0, description="数量")] = 1,
    enabled: Annotated[bool, Form(description="是否启用")] = True,
    note: Annotated[str | None, Form(description="可选备注")] = None,
) -> dict:
    return {"name": name, "count": count, "enabled": enabled, "note": note}


# ---------------------------------------------------------------------------
# multipart
# ---------------------------------------------------------------------------
@router.post("/multipart/single", summary="multipart：单文件上传", description="标准字段名 file")
async def mp_single(file: Annotated[UploadFile, File(description="要上传的文件")]) -> dict:
    content = await file.read()
    return {"filename": file.filename, "size": len(content), "content_type": file.content_type}


@router.post("/multipart/custom-name", summary="multipart：自定义文件字段名", description="字段名为 attachment 而非 file")
async def mp_custom(attachment: Annotated[UploadFile, File(description="附件（字段名 attachment）")]) -> dict:
    content = await attachment.read()
    return {"filename": attachment.filename, "size": len(content)}


@router.post("/multipart/mixed", summary="multipart：文件与普通表单字段混合", description="file + category（文本）+ is_public（布尔）")
async def mp_mixed(
    file: Annotated[UploadFile, File(description="文件")],
    category: Annotated[str, Form(description="分类")],
    is_public: Annotated[bool, Form(description="是否公开")] = False,
) -> dict:
    content = await file.read()
    return {"filename": file.filename, "size": len(content), "category": category, "is_public": is_public}


@router.post("/multipart/multi-files", summary="multipart：多个独立文件字段", description="avatar 与 resume 为两个独立文件字段")
async def mp_multi(
    avatar: Annotated[UploadFile, File(description="头像图片")],
    resume: Annotated[UploadFile, File(description="简历文件")],
) -> dict:
    a = await avatar.read()
    r = await resume.read()
    return {"avatar": avatar.filename, "avatar_size": len(a), "resume": resume.filename, "resume_size": len(r)}


@router.post("/multipart/file-list", summary="multipart：文件数组", description="字段名 files，可同时上传多个文件")
async def mp_list(files: Annotated[list[UploadFile], File(description="文件列表")]) -> dict:
    out = []
    for f in files:
        c = await f.read()
        out.append({"filename": f.filename, "size": len(c)})
    return {"count": len(out), "files": out}


@router.post("/multipart/optional", summary="multipart：可选文件字段", description="file 可不传（可选）；caption 必填")
async def mp_optional(
    caption: Annotated[str, Form(description="说明文字（必填）")],
    file: Annotated[UploadFile | None, File(description="可选文件")] = None,
) -> dict:
    if file is None:
        return {"caption": caption, "file": None}
    c = await file.read()
    return {"caption": caption, "file": {"filename": file.filename, "size": len(c)}}


# ---------------------------------------------------------------------------
# 原始请求体（openapi_extra 补充合法 OpenAPI 描述）
# ---------------------------------------------------------------------------
@router.post(
    "/octet-stream",
    summary="application/octet-stream 二进制上传",
    description="请求体整体为原始字节（非 multipart）；以 openapi_extra 声明 requestBody",
    openapi_extra=_octet_request_body("原始二进制内容"),
)
async def octet_stream(request: Request) -> dict:
    body = await request.body()
    return {"size": len(body), "content_type": request.headers.get("content-type")}


@router.post(
    "/text-plain",
    summary="text/plain 纯文本请求体",
    description="请求体为纯文本；响应也为 text/plain",
    response_class=PlainTextResponse,
    openapi_extra={
        "requestBody": {
            "required": True,
            "content": {"text/plain": {"schema": {"type": "string"}, "example": "hello yao-api-plus"}},
        },
        "responses": {200: {"description": "回显文本", "content": {"text/plain": {"schema": {"type": "string"}}}}},
    },
)
async def text_plain(request: Request) -> PlainTextResponse:
    body = (await request.body()).decode("utf-8", errors="replace")
    return PlainTextResponse(f"echo: {body}")


@router.post(
    "/xml",
    summary="application/xml 请求体",
    description="请求体为 XML（服务端解析并返回 JSON）；XML Schema 本身不在 OpenAPI 中精确描述",
    openapi_extra={
        "requestBody": {
            "required": True,
            "content": {
                "application/xml": {
                    "schema": {"type": "string", "contentMediaType": "application/xml"},
                    "example": "<item><name>foo</name><value>1</value></item>",
                }
            },
        }
    },
)
async def xml_body(request: Request) -> dict:
    body = (await request.body()).decode("utf-8", errors="replace")
    try:
        root = ET.fromstring(body)
        parsed = {child.tag: child.text for child in root}
    except ET.ParseError:
        parsed = None
    return {"size": len(body), "parsed": parsed}


@router.post(
    "/multi-content-type",
    summary="同一接口支持多个请求 Content-Type", description="application/json 或 text/plain 二选一；以 openapi_extra 声明两种 content",
    openapi_extra={
        "requestBody": {
            "required": True,
            "content": {
                "application/json": {"schema": {"$ref": "#/components/schemas/JsonBody"}},
                "text/plain": {"schema": {"type": "string"}},
            },
        }
    },
)
async def multi_content_type(request: Request) -> dict:
    ct = request.headers.get("content-type", "")
    body = (await request.body()).decode("utf-8", errors="replace")
    return {"content_type": ct, "length": len(body), "preview": body[:80]}


@router.post("/json-or-form", summary="JSON DTO 与 Form 字段混合（非标准用法，仅演示）", description="FastAPI 把 JSON 字段与 Form 字段合并为同一对象；文档中 requestBody 仅声明 multipart")
async def json_or_form(payload: JsonBody, tag: Annotated[str | None, Form(description="附加标签")] = None) -> dict:
    return {"payload": payload.model_dump(), "tag": tag}


@router.get("/download", summary="二进制响应 / 文件下载", description="响应为 application/octet-stream（由 response_class 与 openapi_extra 描述）", response_class=Response, openapi_extra={
    "responses": {200: {"description": "二进制文件内容", "content": {"application/octet-stream": {"schema": {"type": "string", "format": "binary"}}}}}
})
def download() -> Response:
    return Response(content=b"yao-api-plus demo binary", media_type="application/octet-stream", headers={"Content-Disposition": 'attachment; filename="demo.bin"'})
