"""测试 · 必填与可空：required 与 nullable 是两个独立概念。

覆盖组合：必填不可空 / 必填可空 / 非必填不可空 / 非必填可空 / 任意类型必填，
以及数组 / 对象 / 枚举的可空写法。实际接口会做参数校验。
"""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter
from pydantic import BaseModel, Field

TAG = "测试 · 必填与可空"
DESCRIPTION = "必填且不可空 / 必填且可空 / 非必填且不可空 / 非必填且可空 / 任意类型必填；数组、对象、枚举可空"
router = APIRouter(prefix="/schema-tests/nullability", tags=[TAG])


class RequiredNullableMatrix(BaseModel):
    """五种必填 × 可空组合的矩阵。"""

    required_not_null: str = Field(..., description="必填且不可空：name: str")
    required_nullable: str | None = Field(..., description="必填且可空：email: str | None（必须显式传值，可为 null）")
    optional_not_null: int = Field(10, description="非必填且不可空：count: int = 10")
    optional_nullable: str | None = Field(None, description="非必填且可空：remark: str | None = None")
    any_required: Any = Field(..., description="任意类型且必填：value: Any（OpenAPI 中无类型约束）")


class NullableContainers(BaseModel):
    """容器与枚举的可空写法。"""

    nullable_array: list[int] | None = Field(None, description="数组本身允许 null")
    nullable_object: dict[str, int] | None = Field(None, description="对象允许 null")
    nullable_items: list[str | None] = Field(..., description="数组元素允许 null（string | null）[]")
    nested_nullable: list[list[int] | None] | None = Field(None, description="二维数组：外层与内层均允许 null")


@router.post("/matrix", summary="必填 × 可空 组合矩阵", description="验证文档中「必填」与「可空」两列相互独立；缺省必填字段返回 422")
def matrix(body: RequiredNullableMatrix) -> RequiredNullableMatrix:
    return body


@router.post("/containers", summary="可空数组 / 对象 / 元素", description="数组本身允许 null 与元素允许 null 是不同语义")
def containers(body: NullableContainers) -> NullableContainers:
    return body


@router.post("/matrix/validate", summary="校验：必填可空字段缺失应 422", description="与 /matrix 相同模型，便于调试区验证：缺少 required_nullable → 422；传 null → 200")
def matrix_validate(body: RequiredNullableMatrix) -> dict:
    return {
        "required_nullable_is_none": body.required_nullable is None,
        "optional_not_null": body.optional_not_null,
        "optional_nullable": body.optional_nullable,
    }
