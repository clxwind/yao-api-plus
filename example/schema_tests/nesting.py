"""测试 · DTO 与嵌套：单层 / 两层 / 三层嵌套，数组与字典嵌套，泛型包装与泛型分页，递归树，相互引用。

`PageResult[UserInfo]` 是后续长期验证复杂响应模型、Mock 与离线导出的基准接口。
"""
from __future__ import annotations

from typing import Any, Generic, TypeVar

from fastapi import APIRouter
from pydantic import BaseModel, ConfigDict, Field

TAG = "测试 · DTO 与嵌套"
DESCRIPTION = "单层 / 两层 / 三层嵌套，对象数组，多维数组，字典值为基础类型 / DTO / 数组，泛型包装与分页，递归树，相互引用"
router = APIRouter(prefix="/schema-tests/nesting", tags=[TAG])

T = TypeVar("T")


# ---- 简单与多层嵌套 ----
class Address(BaseModel):
    """第三层：地址。"""

    city: str = Field(..., description="城市")
    street: str = Field(..., description="街道")
    zip: str | None = Field(None, description="邮编（可选）")


class Contact(BaseModel):
    """第二层：联系方式，内含地址（三层嵌套）。"""

    email: str = Field(..., description="邮箱")
    phone: str | None = Field(None, description="手机号（可选）")
    address: Address = Field(..., description="地址对象（第三层）")
    other_addresses: list[Address] = Field(default_factory=list, description="其他地址（第三层对象数组）")


class Employee(BaseModel):
    """第一层：员工，内含联系方式（两层嵌套）。"""

    id: int
    name: str
    contact: Contact = Field(..., description="联系方式（第二层）")
    tags: list[str] = Field(default_factory=list, description="对象中包含数组")
    skills: list[str] = Field(default_factory=list)


# ---- 复用同一 DTO ----
class Money(BaseModel):
    currency: str = Field("CNY", description="币种")
    amount: float = Field(..., description="金额")


class OrderWithMoney(BaseModel):
    """`Money` 被 `price` 与 `discount` 两个字段重复引用（同一模型被多个字段复用，不应被判为循环）。"""

    id: int
    price: Money = Field(..., description="单价")
    discount: Money = Field(..., description="折扣")
    history: list[Money] = Field(default_factory=list, description="历史价格（Money 数组）")


# ---- 泛型 ----
class Wrapper(BaseModel, Generic[T]):
    """泛型响应包装。"""

    code: int = Field(0, description="业务码")
    message: str = Field("ok", description="消息")
    data: T = Field(..., description="泛型数据")


class Department(BaseModel):
    """分页项内部的部门 DTO。"""

    id: int
    name: str


class RoleInfo(BaseModel):
    id: int
    name: str
    level: str = Field(..., description="角色等级")


class UserInfo(BaseModel):
    """结构明确的用户信息，含部门 DTO、角色列表、可选字段与枚举字段。"""

    id: int
    username: str = Field(..., description="用户名")
    display_name: str | None = Field(None, description="显示名（可选）")
    status: str = Field("active", description="状态枚举值：active / disabled / locked")
    department: Department = Field(..., description="所属部门（嵌套 DTO）")
    roles: list[RoleInfo] = Field(default_factory=list, description="角色列表（DTO 数组）")
    last_login_at: str | None = Field(None, description="最近登录时间（可选，ISO 8601）")


class PageResultMeta(BaseModel):
    page: int = Field(1, ge=1, description="页码，从 1 开始")
    page_size: int = Field(20, ge=1, le=100, description="每页条数")
    total: int = Field(0, description="总记录数")
    total_pages: int = Field(0, description="总页数")


class PageResult(BaseModel, Generic[T]):
    """泛型分页结果。"""

    items: list[T] = Field(..., description="当前页数据列表（明确的 DTO 类型）")
    meta: PageResultMeta = Field(..., description="分页元信息")


# ---- 递归与相互引用 ----
class TreeNode(BaseModel):
    """递归树节点（children 引用自身）。"""

    id: int
    label: str
    children: list["TreeNode"] = Field(default_factory=list, description="子节点（递归）")


class Author(BaseModel):
    """作者 ↔ 图书 相互引用（需 model_rebuild）。"""

    id: int
    name: str
    books: list["Book"] = Field(default_factory=list, description="著作列表（引用 Book）")


class Book(BaseModel):
    id: int
    title: str
    author: Author | None = Field(None, description="作者（引用 Author，成环处应停止展开）")


class StrictObject(BaseModel):
    """additionalProperties: false（不允许额外属性）。"""

    model_config = ConfigDict(extra="forbid")

    id: int
    name: str


class OpenObject(BaseModel):
    """additionalProperties: true（允许任意额外属性）。"""

    model_config = ConfigDict(extra="allow")

    id: int


class KeyValue(BaseModel):
    key: str
    value: str


class MixedContainers(BaseModel):
    """对象数组中继续嵌套对象与数组；多维数组；字典值为基础类型 / DTO / 数组。"""

    matrix: list[list[int]] = Field(..., description="二维数组 integer[][]")
    cube: list[list[list[str]]] = Field(..., description="三维数组 string[][][]")
    dict_scalar: dict[str, int] = Field(..., description="字典值为基础类型 Record<string, integer>")
    dict_dto: dict[str, Department] = Field(..., description="字典值为 DTO Record<string, Department>")
    dict_array: dict[str, list[Money]] = Field(..., description="字典值为数组 Record<string, Money[]>")
    kv_list: list[KeyValue] = Field(..., description="对象数组（元素为 DTO）")
    nested_in_array: list[OrderWithMoney] = Field(..., description="对象数组中继续嵌套对象与数组")


# ---- 内存模拟数据 ----
_DEPARTMENTS = {1: Department(id=1, name="研发中心"), 2: Department(id=2, name="产品部")}
_ROLES = {1: RoleInfo(id=1, name="管理员", level="high"), 2: RoleInfo(id=2, name="访客", level="low")}
_USERS = [
    UserInfo(
        id=i,
        username=f"user{i:03d}",
        display_name=None if i % 3 == 0 else f"用户 {i}",
        status=["active", "disabled", "locked"][i % 3],
        department=_DEPARTMENTS[(i % 2) + 1],
        roles=[_ROLES[(i % 2) + 1]] if i % 4 else [_ROLES[1], _ROLES[2]],
        last_login_at="2026-05-01T09:00:00Z" if i % 2 else None,
    )
    for i in range(1, 36)
]


@router.post("/employee", summary="两层与三层嵌套 DTO", description="Employee → Contact（第二层）→ Address（第三层）；含第三层对象数组")
def employee(body: Employee) -> Employee:
    return body


@router.post("/reuse", summary="同一 DTO 被多个字段重复引用", description="Money 被 price / discount / history[] 复用，均应正常展开")
def reuse(body: OrderWithMoney) -> OrderWithMoney:
    return body


@router.post("/containers", summary="多维数组与各类字典", description="integer[][] / string[][][] / Record<string,int> / Record<string,DTO> / Record<string,DTO[]>")
def containers(body: MixedContainers) -> MixedContainers:
    return body


@router.post("/strict-object", summary="additionalProperties: false", description="额外属性会被服务端拒绝（422）")
def strict_object(body: StrictObject) -> StrictObject:
    return body


@router.post("/open-object", summary="additionalProperties: true", description="允许任意额外属性")
def open_object(body: OpenObject) -> OpenObject:
    return body


@router.get("/wrapper", summary="泛型响应包装 Wrapper[Department]", description="验证泛型模型的 JSON Schema 生成与展示")
def wrapper() -> Wrapper[Department]:
    return Wrapper(code=0, message="ok", data=Department(id=1, name="研发中心"))


@router.get("/page-result", summary="泛型分页 PageResult[UserInfo]（复杂响应基准）", description=(
    "**长期验收基准接口**：分页元信息 + 明确 DTO 列表 + 用户内部部门 DTO + 角色列表 + 可选字段与枚举字段。"
    "用于验证复杂响应模型、Mock 与离线文档导出。"
))
def page_result(page: int = 1, page_size: int = 10) -> PageResult[UserInfo]:
    start = (page - 1) * page_size
    items = _USERS[start : start + page_size]
    total = len(_USERS)
    return PageResult(
        items=items,
        meta=PageResultMeta(page=page, page_size=page_size, total=total, total_pages=(total + page_size - 1) // page_size),
    )


@router.get("/wrapper/page", summary="泛型嵌套：Wrapper[PageResult[UserInfo]]", description="泛型套泛型，验证多层 $ref 解析")
def wrapper_page() -> Wrapper[PageResult[UserInfo]]:
    inner = page_result(1, 3)
    return Wrapper(code=0, message="ok", data=inner)


@router.get("/tree", summary="递归树形模型", description="TreeNode.children 引用自身，文档在成环处应停止展开并标记")
def tree() -> list[TreeNode]:
    return [
        TreeNode(
            id=1,
            label="根节点",
            children=[
                TreeNode(id=2, label="子节点 A", children=[TreeNode(id=4, label="孙节点")]),
                TreeNode(id=3, label="子节点 B"),
            ],
        )
    ]


@router.get("/mutual", summary="两个模型相互引用", description="Author.books[] → Book → Book.author → Author，成环处应停止展开")
def mutual() -> Author:
    a = Author(id=1, name="鲁迅", books=[])
    b = Book(id=10, title="朝花夕拾", author=a)
    a.books.append(b)
    return a


@router.post("/empty-object", summary="空对象 / 无类型约束的 body", description="请求体为任意 JSON 对象（无属性定义）")
def empty_object(body: dict[str, Any]) -> dict[str, Any]:
    return body


Book.model_rebuild()
Author.model_rebuild()
TreeNode.model_rebuild()
