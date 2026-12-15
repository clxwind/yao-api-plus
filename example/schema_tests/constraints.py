"""测试 · 枚举与约束：字符串 / 数值枚举、Literal、const、长度、pattern、数值范围、排他边界、multipleOf、数组 / 对象约束。

实际接口会进行相应参数校验（422）。
"""
from __future__ import annotations

from enum import Enum, IntEnum
from typing import Annotated, Literal

from fastapi import APIRouter, Query
from pydantic import BaseModel, ConfigDict, Field

TAG = "测试 · 枚举与约束"
DESCRIPTION = "字符串 / 数值枚举、Literal 单值与多值、const、可空枚举、枚举数组、长度、pattern、范围、排他边界、multipleOf、minItems / uniqueItems / minProperties、additionalProperties"
router = APIRouter(prefix="/schema-tests/constraints", tags=[TAG])


class Color(str, Enum):
    red = "red"
    green = "green"
    blue = "blue"


class Priority(IntEnum):
    low = 1
    medium = 2
    high = 3


class EnumCases(BaseModel):
    """枚举与 Literal / const。"""

    color: Color = Field(..., description="字符串枚举（$ref Color）")
    priority: Priority = Field(Priority.medium, description="数值枚举（$ref Priority，带默认值）")
    nullable_color: Color | None = Field(None, description="可空枚举 anyOf[Color, null]")
    colors: list[Color] = Field(default_factory=list, description="枚举数组 Color[]")
    single_literal: Literal["fixed"] = Field(..., description="单值 Literal → const: fixed")
    multi_literal: Literal["draft", "published", "archived"] = Field("draft", description="多值 Literal → enum（带默认值）")
    int_literal: Literal[1, 2, 3] = Field(1, description="整数 Literal → enum")


class StringConstraints(BaseModel):
    """长度与 pattern。"""

    min_only: Annotated[str, Field(min_length=3)] = Field(..., description="最少 3 个字符")
    max_only: Annotated[str, Field(max_length=16)] = Field(..., description="最多 16 个字符")
    both: Annotated[str, Field(min_length=2, max_length=8)] = Field(..., description="2 ~ 8 个字符")
    pattern_only: Annotated[str, Field(pattern=r"^[a-z][a-z0-9-]*$")] = Field(..., description="仅 pattern（小写字母开头）")
    combined: Annotated[str, Field(min_length=1, max_length=64, pattern=r"^[A-Z]{2}-\d{4}$")] = Field(
        ..., description="同一字段多个约束：长度 1~64 且匹配 ^[A-Z]{2}-\\d{4}$"
    )
    email_format: Annotated[str, Field(format="email")] = Field(..., description="format: email（含 @ 校验）")


class NumberConstraints(BaseModel):
    """数值范围与排他边界（OpenAPI 3.1 中 exclusiveMinimum / exclusiveMaximum 为数值）。"""

    inclusive: Annotated[int, Field(ge=1, le=100)] = Field(..., description="≥ 1 且 ≤ 100（合并为 1 ~ 100）")
    exclusive_both: Annotated[float, Field(gt=0, lt=1)] = Field(..., description="> 0 且 < 1（3.1 数值排他边界）")
    gt_only: Annotated[int, Field(gt=0)] = Field(..., description="> 0")
    lt_only: Annotated[int, Field(lt=100)] = Field(..., description="< 100")
    multiple: Annotated[int, Field(multiple_of=5)] = Field(..., description="必须为 5 的倍数")
    negative: Annotated[int, Field(le=-1)] = Field(..., description="≤ -1")
    ge_with_exclusive_max: Annotated[int, Field(ge=10, lt=20)] = Field(..., description="≥ 10 且 < 20")


class CollectionConstraints(BaseModel):
    """数组与对象约束。"""

    bounded: Annotated[list[int], Field(min_length=1, max_length=10)] = Field(..., description="1 ~ 10 项")
    unique: set[str] = Field(..., description="uniqueItems: true")
    tuple_fixed: tuple[str, int, bool] = Field(..., description="3.1 prefixItems 元组（string, integer, boolean）")
    dict_bounded: Annotated[dict[str, int], Field(min_length=1, max_length=5)] = Field(..., description="1 ~ 5 个属性")


class NoExtra(BaseModel):
    """additionalProperties: false。"""

    model_config = ConfigDict(extra="forbid")

    id: int
    name: str


@router.post("/enums", summary="枚举 / Literal / const", description="字符串与数值枚举、可空枚举、枚举数组、单值与多值 Literal")
def enums(body: EnumCases) -> EnumCases:
    return body


@router.post("/strings", summary="字符串长度与 pattern 约束", description="minLength / maxLength / pattern / format；同一字段多个约束")
def strings(body: StringConstraints) -> StringConstraints:
    return body


@router.post("/numbers", summary="数值范围与排他边界", description="ge / le / gt / lt / multiple_of；OpenAPI 3.1 数值型 exclusiveMinimum / exclusiveMaximum")
def numbers(body: NumberConstraints) -> NumberConstraints:
    return body


@router.post("/collections", summary="数组 / 元组 / 对象约束", description="minItems / maxItems / uniqueItems / prefixItems / minProperties / maxProperties")
def collections(body: CollectionConstraints) -> CollectionConstraints:
    return body


@router.post("/no-extra", summary="additionalProperties: false（多传字段 422）")
def no_extra(body: NoExtra) -> NoExtra:
    return body


@router.get("/query-constraints", summary="Query 参数约束", description="length / ge / le / pattern / multiple_of 作用于 Query 参数；越界返回 422")
def query_constraints(
    code: Annotated[str, Query(min_length=2, max_length=8, pattern=r"^[A-Z]+$", description="2~8 个大写字母")],
    page: Annotated[int, Query(ge=1, le=1000)] = 1,
    step: Annotated[int, Query(multiple_of=10, description="10 的倍数")] = 10,
    ratio: Annotated[float, Query(gt=0, lt=1)] = 0.5,
) -> dict:
    return {"code": code, "page": page, "step": step, "ratio": ratio}
