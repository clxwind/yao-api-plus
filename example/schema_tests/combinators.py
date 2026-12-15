"""测试 · 组合与引用：FastAPI 可自然生成的 anyOf / oneOf（discriminator）/ 可空联合 / 多层 $ref。

无法由 FastAPI 自然生成的合法特性（allOf、not、布尔 Schema、$ref 同级约束、Parameter / RequestBody /
Response Object 引用、文档内非 components 引用、外部引用、无法解析的引用、3.0 nullable、default / 2XX 范围响应）
见前端测试夹具 schema-features.openapi.json 与 openapi-30.openapi.json。
"""
from __future__ import annotations

from typing import Annotated, Literal, Union

from fastapi import APIRouter
from pydantic import BaseModel, Field

TAG = "测试 · 组合与引用"
DESCRIPTION = "anyOf（基础类型联合 / DTO 联合 / 可空）、oneOf + discriminator、带约束的联合分支、多层 $ref"
router = APIRouter(prefix="/schema-tests/combinators", tags=[TAG])


class Cat(BaseModel):
    pet_type: Literal["cat"] = "cat"
    meow: str = Field(..., description="猫叫")
    indoor: bool = Field(True, description="是否室内")


class Dog(BaseModel):
    pet_type: Literal["dog"] = "dog"
    bark: str = Field(..., description="狗叫")
    breed: str | None = Field(None, description="品种")


class Bird(BaseModel):
    pet_type: Literal["bird"] = "bird"
    chirp: str = Field(..., description="鸟鸣")
    can_fly: bool = Field(True, description="是否会飞")


Pet = Annotated[Union[Cat, Dog, Bird], Field(discriminator="pet_type")]


class TextValue(BaseModel):
    """联合分支自身带约束：kind=text 且 text 长度 1~200。"""

    kind: Literal["text"] = "text"
    text: Annotated[str, Field(min_length=1, max_length=200)] = Field(..., description="文本内容")


class NumberValue(BaseModel):
    """联合分支自身带约束：kind=number 且 value ≥ 0。"""

    kind: Literal["number"] = "number"
    value: Annotated[int, Field(ge=0)] = Field(..., description="非负整数")


SettingValue = Annotated[Union[TextValue, NumberValue], Field(discriminator="kind")]


class CombinatorCases(BaseModel):
    """各类组合 Schema。"""

    primitive_union: int | str = Field(..., description="anyOf[integer, string]：多种基础类型联合")
    nullable_union: int | str | None = Field(None, description="anyOf[integer, string, null]")
    dto_union: Cat | Dog = Field(..., description="anyOf[Cat, Dog]：多个 DTO 联合（无 discriminator）")
    discriminated: Pet = Field(..., description="oneOf + discriminator: pet_type")
    constrained_branches: SettingValue = Field(..., description="oneOf 分支自身带约束")
    list_of_union: list[Cat | Dog] = Field(default_factory=list, description="组合类型的数组")
    nested_discriminated: dict[str, Pet] = Field(..., description="字典值为 discriminated union")


@router.post("/cases", summary="anyOf / oneOf / discriminator 综合案例", description="含基础类型联合、可空联合、DTO 联合、discriminator、带约束分支、组合类型数组与字典")
def cases(body: CombinatorCases) -> CombinatorCases:
    return body


@router.post("/pet", summary="根级 discriminated union 请求体", description="请求体为 Cat | Dog | Bird，以 pet_type 区分")
def pet(body: Pet) -> Pet:
    return body


@router.post("/setting", summary="根级 oneOf：分支自身带约束", description="kind=text 时 text 长度 1~200；kind=number 时 value ≥ 0")
def setting(body: SettingValue) -> SettingValue:
    return body
