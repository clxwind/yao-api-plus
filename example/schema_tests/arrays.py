"""测试 · 数组与字典：基础类型数组、DTO 数组、多维、可空数组 / 元素、数量约束、uniqueItems、元素约束、递归数组。

验证点：基础类型数组不应出现冗余 [item] 行；带约束 / 描述 / 枚举的元素仍可查看；字典键值结构与 additionalProperties。
"""
from __future__ import annotations

from typing import Annotated, Any

from fastapi import APIRouter
from pydantic import BaseModel, Field

TAG = "测试 · 数组与字典"
DESCRIPTION = "integer[] / string[] / boolean[] / number[] / Any[] / DTO[]，多维，可空数组与可空元素，minItems / maxItems / uniqueItems，元素约束与枚举，递归数组，字典"
router = APIRouter(prefix="/schema-tests/arrays", tags=[TAG])


class Tag(BaseModel):
    id: int
    label: str


class RecursiveNode(BaseModel):
    id: int
    children: list["RecursiveNode"] = Field(default_factory=list, description="递归数组")


class PrimitiveArrays(BaseModel):
    """基础类型数组：均不应出现冗余展开。"""

    ints: list[int] = Field(..., description="integer[]")
    strs: list[str] = Field(..., description="string[]")
    bools: list[bool] = Field(..., description="boolean[]")
    nums: list[float] = Field(..., description="number[]")
    anys: list[Any] = Field(..., description="any[]（元素无类型约束）")
    nullable_items: list[str | None] = Field(..., description="(string | null)[]：元素允许 null")
    nullable_array: list[int] | None = Field(None, description="数组本身允许 null")


class DtoArrays(BaseModel):
    tags: list[Tag] = Field(..., description="Tag[]：展开直接显示 id / label")
    matrix: list[list[int]] = Field(..., description="integer[][]")
    cube: list[list[list[Tag]]] = Field(..., description="Tag[][][]（三维 DTO 数组）")
    recursive: list[RecursiveNode] = Field(..., description="递归模型数组")


class ConstrainedArrays(BaseModel):
    """数组数量约束与 uniqueItems（元素自身无约束，不应为查看约束而出现 [item]）。"""

    min_only: Annotated[list[int], Field(min_length=1)] = Field(..., description="至少 1 项")
    max_only: Annotated[list[str], Field(max_length=100)] = Field(..., description="最多 100 项")
    both: Annotated[list[int], Field(min_length=2, max_length=5)] = Field(..., description="2 ~ 5 项")
    unique: set[int] = Field(..., description="uniqueItems: true（set[int]）")
    fixed: Annotated[list[int], Field(min_length=3, max_length=3)] = Field(..., description="恰好 3 项")


class ElementConstraints(BaseModel):
    """元素自身带约束 / 描述 / 枚举的数组：应保留查看元素信息的能力。"""

    short_codes: list[Annotated[str, Field(min_length=2, max_length=4)]] = Field(
        ..., description="元素长度 2~4 的字符串数组（元素约束应可见）"
    )
    positive: list[Annotated[int, Field(gt=0)]] = Field(..., description="元素必须 > 0")
    described: list[Annotated[str, Field(description="元素自身的描述（不只是数组的描述）")]] = Field(
        ..., description="元素有独立说明"
    )
    emails: list[Annotated[str, Field(format="email")]] = Field(..., description="元素 format: email")


class Dictionaries(BaseModel):
    """字典：additionalProperties 为基础类型 / DTO / 数组 / true / false。"""

    scalar_map: dict[str, int] = Field(..., description="Record<string, integer>")
    dto_map: dict[str, Tag] = Field(..., description="Record<string, Tag>")
    array_map: dict[str, list[Tag]] = Field(..., description="Record<string, Tag[]>")
    any_map: dict[str, Any] = Field(..., description="Record<string, any>")
    limited_map: Annotated[dict[str, int], Field(min_length=1, max_length=10)] = Field(
        ..., description="minProperties: 1, maxProperties: 10"
    )


@router.post("/primitive", summary="基础类型数组（无冗余展开）", description="integer[] / string[] / boolean[] / number[] / any[] / 可空元素 / 可空数组")
def primitive(body: PrimitiveArrays) -> PrimitiveArrays:
    return body


@router.post("/dto", summary="DTO 数组、多维数组与递归数组")
def dto(body: DtoArrays) -> DtoArrays:
    return body


@router.post("/constrained", summary="minItems / maxItems / uniqueItems 约束的数组", description="约束显示在数组行，不出现无意义 [item]")
def constrained(body: ConstrainedArrays) -> ConstrainedArrays:
    return body


@router.post("/element-constraints", summary="元素自身带约束 / 描述 / format 的数组", description="展开后可查看 [item] 的约束；数组行同时以标签提示元素约束")
def element_constraints(body: ElementConstraints) -> ElementConstraints:
    return body


@router.post("/dictionaries", summary="字典的各类值类型", description="值为基础类型 / DTO / 数组 / any；minProperties / maxProperties")
def dictionaries(body: Dictionaries) -> Dictionaries:
    return body


RecursiveNode.model_rebuild()
