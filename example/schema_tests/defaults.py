"""测试 · 默认值：字符串 / 数值 / 布尔 / 0 / 空字符串 / null / 空数组 / 空对象 / 对象 / 枚举 / 无默认值 / default_factory。

验证点：
- 文档区分「无默认值」（—）与「显式 default: null」（null）；
- false、0、空字符串等假值默认值正确展示，不被当作无默认值；
- 使用 default_factory 的字段 OpenAPI **不会**声明默认值，文档应如实显示 —，不人为推断。
"""
from __future__ import annotations

from enum import Enum
from typing import Any

from fastapi import APIRouter
from pydantic import BaseModel, Field

TAG = "测试 · 默认值"
DESCRIPTION = "各类默认值：字符串 / 数值 / 布尔 / 0 / 空字符串 / null / 空数组 / 空对象 / 对象 / 枚举；default_factory 不产生默认值"
router = APIRouter(prefix="/schema-tests/defaults", tags=[TAG])


class Level(str, Enum):
    low = "low"
    mid = "mid"
    high = "high"


class Point(BaseModel):
    x: int = 0
    y: int = 0


class DefaultsShowcase(BaseModel):
    """覆盖各类默认值。"""

    str_default: str = Field("hello", description="字符串默认值")
    int_default: int = Field(42, description="整数默认值")
    float_default: float = Field(3.14, description="浮点默认值")
    zero: int = Field(0, description="默认值为 0（假值，不应被当作无默认值）")
    false_flag: bool = Field(False, description="默认值为 false（假值）")
    true_flag: bool = Field(True, description="默认值为 true")
    empty_string: str = Field("", description="默认值为空字符串（假值）")
    # 注：FastAPI 生成 OpenAPI 时会丢弃值为 null 的 default（Pydantic 亦不输出 None 默认值），
    # 因此 FastAPI 无法自然表达「显式 default: null」；该特性由前端 fixture 覆盖。此处如实展示为 —。
    explicit_null: str | None = Field(None, description="默认 None（FastAPI 不输出 default: null，文档显示 —；显式 null 默认值见 fixture）")
    empty_array: list[int] = Field(default_factory=list, description="default_factory=list：OpenAPI 不声明默认值，文档应显示 —")
    non_empty_array: list[str] = Field(["a", "b"], description="非空数组默认值")  # noqa: B006
    empty_object: dict[str, Any] = Field(default_factory=dict, description="default_factory=dict：OpenAPI 不声明默认值")
    object_default: Point = Field(default_factory=Point, description="default_factory=Point()：OpenAPI 不声明默认值")
    enum_default: Level = Field(Level.mid, description="枚举默认值（$ref 同级 default）")
    nullable_with_default: str | None = Field("fallback", description="可空但有非 null 默认值")
    no_default: str = Field(..., description="没有默认值（必填）")
    optional_no_default: str | None = Field(None, description="可选且默认 null")
    factory_computed: str = Field(default_factory=lambda: "computed", description="default_factory=lambda：OpenAPI 不声明默认值")


@router.post("/showcase", summary="各类默认值展示", description="重点核对：0 / false / 空字符串 显示为默认值；default_factory 字段显示 —；explicit_null 显示 null")
def showcase(body: DefaultsShowcase) -> DefaultsShowcase:
    return body


@router.post("/partial", summary="仅传必填字段：其余字段按默认值回填", description="用于验证 default 字段在服务端的真实行为与文档一致（default_factory 字段会得到工厂值）")
def partial(body: DefaultsShowcase) -> dict:
    return body.model_dump()
