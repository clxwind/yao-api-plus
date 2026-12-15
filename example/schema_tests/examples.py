"""测试 · 示例声明：Schema 级 / Media Type 级 / 参数级 example 与 examples，以及各类特殊示例值。

Example Object 引用（components/examples + $ref）与 Media Type 级命名 examples 的多示例选择能力
见 fixture 与「尚未支持」说明。本轮文档页对多命名 examples 仅取第一个。
"""
from __future__ import annotations

from typing import Annotated, Any

from fastapi import APIRouter, Body, Query
from pydantic import BaseModel, Field

TAG = "测试 · 示例声明"
DESCRIPTION = "未声明 / Schema 级 example / Schema 级 examples / Media Type 级 example / 参数级 example / null、false、0、空字符串、空数组、空对象示例 / 复杂嵌套示例"
router = APIRouter(prefix="/schema-tests/examples", tags=[TAG])


class Nested(BaseModel):
    x: int = Field(1, description="嵌套字段")
    tags: list[str] = Field(default_factory=list)


class SchemaExample(BaseModel):
    """Schema 级 example / examples 通过 json_schema_extra 声明。"""

    name: str = Field(..., description="名称", json_schema_extra={"examples": ["张三", "李四"]})
    age: int = Field(..., description="年龄", json_schema_extra={"example": 30})
    nested: Nested = Field(..., description="嵌套对象", json_schema_extra={"example": {"x": 1, "tags": ["a"]}})


class SpecialValues(BaseModel):
    """各类特殊示例值：null / false / 0 / 空字符串 / 空数组 / 空对象。"""

    # 注：FastAPI 会丢弃嵌套字段上值为 None 的单值 example，这里用 examples: [None] 表达 null 示例
    maybe_null: str | None = Field(None, description="示例为 null（examples: [null]）", json_schema_extra={"examples": [None]})
    flag: bool = Field(False, description="示例为 false", json_schema_extra={"example": False})
    zero: int = Field(0, description="示例为 0", json_schema_extra={"example": 0})
    empty_str: str = Field("", description="示例为空字符串", json_schema_extra={"example": ""})
    empty_arr: list[int] = Field(default_factory=list, description="示例为空数组", json_schema_extra={"example": []})
    empty_obj: dict[str, Any] = Field(default_factory=dict, description="示例为空对象", json_schema_extra={"example": {}})


class ComplexOrder(BaseModel):
    """复杂嵌套 DTO 示例。"""

    order_no: str
    amount: float
    items: list[Nested]
    customer: Nested


@router.post("/schema-level", summary="Schema 级 example / examples", description="name 有 examples（两个），age / nested 有 example；字段级示例优先于自动生成")
def schema_level(body: SchemaExample) -> SchemaExample:
    return body


@router.post("/special-values", summary="null / false / 0 / 空字符串 / 空数组 / 空对象 示例", description="验证特殊示例值不被误判为「无示例」")
def special_values(body: SpecialValues) -> SpecialValues:
    return body


@router.post(
    "/media-level",
    summary="Media Type 级 example 与命名 examples",
    description="请求体在 media 级声明 example；响应在 media 级声明 example 与两个命名 examples（当前文档页仅取第一个）",
    responses={
        200: {
            "description": "OK",
            "content": {
                "application/json": {
                    "schema": {"$ref": "#/components/schemas/ComplexOrder"},
                    "example": {
                        "order_no": "SO20260001",
                        "amount": 199.5,
                        "items": [{"x": 1, "tags": ["热销"]}],
                        "customer": {"x": 10, "tags": []},
                    },
                    "examples": {
                        "small": {"summary": "小额订单", "value": {"order_no": "SO-1", "amount": 9.9, "items": [], "customer": {"x": 1, "tags": []}}},
                        "large": {"summary": "大额订单", "value": {"order_no": "SO-2", "amount": 9999.0, "items": [{"x": 2, "tags": ["a", "b"]}], "customer": {"x": 2, "tags": ["vip"]}}},
                    },
                }
            },
        }
    },
)
def media_level() -> ComplexOrder:
    return ComplexOrder(order_no="SO20260001", amount=199.5, items=[Nested(x=1, tags=["热销"])], customer=Nested(x=10))


@router.get("/param-level", summary="参数级 example", description="q 与 limit 在参数 schema 上声明 example；sort 声明两个 examples")
def param_level(
    q: Annotated[str, Query(description="关键字", json_schema_extra={"example": "订单"})],
    limit: Annotated[int, Query(ge=1, le=100, json_schema_extra={"example": 20})] = 20,
    sort: Annotated[str, Query(description="排序", json_schema_extra={"examples": ["asc", "desc"]})] = "asc",
) -> dict:
    return {"q": q, "limit": limit, "sort": sort}


@router.post("/no-example", summary="未声明任何示例（自动生成）", description="文档页应标「自动生成 · 未校验」")
def no_example(body: ComplexOrder) -> ComplexOrder:
    return body


@router.post("/any-body", summary="Any 类型请求体（无法生成示例）", description="body 无类型约束，文档页应提示无法生成示例而非伪造")
def any_body(body: Any = Body(None, description="任意 JSON")) -> Any:
    return body


@router.post("/null-body", summary="null 类型请求体（示例即 null）", description="body 类型为 null，文档页示例应为 null 本身，而不是「无法生成」")
def null_body(body: None = Body(None)) -> None:
    return None


@router.post("/body-example", summary="Body 参数级 example", description="请求体 schema 为 integer，并在 body 参数上声明 example")
def body_example(code: Annotated[int, Body(description="状态码", json_schema_extra={"example": 200})]) -> int:
    return code
