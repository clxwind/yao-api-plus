"""测试 · 基础类型：根级请求体 / 响应体为各种基础类型、format 与容器类型。

验证点：文档不为每种接口都套 object 包装；基础类型根级 body / response 的展示；常见 format。
"""

from datetime import date, datetime, time
from typing import Any

from fastapi import APIRouter, Body
from pydantic import BaseModel, Field

TAG = "测试 · 基础类型"
DESCRIPTION = "根级 string / integer / number / boolean / null / Any / object / array / 字典，以及常见 format"
router = APIRouter(prefix="/schema-tests/primitives", tags=[TAG])


class FormatDto(BaseModel):
    """每个字段一种常见 format（date / date-time / time / email / uuid / uri / password / binary）。"""

    date_only: date = Field(..., description="format: date（YYYY-MM-DD）")
    date_time: datetime = Field(..., description="format: date-time（ISO 8601）")
    time_only: time = Field(..., description="format: time（HH:mm:ss）")
    email: str = Field(..., description="format: email")
    uuid: str = Field(..., description="format: uuid")
    uri: str = Field(..., description="format: uri")
    password: str = Field(..., description="format: password（展示时通常遮蔽）")
    binary: bytes = Field(..., description="format: binary（JSON 中为 base64 字符串）")
    plain: str = Field(..., description="无 format 的普通字符串")


class SimpleItem(BaseModel):
    id: int
    name: str


@router.post("/string", summary="根级 string 请求体与响应", description="请求体与响应体均为单个字符串，不是 object 包装")
def root_string(body: str = Body(..., description="任意字符串")) -> str:
    return body


@router.post("/integer", summary="根级 integer 请求体与响应")
def root_integer(body: int = Body(..., description="任意整数", ge=-10**9, le=10**9)) -> int:
    return body


@router.post("/number", summary="根级 number 请求体与响应")
def root_number(body: float = Body(..., description="任意浮点数")) -> float:
    return body


@router.post("/boolean", summary="根级 boolean 请求体与响应")
def root_boolean(body: bool = Body(..., description="布尔值")) -> bool:
    return body


@router.post("/null", summary="根级 null 请求体与响应", description="请求体与响应类型均为 null（type: null）")
def root_null(body: None = Body(None, description="只能为 null")) -> None:
    return None


@router.post("/any", summary="根级 Any 请求体与响应", description="请求体与响应均无类型约束（任意 JSON）")
def root_any(body: Any = Body(None, description="任意 JSON 数据")) -> Any:
    return body


@router.post("/formats", summary="常见 format 的字符串字段", description="date / date-time / time / email / uuid / uri / password / binary")
def formats(body: FormatDto) -> FormatDto:
    return body


@router.post("/object", summary="单个 DTO 对象（根级 object）")
def root_object(body: SimpleItem) -> SimpleItem:
    return body


@router.post("/array/int", summary="根级 integer 数组", description="请求体与响应体均为 integer[]")
def root_int_array(body: list[int]) -> list[int]:
    return body


@router.post("/array/dto", summary="根级 DTO 数组", description="请求体与响应体均为 SimpleItem[]")
def root_dto_array(body: list[SimpleItem]) -> list[SimpleItem]:
    return body


@router.post("/dict", summary="根级字典 dict[str, int]", description="additionalProperties 为 integer 的 object")
def root_dict(body: dict[str, int]) -> dict[str, int]:
    return body


@router.post("/any-json", summary="任意 JSON 对象 dict[str, Any]", description="additionalProperties: true，不推测内部结构")
def root_any_json(body: dict[str, Any]) -> dict[str, Any]:
    return body


@router.get("/empty-array", summary="空数组响应", description="响应固定为 []（类型仍声明为 integer[]）")
def empty_array() -> list[int]:
    return []


@router.get("/empty-object", summary="空对象响应", description="响应为 {}（类型声明为 object，无属性定义）")
def empty_object() -> dict[str, Any]:
    return {}


@router.get("/scalar", summary="单值响应", description="响应为单个字符串 text")
def scalar() -> str:
    return "plain text value"
