"""测试 · 字段说明：description / title / 模型描述 / 接口描述 / deprecated / readOnly / writeOnly / 长字段名。

验证点：文档只展示真实声明的说明，不根据字段名猜测；无说明字段不应出现编造的描述。
"""
from __future__ import annotations

from fastapi import APIRouter
from pydantic import BaseModel, Field

TAG = "测试 · 字段说明"
DESCRIPTION = "详细 / 无 / 部分字段说明，中英文，长说明与 Markdown，title，deprecated，readOnly / writeOnly，长字段名"
router = APIRouter(prefix="/schema-tests/metadata", tags=[TAG])


class FullyDocumented(BaseModel):
    """每个字段都有详细说明的 DTO（模型本身的 description 也会进入 OpenAPI）。"""

    id: int = Field(..., title="主键", description="资源唯一标识，正整数。")
    name: str = Field(..., title="名称", description="展示名称，1~32 个字符，不允许为空字符串。")
    email: str | None = Field(None, title="邮箱", description="可选邮箱；为空表示未绑定。")


class NoDescriptions(BaseModel):
    a: int
    b: str
    c: bool


class PartialDescriptions(BaseModel):
    documented: str = Field(..., description="有说明的字段")
    undocumented: int
    also_documented: bool = Field(False, description="另一个有说明的字段（带默认值）")
    another_undocumented: str | None = None


class BilingualDescriptions(BaseModel):
    chinese: str = Field(..., description="中文说明：订单状态，取值见枚举")
    english: str = Field(..., description="English description: the order status, see enum values")
    mixed: str = Field(..., description="混合 说明 / mixed description")


LONG_TEXT = (
    "这是一段很长的字段说明，用于验证说明列在表格中的换行、截断与完整内容查看能力。"
    "实际业务系统中，字段说明可能包含取值范围、计算方式、默认策略、历史变更、注意事项、示例等多段信息，"
    "长度往往会超过表格列宽。" * 3
)


class LongDescriptions(BaseModel):
    long_text: str = Field(..., description=LONG_TEXT)
    markdown_text: str = Field(
        ...,
        description=(
            "**Markdown** 说明：\n\n"
            "- 支持 `行内代码`\n"
            "- 支持 [链接](https://example.com)\n\n"
            "```\n代码块\n```\n\n"
            "| 列 A | 列 B |\n|---|---|\n| 1 | 2 |"
        ),
    )
    multiline_plain: str = Field(..., description="第一行\n第二行\n第三行（纯文本换行）")


class TitlesOnly(BaseModel):
    """只声明 title 不声明 description 的 DTO。"""

    first_name: str = Field(..., title="First Name")
    last_name: str = Field(..., title="Last Name")


class LifecycleFlags(BaseModel):
    """deprecated / readOnly / writeOnly 字段。"""

    legacy_code: str | None = Field(None, deprecated=True, description="已废弃字段（deprecated: true）")
    created_at: str = Field(..., json_schema_extra={"readOnly": True}, description="readOnly：仅响应返回")
    password: str = Field(..., json_schema_extra={"writeOnly": True}, description="writeOnly：仅请求发送")
    normal: str = Field("x", description="普通字段")


class LongNames(BaseModel):
    the_extremely_long_field_name_that_exceeds_the_default_column_width_of_the_document_table: int = Field(
        ..., description="字段名超长（用于验证表格列不被撑坏，且可查看完整名称）"
    )
    另一个很长的中文字段名称用于验证中文长字段名的显示效果与换行: str = Field("中文", description="中文长字段名")
    short: int = 1


@router.post("/documented", summary="每个字段都有详细说明", description="接口 summary 与详细 description 同时存在；模型 description 也会进入 OpenAPI")
def documented(body: FullyDocumented) -> FullyDocumented:
    """
    详细接口描述（Markdown）：

    - 验证 **字段 description** 的展示
    - 验证 `title` 是否作为模型名误用
    - 验证可空字段 `email` 的说明
    """
    return body


@router.post("/undescribed", summary="所有字段均无说明", description="验证：不根据字段名猜测或编造说明")
def undescribed(body: NoDescriptions) -> NoDescriptions:
    return body


@router.post("/partial", summary="部分字段有说明、部分无说明")
def partial(body: PartialDescriptions) -> PartialDescriptions:
    return body


@router.post("/bilingual", summary="中文与英文说明混排")
def bilingual(body: BilingualDescriptions) -> BilingualDescriptions:
    return body


@router.post("/long", summary="超长说明与 Markdown / 换行说明", description="验证说明列的换行、截断与完整内容查看")
def long_descriptions(body: LongDescriptions) -> LongDescriptions:
    return body


@router.post("/titles", summary="仅有 title 的字段", description="title 是展示标题，不是模型名，不应替代数据类型")
def titles(body: TitlesOnly) -> TitlesOnly:
    return body


@router.post("/lifecycle", summary="deprecated / readOnly / writeOnly 字段", description="请求上下文中 readOnly 标记为「仅响应」，响应上下文中 writeOnly 标记为「仅请求」")
def lifecycle(body: LifecycleFlags) -> LifecycleFlags:
    return body


@router.post("/long-names", summary="超长字段名", description="验证表格布局在长字段名下不被破坏")
def long_names(body: LongNames) -> LongNames:
    return body


@router.get("/deprecated-endpoint", summary="已废弃的接口", deprecated=True, description="接口级 deprecated: true")
def deprecated_endpoint() -> dict:
    return {"deprecated": True}


@router.get("/no-description", summary="只有 summary 没有 description")
def no_description() -> dict:
    return {"ok": True}
