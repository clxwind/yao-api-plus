"""yao-api-plus 演示应用（丰富版）。

一个纯内存模拟的「企业管理系统」API，覆盖常见 HTTP 方法、参数类型、请求体、
文件/二进制上传、多种状态码、可控延迟慢请求、长描述/长响应、多 Tag 接口等场景，
用于 yao-api-plus 文档前端的长期开发、调试与人工验收。

运行：
    uv run uvicorn example.main:app --port 8000
    # 或：
    uv run python run_example.py

然后浏览器访问 http://localhost:8000/docs/yao-api-plus/ （文档登录：admin / yao123）。

说明：
- 全部数据为进程内存中的模拟数据，重启即复位，不依赖数据库或任何外部服务。
- 普通启动默认不聚合；Compose 聚合演示通过示例专用的
  `YAO_API_PLUS_EXAMPLE_AGGREGATION`（JSON 数组，结构与 `YaoAPI(aggregation=...)` 一致）启用聚合。
- 本文件仅用于演示，不属于 yao_api_plus 库运行时代码，不引入额外运行时依赖。
"""

from __future__ import annotations

import asyncio
import json
import os
from enum import Enum
from pathlib import Path
from typing import Any, Literal

from fastapi import (
    Body,
    FastAPI,
    File,
    Form,
    Header,
    HTTPException,
    Query,
    Request,
    UploadFile,
    status,
)
from fastapi.responses import PlainTextResponse
from pydantic import BaseModel, Field

from example.schema_tests import TAGS as SCHEMA_TEST_TAGS
from example.schema_tests import router as schema_tests_router
from yao_api_plus import YaoAPI, order

app = FastAPI(
    title="企业管理系统 API（演示）",
    version="1.0.0",
    description=(
        "# 企业管理系统 API（演示）\n\n"
        "这是一个用于 **yao-api-plus** 前端开发、调试与人工验收的模拟业务系统，"
        "覆盖用户、角色、部门、商品、订单、文件、系统配置、消息、数据统计等常见模块。\n\n"
        "- 所有接口均为内存模拟数据，重启服务后复位\n"
        "- `慢请求` 分组中的接口支持通过 `delay_ms` 控制响应延迟，用于验证异步请求与接口切换行为\n"
        "- `压力测试` 分组中的接口返回长文本/大列表，用于验证右侧内容区的滚动表现\n"
    ),
)

# ---------------------------------------------------------------------------
# 分组定义（x-yao-api-order 控制文档中的分组顺序）
# ---------------------------------------------------------------------------
app.openapi_tags = [
    {"name": "用户管理", "x-yao-api-order": 1, "description": "用户的增删改查、状态流转与批量操作"},
    {"name": "角色管理", "x-yao-api-order": 2, "description": "角色与权限的分配与查询"},
    {"name": "部门管理", "x-yao-api-order": 3, "description": "组织架构（树形部门）的维护"},
    {"name": "商品管理", "x-yao-api-order": 4, "description": "商品、SKU、库存与上下架"},
    {"name": "订单管理", "x-yao-api-order": 5, "description": "订单的创建、支付、发货与售后"},
    {"name": "文件管理", "x-yao-api-order": 6, "description": "文件上传（multipart 与二进制）、下载与列表"},
    {"name": "系统配置", "x-yao-api-order": 7, "description": "系统参数、字典与开关"},
    {"name": "消息管理", "x-yao-api-order": 8, "description": "站内消息、公告与通知发送"},
    {"name": "数据统计", "x-yao-api-order": 9, "description": "报表与指标统计（含大响应）"},
    {"name": "慢请求", "x-yao-api-order": 10, "description": "可控延迟接口，用于验证异步请求与接口切换"},
    {"name": "压力测试", "x-yao-api-order": 11, "description": "超长文本/大列表响应，用于验证滚动与渲染性能"},
] + SCHEMA_TEST_TAGS

# Schema 特性测试接口（12 个「测试 · xxx」分组），见 example/schema_tests/
app.include_router(schema_tests_router)

# ---------------------------------------------------------------------------
# 通用模型
# ---------------------------------------------------------------------------
TENANT_HEADER_DESC = "租户 ID（从请求头传入，用于多租户场景演示）"
LONG_TEXT = (
    "这是一段用于验证文档滚动、文本换行与长内容渲染的较长说明文字。"
    "在实际业务系统中，接口的描述可能包含使用注意事项、调用频率限制、字段含义、"
    "错误码说明、版本兼容性说明、示例场景以及历史变更记录等信息，篇幅往往较长。"
    "此处故意重复多段文字以模拟真实文档中常见的长描述，便于人工检查右侧内容区的"
    "独立滚动、长段落换行以及代码块/表格在大段文本前后的展示效果。"
)


class UserRole(str, Enum):
    admin = "admin"
    operator = "operator"
    viewer = "viewer"


class UserStatus(str, Enum):
    active = "active"
    disabled = "disabled"
    locked = "locked"


class Gender(str, Enum):
    male = "male"
    female = "female"
    unknown = "unknown"


class OrderStatus(str, Enum):
    pending = "pending"
    paid = "paid"
    shipped = "shipped"
    completed = "completed"
    cancelled = "cancelled"


class DeptType(str, Enum):
    company = "company"
    department = "department"
    team = "team"


class SkuStatus(str, Enum):
    on_sale = "on_sale"
    off_sale = "off_sale"
    draft = "draft"


class MsgChannel(str, Enum):
    in_app = "in_app"
    email = "email"
    sms = "sms"


class ConfigType(str, Enum):
    string = "string"
    number = "number"
    boolean = "boolean"
    json = "json"


class PageMeta(BaseModel):
    page: int = Field(1, ge=1, description="当前页码，从 1 开始")
    page_size: int = Field(20, ge=1, le=100, description="每页条数（1~100）")
    total: int = Field(0, description="满足条件的总记录数")
    total_pages: int = Field(0, description="总页数")


class PageData(BaseModel):
    items: list[Any] = Field(default_factory=list, description="当前页数据列表")
    meta: PageMeta = Field(..., description="分页元信息")


class DepartmentNode(BaseModel):
    """递归部门树节点：children 引用自身，用于验证文档对递归模型的展示。"""

    id: int = Field(..., description="部门 ID")
    name: str = Field(..., description="部门名称")
    parent_id: int | None = Field(None, description="上级部门 ID，顶级部门为 null")
    type: DeptType = Field(..., description="部门类型")
    leader: str | None = Field(None, description="负责人姓名")
    sort: int = Field(0, description="同级排序（越小越靠前）")
    children: list[DepartmentNode] = Field(
        default_factory=list, description="下级部门（递归结构，成环处文档将停止展开）"
    )


class ErrorResponse(BaseModel):
    code: int = Field(..., description="业务错误码")
    message: str = Field(..., description="错误描述")
    detail: str | None = Field(None, description="错误详情（可选，便于排查）")


def page_data(items: list[Any], total: int, page: int, page_size: int) -> dict[str, Any]:
    total_pages = (total + page_size - 1) // page_size if page_size else 0
    return {
        "items": items,
        "meta": {
            "page": page,
            "page_size": page_size,
            "total": total,
            "total_pages": total_pages,
        },
    }


ERROR_RESPONSES: dict[int | str, dict[str, Any]] = {
    400: {"model": ErrorResponse, "description": "请求参数错误"},
    401: {"model": ErrorResponse, "description": "未登录或凭证已失效"},
    403: {"model": ErrorResponse, "description": "无权限访问"},
    404: {"model": ErrorResponse, "description": "资源不存在"},
    422: {"description": "请求体校验失败（FastAPI 自动校验）"},
}


def _paginate(items: list[Any], page: int, page_size: int) -> tuple[list[Any], int]:
    start = (page - 1) * page_size
    return items[start : start + page_size], len(items)


def _find_or_404(rows: list[dict[str, Any]], row_id: int, label: str) -> dict[str, Any]:
    for row in rows:
        if row["id"] == row_id:
            return row
    raise HTTPException(status.HTTP_404_NOT_FOUND, f"{label}不存在（id={row_id}）")


# ---------------------------------------------------------------------------
# 模拟数据
# ---------------------------------------------------------------------------
ROLES: list[dict[str, Any]] = [
    {"id": 1, "name": "超级管理员", "code": "super_admin", "permissions": ["*"]},
    {"id": 2, "name": "运营人员", "code": "operator", "permissions": ["user:read", "order:read", "order:write"]},
    {"id": 3, "name": "只读访客", "code": "viewer", "permissions": ["user:read"]},
]

USERS: list[dict[str, Any]] = [
    {
        "id": i,
        "username": f"user{i:03d}",
        "nickname": f"用户{i:03d}",
        "role": [r["code"] for r in ROLES][i % 3],
        "status": list(UserStatus)[i % 3].value,
        "gender": list(Gender)[i % 3].value,
        "dept_id": (i % 5) + 1,
        "email": f"user{i:03d}@example.com",
        "phone": f"138{i:08d}",
        "created_at": f"2026-01-{(i % 28) + 1:02d}T09:00:00Z",
    }
    for i in range(1, 36)
]

DEPARTMENTS: list[dict[str, Any]] = [
    {"id": 1, "name": "总公司", "parent_id": None, "type": DeptType.company.value, "leader": "张伟", "sort": 1},
    {"id": 2, "name": "研发中心", "parent_id": 1, "type": DeptType.department.value, "leader": "李娜", "sort": 1},
    {"id": 3, "name": "产品部", "parent_id": 2, "type": DeptType.department.value, "leader": "王芳", "sort": 2},
    {"id": 4, "name": "测试部", "parent_id": 2, "type": DeptType.department.value, "leader": "赵强", "sort": 3},
    {"id": 5, "name": "市场部", "parent_id": 1, "type": DeptType.department.value, "leader": "陈静", "sort": 2},
    {"id": 6, "name": "前端组", "parent_id": 3, "type": DeptType.team.value, "leader": "刘洋", "sort": 1},
]

PRODUCTS: list[dict[str, Any]] = [
    {
        "id": i,
        "name": f"商品{i:03d}",
        "category": ["数码", "家电", "服饰", "食品", "图书"][i % 5],
        "price": round(19.9 + i * 3.5, 2),
        "stock": (i * 7) % 200,
        "status": list(SkuStatus)[i % 3].value,
        "tags": ["热销", "推荐"] if i % 2 else ["新品"],
        "description": f"商品{i:03d} 的详细描述。" + LONG_TEXT[:120],
    }
    for i in range(1, 41)
]

ORDERS: list[dict[str, Any]] = [
    {
        "id": 1000 + i,
        "order_no": f"SO2026{i:06d}",
        "user_id": (i % 35) + 1,
        "total_amount": round(99.0 + i * 1.5, 2),
        "status": list(OrderStatus)[i % 5].value,
        "remark": "备用备注" if i % 4 == 0 else None,
        "items": [
            {"product_id": (i % 40) + 1, "quantity": (i % 3) + 1, "unit_price": round(19.9 + i, 2)}
            for _ in range((i % 3) + 1)
        ],
        "created_at": f"2026-02-{(i % 28) + 1:02d}T10:30:00Z",
    }
    for i in range(1, 41)
]

FILES: list[dict[str, Any]] = [
    {
        "id": i,
        "filename": f"sample-{i:02d}.{'png' if i % 2 else 'pdf'}",
        "size": 1024 * (i * 37),
        "content_type": "image/png" if i % 2 else "application/pdf",
        "uploader_id": (i % 5) + 1,
        "created_at": f"2026-03-{(i % 28) + 1:02d}T08:00:00Z",
    }
    for i in range(1, 13)
]

CONFIGS: list[dict[str, Any]] = [
    {"id": 1, "key": "site.name", "name": "站点名称", "type": ConfigType.string.value, "value": "企业管理系统", "description": "显示在页面标题"},
    {"id": 2, "key": "security.password_min_length", "name": "密码最小长度", "type": ConfigType.number.value, "value": 8, "description": "新建用户密码的最小长度"},
    {"id": 3, "key": "feature.new_dashboard", "name": "启用新版仪表盘", "type": ConfigType.boolean.value, "value": True, "description": "灰度开关"},
    {"id": 4, "key": "order.export_columns", "name": "订单导出列", "type": ConfigType.json.value, "value": ["order_no", "status", "total_amount"], "description": "导出 Excel 时包含的列"},
]

MESSAGES: list[dict[str, Any]] = [
    {
        "id": i,
        "title": f"系统公告 {i:02d}",
        "content": f"这是第 {i} 条公告的内容。" + LONG_TEXT[:100],
        "channel": list(MsgChannel)[i % 3].value,
        "read": i % 2 == 0,
        "receiver_id": (i % 5) + 1,
        "created_at": f"2026-04-{(i % 28) + 1:02d}T12:00:00Z",
    }
    for i in range(1, 16)
]

DICTS: dict[str, list[dict[str, Any]]] = {
    "order_status": [{"label": s.value, "value": s.value} for s in OrderStatus],
    "user_status": [{"label": s.value, "value": s.value} for s in UserStatus],
}

STATS_ROWS = [
    {
        "date": f"2026-05-{d:02d}",
        "pv": 1000 + d * 37,
        "uv": 300 + d * 11,
        "order_count": 20 + d * 3,
        "order_amount": round(2000.5 + d * 137.25, 2),
        "new_users": 5 + d,
        "conversion_rate": round(0.01 + d * 0.002, 4),
    }
    for d in range(1, 32)
]

LONG_DOCUMENT = "\n\n".join(
    f"## 第 {i} 节\n\n" + (LONG_TEXT * 2) + f"\n\n- 要点一：第 {i} 节的说明。\n- 要点二：更多细节见下一节。"
    for i in range(1, 9)
)


# ---------------------------------------------------------------------------
# 1. 用户管理
# ---------------------------------------------------------------------------
T = "用户管理"


class UserCreate(BaseModel):
    username: str = Field(
        ...,
        min_length=3,
        max_length=32,
        description="登录用户名（唯一）",
        json_schema_extra={"examples": ["zhang_san", "li_si"]},
    )
    nickname: str = Field(..., min_length=1, max_length=32, description="显示昵称")
    password: str = Field(..., min_length=6, description="登录密码（至少 6 位）")
    role: UserRole = Field(UserRole.viewer, description="用户角色")
    gender: Gender = Field(Gender.unknown, description="性别")
    dept_id: int = Field(..., gt=0, description="所属部门 ID")
    email: str = Field(..., description="邮箱地址")
    phone: str | None = Field(None, description="手机号（可选）")
    remark: str | None = Field(None, description="备注（可选）")


class UserUpdate(BaseModel):
    nickname: str | None = Field(None, min_length=1, max_length=32, description="显示昵称")
    gender: Gender | None = Field(None, description="性别")
    dept_id: int | None = Field(None, gt=0, description="所属部门 ID")
    email: str | None = Field(None, description="邮箱地址")
    phone: str | None = Field(None, description="手机号")
    remark: str | None = Field(None, description="备注")


class UserBatchDelete(BaseModel):
    ids: list[int] = Field(..., min_length=1, description="要删除的用户 ID 列表")


@app.get("/users", tags=[T], summary="分页查询用户", **order(1), responses=ERROR_RESPONSES)
def list_users(
    keyword: str | None = Query(None, description="按用户名/昵称模糊搜索"),
    status_: UserStatus | None = Query(None, alias="status", description="按状态过滤"),
    dept_id: int | None = Query(None, description="按部门过滤"),
    page: int = Query(1, ge=1, description="页码，从 1 开始"),
    page_size: int = Query(20, ge=1, le=100, description="每页条数（1~100）"),
    x_tenant_id: str | None = Header(None, alias="X-Tenant-Id", description=TENANT_HEADER_DESC),
) -> PageData:
    """分页查询用户列表。

    支持关键字、状态、部门过滤。所有过滤条件均为可选，默认返回第 1 页 20 条。
    响应为结构明确的分页模型 `PageData`（`items` + `meta`）。
    """
    rows = USERS
    if keyword:
        rows = [u for u in rows if keyword.lower() in u["username"].lower() or keyword in u["nickname"]]
    if status_:
        rows = [u for u in rows if u["status"] == status_.value]
    if dept_id:
        rows = [u for u in rows if u["dept_id"] == dept_id]
    items, total = _paginate(rows, page, page_size)
    return page_data(items, total, page, page_size)


@app.post("/users/{user_id}/logout", tags=[T], summary="退出登录", **order(9), status_code=204, responses=ERROR_RESPONSES)
def logout_user(user_id: int) -> None:
    """退出登录：成功时返回 204 No Content，无响应体。"""
    _find_or_404(USERS, user_id, "用户")


@app.get("/users/{user_id}", tags=[T], summary="用户详情", **order(2), responses=ERROR_RESPONSES)
def get_user(
    user_id: int,
    with_profile: bool = Query(False, description="是否附带详细资料"),
    x_request_id: str | None = Header(None, alias="X-Request-Id", description="请求追踪 ID（透传）"),
) -> dict[str, Any]:
    """查询单个用户详情。

    - `with_profile=true` 时返回扩展资料（最近登录 IP、登录次数等）
    - 用户不存在时返回 404
    """
    u = _find_or_404(USERS, user_id, "用户")
    if with_profile:
        return {**u, "profile": {"last_login_ip": "10.0.0.1", "login_count": 12, "two_factor_enabled": False}}
    return u


@app.post(
    "/users",
    tags=[T],
    summary="创建用户",
    **order(3),
    status_code=status.HTTP_201_CREATED,
    responses={**ERROR_RESPONSES, 409: {"model": ErrorResponse, "description": "用户名已存在"}},
)
def create_user(
    payload: UserCreate,
    x_tenant_id: str | None = Header(None, alias="X-Tenant-Id", description=TENANT_HEADER_DESC),
) -> dict[str, Any]:
    """创建新用户。

    用户名唯一，重复返回 409。创建成功返回 201 与新用户信息。
    """
    if any(u["username"] == payload.username for u in USERS):
        raise HTTPException(status.HTTP_409_CONFLICT, "用户名已存在")
    new_id = max((u["id"] for u in USERS), default=0) + 1
    user = {
        "id": new_id,
        "username": payload.username,
        "nickname": payload.nickname,
        "role": payload.role.value,
        "status": UserStatus.active.value,
        "gender": payload.gender.value,
        "dept_id": payload.dept_id,
        "email": payload.email,
        "phone": payload.phone,
        "created_at": "2026-05-01T00:00:00Z",
    }
    USERS.append(user)
    return user


@app.put("/users/{user_id}", tags=[T], summary="全量更新用户", **order(4), responses=ERROR_RESPONSES)
def update_user(user_id: int, payload: UserUpdate) -> dict[str, Any]:
    """全量更新用户资料（未传字段视为不修改）。"""
    u = _find_or_404(USERS, user_id, "用户")
    data = payload.model_dump(exclude_unset=True)
    for key, value in data.items():
        u[key] = value.value if isinstance(value, Enum) else value
    return u


@app.patch("/users/{user_id}", tags=[T], summary="局部更新用户", **order(5), responses=ERROR_RESPONSES)
def patch_user(user_id: int, payload: UserUpdate) -> dict[str, Any]:
    """局部更新用户资料，只修改请求体中出现的字段。

    与 PUT 的区别在于语义：PATCH 用于局部修改（例如仅锁定/解锁用户）。
    """
    u = _find_or_404(USERS, user_id, "用户")
    data = payload.model_dump(exclude_unset=True)
    for key, value in data.items():
        u[key] = value.value if isinstance(value, Enum) else value
    return u


@app.delete("/users/{user_id}", tags=[T], summary="删除用户", **order(6), responses=ERROR_RESPONSES)
def delete_user(user_id: int) -> dict[str, Any]:
    """删除用户。已删除的用户再次删除返回 404。"""
    u = _find_or_404(USERS, user_id, "用户")
    USERS.remove(u)
    return {"deleted": True, "id": u["id"]}


@app.post("/users/batch-delete", tags=[T], summary="批量删除用户", **order(7), responses=ERROR_RESPONSES)
def batch_delete_users(payload: UserBatchDelete) -> dict[str, Any]:
    """按 ID 列表批量删除用户，返回成功与失败（不存在）的 ID 列表。"""
    deleted: list[int] = []
    missing: list[int] = []
    for uid in payload.ids:
        target = next((u for u in USERS if u["id"] == uid), None)
        if target:
            USERS.remove(target)
            deleted.append(uid)
        else:
            missing.append(uid)
    return {"deleted": deleted, "missing": missing}


@app.post("/users/{user_id}/status", tags=[T], summary="变更用户状态", **order(8), responses=ERROR_RESPONSES)
def change_user_status(user_id: int, new_status: UserStatus = Body(..., embed=True)) -> dict[str, Any]:
    """变更用户状态（激活 / 停用 / 锁定）。

    请求体为 JSON：`{"new_status": "active"}`。
    """
    u = _find_or_404(USERS, user_id, "用户")
    u["status"] = new_status.value
    return {"id": u["id"], "status": u["status"]}


# ---------------------------------------------------------------------------
# 2. 角色管理
# ---------------------------------------------------------------------------
T = "角色管理"


class RoleCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=32, description="角色名称")
    code: str = Field(..., min_length=2, max_length=32, description="角色编码（唯一）")
    permissions: list[str] = Field(default_factory=list, description="权限编码列表")


class RoleUpdate(BaseModel):
    name: str | None = Field(None, min_length=1, max_length=32)
    permissions: list[str] | None = None


class AssignPermissions(BaseModel):
    user_ids: list[int] = Field(..., min_length=1, description="要分配的用户 ID 列表")
    permissions: list[str] = Field(..., min_length=1, description="权限编码列表")


@app.get("/roles", tags=[T], summary="角色列表", **order(1))
def list_roles(keyword: str | None = Query(None, description="按角色名称/编码模糊搜索")) -> list[dict[str, Any]]:
    """查询全部角色（不带分页）。"""
    if not keyword:
        return ROLES
    kw = keyword.lower()
    return [r for r in ROLES if kw in r["name"].lower() or kw in r["code"].lower()]


@app.get("/roles/{role_id}", tags=[T], summary="角色详情", **order(2), responses=ERROR_RESPONSES)
def get_role(role_id: int) -> dict[str, Any]:
    """查询单个角色及其权限。不存在返回 404。"""
    return _find_or_404(ROLES, role_id, "角色")


@app.post("/roles", tags=[T], summary="创建角色", **order(3), status_code=status.HTTP_201_CREATED)
def create_role(payload: RoleCreate) -> dict[str, Any]:
    """创建新角色。角色编码重复时返回 409。"""
    if any(r["code"] == payload.code for r in ROLES):
        raise HTTPException(status.HTTP_409_CONFLICT, "角色编码已存在")
    role = {"id": max((r["id"] for r in ROLES), default=0) + 1, **payload.model_dump()}
    ROLES.append(role)
    return role


@app.put("/roles/{role_id}", tags=[T], summary="更新角色", **order(4), responses=ERROR_RESPONSES)
def update_role(role_id: int, payload: RoleUpdate) -> dict[str, Any]:
    """更新角色名称或权限列表。"""
    r = _find_or_404(ROLES, role_id, "角色")
    data = payload.model_dump(exclude_unset=True)
    r.update(data)
    return r


@app.delete("/roles/{role_id}", tags=[T], summary="删除角色", **order(5), responses=ERROR_RESPONSES)
def delete_role(role_id: int) -> dict[str, Any]:
    """删除角色。内置的超级管理员角色不允许删除（返回 403）。"""
    r = _find_or_404(ROLES, role_id, "角色")
    if r["code"] == "super_admin":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "内置超级管理员角色不允许删除")
    ROLES.remove(r)
    return {"deleted": True, "id": r["id"]}


@app.post("/roles/{role_id}/permissions", tags=[T], summary="为角色分配权限", **order(6), responses=ERROR_RESPONSES)
def assign_role_permissions(role_id: int, payload: AssignPermissions) -> dict[str, Any]:
    """为指定角色下的若干用户批量分配权限。"""
    r = _find_or_404(ROLES, role_id, "角色")
    for perm in payload.permissions:
        if perm not in r["permissions"]:
            r["permissions"].append(perm)
    return {"role_id": r["id"], "permissions": r["permissions"], "user_ids": payload.user_ids}


@app.get("/roles/{role_id}/users", tags=[T], summary="角色下的用户", **order(7), responses=ERROR_RESPONSES)
def list_role_users(role_id: int) -> list[dict[str, Any]]:
    """查询拥有该角色的全部用户。"""
    r = _find_or_404(ROLES, role_id, "角色")
    return [{"id": u["id"], "username": u["username"], "nickname": u["nickname"]} for u in USERS if u["role"] == r["code"]]


# ---------------------------------------------------------------------------
# 3. 部门管理
# ---------------------------------------------------------------------------
T = "部门管理"


class DepartmentCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=32, description="部门名称")
    # 必填但允许为 null：顶级部门必须显式传 null（用于验证「必填」与「可空」是两个独立概念）
    parent_id: int | None = Field(..., description="上级部门 ID；顶级部门必须显式传 null")
    type: DeptType = Field(DeptType.department, description="部门类型")
    leader: str | None = Field(None, description="负责人姓名")
    sort: int = Field(0, ge=0, description="同级排序（越小越靠前）")


class DepartmentUpdate(BaseModel):
    name: str | None = Field(None, min_length=1, max_length=32)
    parent_id: int | None = None
    leader: str | None = None
    sort: int | None = Field(None, ge=0)


@app.get("/departments", tags=[T], summary="部门列表", **order(1))
def list_departments(parent_id: int | None = Query(None, description="按上级部门过滤")) -> list[dict[str, Any]]:
    """查询部门列表，可通过 parent_id 过滤某一级部门。"""
    if parent_id is None:
        return DEPARTMENTS
    return [d for d in DEPARTMENTS if d["parent_id"] == parent_id]


@app.get("/departments/tree", tags=[T], summary="部门树", **order(2))
def department_tree() -> list[DepartmentNode]:
    """返回完整的树形组织架构（递归模型 `DepartmentNode`，children 引用自身）。"""

    def build(pid: int | None) -> list[dict[str, Any]]:
        nodes = []
        for d in sorted((x for x in DEPARTMENTS if x["parent_id"] == pid), key=lambda x: x["sort"]):
            nodes.append({**d, "children": build(d["id"])})
        return nodes

    return build(None)


@app.get("/departments/{dept_id}", tags=[T], summary="部门详情", **order(3), responses=ERROR_RESPONSES)
def get_department(dept_id: int) -> dict[str, Any]:
    """查询单个部门详情。"""
    return _find_or_404(DEPARTMENTS, dept_id, "部门")


@app.post("/departments", tags=[T], summary="创建部门", **order(4), status_code=status.HTTP_201_CREATED)
def create_department(payload: DepartmentCreate) -> dict[str, Any]:
    """创建新部门。parent_id 为 null 表示顶级部门。"""
    dept = {"id": max((d["id"] for d in DEPARTMENTS), default=0) + 1, **payload.model_dump(exclude={"type"}), "type": payload.type.value}
    DEPARTMENTS.append(dept)
    return dept


@app.put("/departments/{dept_id}", tags=[T], summary="更新部门", **order(5), responses=ERROR_RESPONSES)
def update_department(dept_id: int, payload: DepartmentUpdate) -> dict[str, Any]:
    """更新部门信息。"""
    d = _find_or_404(DEPARTMENTS, dept_id, "部门")
    d.update(payload.model_dump(exclude_unset=True))
    return d


@app.delete("/departments/{dept_id}", tags=[T], summary="删除部门", **order(6), responses=ERROR_RESPONSES)
def delete_department(dept_id: int) -> dict[str, Any]:
    """删除部门。若存在下级部门或在职用户则拒绝（返回 400）。"""
    d = _find_or_404(DEPARTMENTS, dept_id, "部门")
    if any(x["parent_id"] == dept_id for x in DEPARTMENTS):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "存在下级部门，无法删除")
    if any(u["dept_id"] == dept_id for u in USERS):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "部门下存在用户，无法删除")
    DEPARTMENTS.remove(d)
    return {"deleted": True, "id": d["id"]}


# ---------------------------------------------------------------------------
# 4. 商品管理
# ---------------------------------------------------------------------------
T = "商品管理"


class ProductCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=64, description="商品名称")
    category: str = Field(..., description="商品分类")
    price: float = Field(..., gt=0, description="售价（元）")
    stock: int = Field(0, ge=0, description="初始库存")
    status: SkuStatus = Field(SkuStatus.draft, description="上架状态")
    tags: list[str] = Field(default_factory=list, description="商品标签")
    description: str | None = Field(None, description="商品详细描述")


class ProductUpdate(BaseModel):
    name: str | None = None
    category: str | None = None
    price: float | None = Field(None, gt=0)
    stock: int | None = Field(None, ge=0)
    status: SkuStatus | None = None
    tags: list[str] | None = None
    description: str | None = None


class StockAdjust(BaseModel):
    delta: int = Field(..., description="库存变化量（正数入库，负数出库）")
    reason: str | None = Field(None, description="调整原因")


@app.get("/products", tags=[T], summary="分页查询商品", **order(1), responses=ERROR_RESPONSES)
def list_products(
    keyword: str | None = Query(None, description="按商品名称模糊搜索"),
    category: str | None = Query(None, description="按分类过滤"),
    status_: SkuStatus | None = Query(None, alias="status", description="按上架状态过滤"),
    min_price: float | None = Query(None, ge=0, description="最低价"),
    max_price: float | None = Query(None, ge=0, description="最高价"),
    sort: Literal["id", "price", "stock"] = Query("id", description="排序字段：id / price / stock"),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
) -> PageData:
    """分页查询商品，支持多条件组合过滤与排序。

    过滤条件均可选；`sort` 仅允许 `id`、`price`、`stock` 三种取值。
    """
    rows = PRODUCTS
    if keyword:
        rows = [p for p in rows if keyword in p["name"]]
    if category:
        rows = [p for p in rows if p["category"] == category]
    if status_:
        rows = [p for p in rows if p["status"] == status_.value]
    if min_price is not None:
        rows = [p for p in rows if p["price"] >= min_price]
    if max_price is not None:
        rows = [p for p in rows if p["price"] <= max_price]
    rows = sorted(rows, key=lambda p: p[sort])
    items, total = _paginate(rows, page, page_size)
    return page_data(items, total, page, page_size)


@app.get("/products/{product_id}", tags=[T], summary="商品详情", **order(2), responses=ERROR_RESPONSES)
def get_product(product_id: int) -> dict[str, Any]:
    """查询单个商品详情。"""
    return _find_or_404(PRODUCTS, product_id, "商品")


@app.post("/products", tags=[T], summary="创建商品", **order(3), status_code=status.HTTP_201_CREATED)
def create_product(payload: ProductCreate) -> dict[str, Any]:
    """创建新商品（默认为草稿状态）。"""
    product = {"id": max((p["id"] for p in PRODUCTS), default=0) + 1, **payload.model_dump()}
    product["status"] = payload.status.value
    PRODUCTS.append(product)
    return product


@app.put("/products/{product_id}", tags=[T], summary="全量更新商品", **order(4), responses=ERROR_RESPONSES)
def update_product(product_id: int, payload: ProductUpdate) -> dict[str, Any]:
    """全量更新商品信息。"""
    p = _find_or_404(PRODUCTS, product_id, "商品")
    data = payload.model_dump(exclude_unset=True)
    for key, value in data.items():
        p[key] = value.value if isinstance(value, Enum) else value
    return p


@app.patch("/products/{product_id}", tags=[T], summary="局部更新商品", **order(5), responses=ERROR_RESPONSES)
def patch_product(product_id: int, payload: ProductUpdate) -> dict[str, Any]:
    """局部更新商品信息（例如仅调整价格）。"""
    p = _find_or_404(PRODUCTS, product_id, "商品")
    data = payload.model_dump(exclude_unset=True)
    for key, value in data.items():
        p[key] = value.value if isinstance(value, Enum) else value
    return p


@app.delete("/products/{product_id}", tags=[T], summary="删除商品", **order(6), responses=ERROR_RESPONSES)
def delete_product(product_id: int) -> dict[str, Any]:
    """删除商品。在售商品不允许删除（返回 400）。"""
    p = _find_or_404(PRODUCTS, product_id, "商品")
    if p["status"] == SkuStatus.on_sale.value:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "在售商品不允许删除，请先下架")
    PRODUCTS.remove(p)
    return {"deleted": True, "id": p["id"]}


@app.post("/products/{product_id}/stock", tags=[T], summary="调整库存", **order(7), responses=ERROR_RESPONSES)
def adjust_stock(product_id: int, payload: StockAdjust) -> dict[str, Any]:
    """调整商品库存（正数入库，负数出库）。库存不足时返回 400。"""
    p = _find_or_404(PRODUCTS, product_id, "商品")
    new_stock = p["stock"] + payload.delta
    if new_stock < 0:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, f"库存不足（当前 {p['stock']}）")
    p["stock"] = new_stock
    return {"id": p["id"], "stock": p["stock"], "reason": payload.reason}


@app.post("/products/{product_id}/on-sale", tags=[T], summary="商品上架", **order(8), responses=ERROR_RESPONSES)
def on_sale(product_id: int) -> dict[str, Any]:
    """商品上架。库存为 0 时返回 400。"""
    p = _find_or_404(PRODUCTS, product_id, "商品")
    if p["stock"] <= 0:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "库存为 0，无法上架")
    p["status"] = SkuStatus.on_sale.value
    return p


@app.post("/products/{product_id}/off-sale", tags=[T], summary="商品下架", **order(9), responses=ERROR_RESPONSES)
def off_sale(product_id: int) -> dict[str, Any]:
    """商品下架。"""
    p = _find_or_404(PRODUCTS, product_id, "商品")
    p["status"] = SkuStatus.off_sale.value
    return p


# ---------------------------------------------------------------------------
# 5. 订单管理
# ---------------------------------------------------------------------------
T = "订单管理"


class OrderItemIn(BaseModel):
    product_id: int = Field(..., gt=0, description="商品 ID")
    quantity: int = Field(..., ge=1, description="购买数量")


class OrderCreate(BaseModel):
    user_id: int = Field(..., gt=0, description="下单用户 ID")
    remark: str | None = Field(None, max_length=200, description="订单备注")
    items: list[OrderItemIn] = Field(..., min_length=1, description="订单明细（至少 1 项）")


class OrderShip(BaseModel):
    carrier: str = Field(..., description="物流公司，如 顺丰 / 中通")
    tracking_no: str = Field(..., min_length=6, description="物流单号")


@app.get("/orders", tags=[T], summary="分页查询订单", **order(1), responses=ERROR_RESPONSES)
def list_orders(
    order_no: str | None = Query(None, description="按订单号精确查询"),
    status_: OrderStatus | None = Query(None, alias="status", description="按订单状态过滤"),
    user_id: int | None = Query(None, description="按用户过滤"),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
) -> PageData:
    """分页查询订单，支持订单号、状态、用户过滤。"""
    rows = ORDERS
    if order_no:
        rows = [o for o in rows if o["order_no"] == order_no]
    if status_:
        rows = [o for o in rows if o["status"] == status_.value]
    if user_id:
        rows = [o for o in rows if o["user_id"] == user_id]
    items, total = _paginate(rows, page, page_size)
    return page_data(items, total, page, page_size)


@app.get("/orders/{order_id}", tags=[T], summary="订单详情", **order(2), responses=ERROR_RESPONSES)
def get_order(order_id: int) -> dict[str, Any]:
    """查询单个订单详情（含明细）。"""
    return _find_or_404(ORDERS, order_id, "订单")


@app.post("/orders", tags=[T], summary="创建订单", **order(3), status_code=status.HTTP_201_CREATED, responses=ERROR_RESPONSES)
def create_order(payload: OrderCreate) -> dict[str, Any]:
    """创建订单。

    会校验商品存在性与库存；任一商品库存不足则返回 400。
    """
    _find_or_404(USERS, payload.user_id, "用户")
    lines = []
    for item in payload.items:
        product = _find_or_404(PRODUCTS, item.product_id, "商品")
        if product["stock"] < item.quantity:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, f"商品 {product['name']} 库存不足")
        lines.append({"product_id": item.product_id, "quantity": item.quantity, "unit_price": product["price"]})
    total_amount = round(sum(line["unit_price"] * line["quantity"] for line in lines), 2)
    order = {
        "id": max((o["id"] for o in ORDERS), default=1000) + 1,
        "order_no": f"SO2026{max((o['id'] for o in ORDERS), default=1000) + 1:06d}",
        "user_id": payload.user_id,
        "total_amount": total_amount,
        "status": OrderStatus.pending.value,
        "remark": payload.remark,
        "items": lines,
        "created_at": "2026-05-01T00:00:00Z",
    }
    ORDERS.append(order)
    return order


@app.post("/orders/{order_id}/pay", tags=[T], summary="订单支付", **order(4), responses=ERROR_RESPONSES)
def pay_order(order_id: int) -> dict[str, Any]:
    """支付订单。仅待支付订单可支付，否则返回 400。"""
    o = _find_or_404(ORDERS, order_id, "订单")
    if o["status"] != OrderStatus.pending.value:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, f"当前状态 {o['status']} 不允许支付")
    o["status"] = OrderStatus.paid.value
    return {"order_id": o["id"], "status": o["status"], "paid_at": "2026-05-01T01:00:00Z"}


@app.post("/orders/{order_id}/ship", tags=[T], summary="订单发货", **order(5), responses=ERROR_RESPONSES)
def ship_order(order_id: int, payload: OrderShip) -> dict[str, Any]:
    """订单发货（需填写物流信息）。仅已支付订单可发货。"""
    o = _find_or_404(ORDERS, order_id, "订单")
    if o["status"] != OrderStatus.paid.value:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, f"当前状态 {o['status']} 不允许发货")
    o["status"] = OrderStatus.shipped.value
    o["shipping"] = payload.model_dump()
    return o


@app.post("/orders/{order_id}/cancel", tags=[T], summary="取消订单", **order(6), responses=ERROR_RESPONSES)
def cancel_order(order_id: int) -> dict[str, Any]:
    """取消订单。待支付订单可直接取消，其他状态返回 400。"""
    o = _find_or_404(ORDERS, order_id, "订单")
    if o["status"] != OrderStatus.pending.value:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, f"当前状态 {o['status']} 不允许取消")
    o["status"] = OrderStatus.cancelled.value
    return o


@app.delete("/orders/{order_id}", tags=[T], summary="删除订单", **order(7), responses=ERROR_RESPONSES)
def delete_order(order_id: int) -> dict[str, Any]:
    """删除订单。仅已取消的订单可删除。"""
    o = _find_or_404(ORDERS, order_id, "订单")
    if o["status"] != OrderStatus.cancelled.value:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "仅已取消的订单允许删除")
    ORDERS.remove(o)
    return {"deleted": True, "id": o["id"]}


# ---------------------------------------------------------------------------
# 6. 文件管理
# ---------------------------------------------------------------------------
T = "文件管理"


@app.get("/files", tags=[T], summary="文件列表", **order(1))
def list_files(
    content_type: str | None = Query(None, description="按 Content-Type 过滤，如 image/png"),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
) -> dict[str, Any]:
    """分页查询已上传的文件记录。"""
    rows = FILES if not content_type else [f for f in FILES if f["content_type"] == content_type]
    items, total = _paginate(rows, page, page_size)
    return page_data(items, total, page, page_size)


# 注意：静态路径（/files/upload、/files/binary）必须声明在动态路径（/files/{file_id}）之前，
# 否则 "upload" 会被当作 file_id 解析。
@app.post("/files/upload", tags=[T], summary="上传文件（multipart/form-data）", **order(3), status_code=status.HTTP_201_CREATED)
async def upload_file(
    file: UploadFile = File(..., description="要上传的文件（任意类型）"),
    category: str = Form("default", description="文件分类，如 avatar / document / attachment"),
    is_public: bool = Form(False, description="是否公开可见"),
) -> dict[str, Any]:
    """通过 multipart/form-data 上传文件。

    除文件本身外，还可携带 `category` 与 `is_public` 两个表单字段。
    """
    content = await file.read()
    record = {
        "id": max((f["id"] for f in FILES), default=0) + 1,
        "filename": file.filename or "unnamed",
        "size": len(content),
        "content_type": file.content_type or "application/octet-stream",
        "uploader_id": 1,
        "category": category,
        "is_public": is_public,
        "created_at": "2026-05-01T00:00:00Z",
    }
    FILES.append(record)
    return record


@app.post(
    "/files/binary",
    tags=[T],
    summary="上传二进制（application/octet-stream）",
    status_code=status.HTTP_201_CREATED,
    openapi_extra={
        "x-yao-api-order": 4,
        "requestBody": {
            "required": True,
            "description": "原始二进制内容（请求体整体即文件内容，非 multipart）",
            "content": {"application/octet-stream": {"schema": {"type": "string", "format": "binary"}}},
        }
    },
)
async def upload_binary(
    request: Request,
    filename: str = Query("blob.bin", description="保存使用的文件名"),
) -> dict[str, Any]:
    """直接以 application/octet-stream 方式上传二进制内容。

    请求体整体即文件原始字节（非 multipart），服务端直接读取原始请求体并记录元信息。
    在文档调试区选择请求体模式 `binary` 后选择文件即可发送。
    """
    payload = await request.body()
    record = {
        "id": max((f["id"] for f in FILES), default=0) + 1,
        "filename": filename,
        "size": len(payload),
        "content_type": "application/octet-stream",
        "uploader_id": 1,
        "created_at": "2026-05-01T00:00:00Z",
    }
    FILES.append(record)
    return record


@app.get("/files/{file_id}", tags=[T], summary="文件详情", **order(2), responses=ERROR_RESPONSES)
def get_file(file_id: int) -> dict[str, Any]:
    """查询文件元信息。"""
    return _find_or_404(FILES, file_id, "文件")


@app.delete("/files/{file_id}", tags=[T], summary="删除文件", **order(5), responses=ERROR_RESPONSES)
def delete_file(file_id: int) -> dict[str, Any]:
    """删除文件记录。"""
    f = _find_or_404(FILES, file_id, "文件")
    FILES.remove(f)
    return {"deleted": True, "id": f["id"]}


@app.get("/files/{file_id}/download", tags=[T], summary="下载文件", **order(6), responses={**ERROR_RESPONSES, 200: {"content": {"text/plain": {}}}})
def download_file(file_id: int) -> Any:
    """下载文件（演示环境返回一段纯文本占位内容）。"""
    f = _find_or_404(FILES, file_id, "文件")
    return PlainTextResponse(f"[演示文件] {f['filename']}（{f['size']} 字节）")


# ---------------------------------------------------------------------------
# 7. 系统配置
# ---------------------------------------------------------------------------
T = "系统配置"


class ConfigUpdate(BaseModel):
    value: Any = Field(..., description="配置值，类型需与配置项的 type 一致")
    description: str | None = Field(None, description="配置说明")


@app.get("/configs", tags=[T], summary="配置列表", **order(1))
def list_configs(type_: ConfigType | None = Query(None, alias="type", description="按配置类型过滤")) -> list[dict[str, Any]]:
    """查询全部系统配置。"""
    if not type_:
        return CONFIGS
    return [c for c in CONFIGS if c["type"] == type_.value]


@app.get("/configs/{config_id}", tags=[T], summary="配置详情", **order(2), responses=ERROR_RESPONSES)
def get_config(config_id: int) -> dict[str, Any]:
    """查询单个配置项。"""
    return _find_or_404(CONFIGS, config_id, "配置")


@app.put("/configs/{config_id}", tags=[T], summary="更新配置", **order(3), responses=ERROR_RESPONSES)
def update_config(config_id: int, payload: ConfigUpdate) -> dict[str, Any]:
    """更新配置值。value 类型需与配置项类型一致，否则返回 400。"""
    c = _find_or_404(CONFIGS, config_id, "配置")
    expected = {ConfigType.string.value: str, ConfigType.number.value: int, ConfigType.boolean.value: bool}
    if c["type"] in expected and not isinstance(payload.value, expected[c["type"]]):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, f"配置项类型为 {c['type']}，value 类型不匹配")
    c["value"] = payload.value
    if payload.description is not None:
        c["description"] = payload.description
    return c


@app.get("/dicts/{dict_code}", tags=[T], summary="查询字典", **order(4), responses=ERROR_RESPONSES)
def get_dict(dict_code: str) -> list[dict[str, Any]]:
    """按字典编码查询数据字典（如 order_status / user_status）。未知编码返回 404。"""
    if dict_code not in DICTS:
        raise HTTPException(status.HTTP_404_NOT_FOUND, f"字典 {dict_code} 不存在")
    return DICTS[dict_code]


@app.get("/configs/features/{feature_key}", tags=[T], summary="功能开关状态", **order(5), responses=ERROR_RESPONSES)
def feature_flag(feature_key: str) -> dict[str, Any]:
    """查询功能开关是否启用。不存在返回 404。"""
    c = next((x for x in CONFIGS if x["key"] == feature_key and x["type"] == ConfigType.boolean.value), None)
    if not c:
        raise HTTPException(status.HTTP_404_NOT_FOUND, f"功能开关 {feature_key} 不存在")
    return {"key": c["key"], "enabled": bool(c["value"])}


# ---------------------------------------------------------------------------
# 8. 消息管理
# ---------------------------------------------------------------------------
T = "消息管理"


class MessageSend(BaseModel):
    receiver_ids: list[int] = Field(..., min_length=1, description="接收用户 ID 列表")
    channel: MsgChannel = Field(MsgChannel.in_app, description="发送渠道")
    title: str = Field(..., min_length=1, max_length=64, description="消息标题")
    content: str = Field(..., min_length=1, description="消息内容（支持换行）")


@app.get("/messages", tags=[T], summary="消息列表", **order(1))
def list_messages(
    read: bool | None = Query(None, description="按已读/未读过滤"),
    channel: MsgChannel | None = Query(None, description="按渠道过滤"),
) -> list[dict[str, Any]]:
    """查询当前用户的消息（演示中固定为用户 1）。"""
    rows = [m for m in MESSAGES if m["receiver_id"] == 1]
    if read is not None:
        rows = [m for m in rows if m["read"] == read]
    if channel:
        rows = [m for m in rows if m["channel"] == channel.value]
    return rows


@app.get("/messages/{message_id}", tags=[T], summary="消息详情", **order(2), responses=ERROR_RESPONSES)
def get_message(message_id: int) -> dict[str, Any]:
    """查询单条消息详情。"""
    return _find_or_404(MESSAGES, message_id, "消息")


@app.post("/messages", tags=[T], summary="发送消息", **order(3), status_code=status.HTTP_201_CREATED, responses=ERROR_RESPONSES)
def send_message(payload: MessageSend) -> dict[str, Any]:
    """向若干用户发送消息。接收用户不存在时返回 404。"""
    for uid in payload.receiver_ids:
        _find_or_404(USERS, uid, "用户")
    created = []
    for uid in payload.receiver_ids:
        msg = {
            "id": max((m["id"] for m in MESSAGES), default=0) + 1 + len(created),
            "title": payload.title,
            "content": payload.content,
            "channel": payload.channel.value,
            "read": False,
            "receiver_id": uid,
            "created_at": "2026-05-01T00:00:00Z",
        }
        MESSAGES.append(msg)
        created.append(msg)
    return {"sent": len(created), "messages": created}


@app.post("/messages/{message_id}/read", tags=[T], summary="标记消息已读", **order(4), responses=ERROR_RESPONSES)
def mark_message_read(message_id: int) -> dict[str, Any]:
    """将消息标记为已读。"""
    m = _find_or_404(MESSAGES, message_id, "消息")
    m["read"] = True
    return m


@app.post("/messages/read-all", tags=[T], summary="全部标记已读", **order(5))
def mark_all_read() -> dict[str, Any]:
    """将当前用户（演示中固定为用户 1）的全部未读消息标记为已读。"""
    count = 0
    for m in MESSAGES:
        if m["receiver_id"] == 1 and not m["read"]:
            m["read"] = True
            count += 1
    return {"marked": count}


@app.delete("/messages/{message_id}", tags=[T], summary="删除消息", **order(6), responses=ERROR_RESPONSES)
def delete_message(message_id: int) -> dict[str, Any]:
    """删除消息。"""
    m = _find_or_404(MESSAGES, message_id, "消息")
    MESSAGES.remove(m)
    return {"deleted": True, "id": m["id"]}


# ---------------------------------------------------------------------------
# 9. 数据统计
# ---------------------------------------------------------------------------
T = "数据统计"


@app.get("/stats/daily", tags=[T], summary="每日指标统计", **order(1))
def stats_daily(
    month: str = Query("2026-05", description="统计月份，格式 YYYY-MM"),
    limit: int = Query(31, ge=1, le=31, description="返回天数"),
) -> list[dict[str, Any]]:
    """返回指定月份每天的 PV / UV / 订单数 / 订单金额 / 新增用户等指标。"""
    return STATS_ROWS[:limit]


@app.get(
    "/stats/summary",
    tags=[T],
    summary="汇总指标",
    **order(2),
    responses={
        200: {
            "description": "汇总指标",
            "content": {
                "application/json": {
                    # 显式声明的示例：文档页会标记为「OpenAPI 声明」，区别于自动生成
                    "example": {
                        "total_users": 35,
                        "total_orders": 40,
                        "total_products": 40,
                        "total_order_amount": 5220.0,
                        "pending_orders": 8,
                    }
                }
            },
        }
    },
)
def stats_summary() -> dict[str, Any]:
    """返回总体汇总指标（响应在 OpenAPI 中显式声明了 example）。"""
    return {
        "total_users": len(USERS),
        "total_orders": len(ORDERS),
        "total_products": len(PRODUCTS),
        "total_order_amount": round(sum(o["total_amount"] for o in ORDERS), 2),
        "pending_orders": sum(1 for o in ORDERS if o["status"] == OrderStatus.pending.value),
    }


@app.get("/stats/sales-trend", tags=[T], summary="销售趋势", **order(3))
def sales_trend(
    granularity: Literal["day", "week", "month"] = Query("day", description="聚合粒度：day / week / month"),
    metric: Literal["order_amount", "order_count"] = Query("order_amount", description="指标：order_amount / order_count"),
) -> list[dict[str, Any]]:
    """返回销售趋势（演示中仅按天返回，week/month 返回同样数据的聚合示意）。"""
    rows = STATS_ROWS
    if metric == "order_count":
        return [{"date": r["date"], "value": r["order_count"]} for r in rows]
    return [{"date": r["date"], "value": r["order_amount"]} for r in rows]


@app.get("/stats/category-distribution", tags=[T], summary="商品分类分布", **order(4))
def category_distribution() -> list[dict[str, Any]]:
    """统计各分类商品数量与库存占比。"""
    result: dict[str, dict[str, Any]] = {}
    for p in PRODUCTS:
        bucket = result.setdefault(p["category"], {"category": p["category"], "count": 0, "stock": 0})
        bucket["count"] += 1
        bucket["stock"] += p["stock"]
    return list(result.values())


# ---------------------------------------------------------------------------
# 10. 慢请求
# ---------------------------------------------------------------------------
T = "慢请求"


async def _delay(ms: int) -> None:
    await asyncio.sleep(max(ms, 0) / 1000)


@app.get("/slow/echo", tags=[T], summary="延迟回显（GET）", **order(1))
async def slow_echo(
    delay_ms: int = Query(2000, ge=0, le=30000, description="延迟毫秒数（0~30000）"),
    message: str = Query("pong", description="要回显的内容"),
) -> dict[str, Any]:
    """等待 `delay_ms` 毫秒后原样返回 `message`。

    用于验证：请求在途时切换接口标签页，响应不会串到其他接口；以及同接口连续发送时旧请求被中止。
    """
    await _delay(delay_ms)
    return {"message": message, "delay_ms": delay_ms}


@app.post("/slow/process", tags=[T], summary="延迟处理（POST）", **order(2))
async def slow_process(
    delay_ms: int = Query(2000, ge=0, le=30000, description="延迟毫秒数"),
    payload: dict[str, Any] = None,
) -> dict[str, Any]:
    """等待 `delay_ms` 毫秒后返回处理结果，用于验证带请求体的慢请求。"""
    await _delay(delay_ms)
    return {"received": payload, "delay_ms": delay_ms, "processed": True}


@app.get("/slow/stream-lines", tags=[T], summary="分块长文本（慢响应）", **order(3))
async def slow_long_text(
    delay_ms: int = Query(1000, ge=0, le=30000, description="延迟毫秒数"),
    paragraphs: int = Query(20, ge=1, le=200, description="返回段落数"),
) -> dict[str, Any]:
    """延迟后返回包含多个段落的长文本，用于验证长响应体渲染与滚动。"""
    await _delay(delay_ms)
    return {
        "delay_ms": delay_ms,
        "paragraphs": [f"第 {i} 段：" + LONG_TEXT for i in range(1, paragraphs + 1)],
    }


# ---------------------------------------------------------------------------
# 11. 压力测试
# ---------------------------------------------------------------------------
T = "压力测试"


@app.get("/stress/long-document", tags=[T], summary="超长 Markdown 文档", **order(1))
def stress_long_document() -> dict[str, Any]:
    """返回超长 Markdown 文本。

    接口描述本身也较长，用于验证右侧内容区的独立滚动、长段落换行与渲染性能。
    """
    return {"title": "超长文档", "content": LONG_DOCUMENT}


@app.get("/stress/big-list", tags=[T], summary="大列表响应", **order(2))
def stress_big_list(
    count: int = Query(500, ge=1, le=5000, description="返回记录数（1~5000）"),
) -> list[dict[str, Any]]:
    """返回 `count` 条模拟记录，用于验证大响应体的渲染与滚动。"""
    return [
        {"id": i, "name": f"记录 {i}", "value": round(i * 1.5, 2), "flag": i % 2 == 0, "note": LONG_TEXT[:40]}
        for i in range(1, count + 1)
    ]


@app.get("/stress/pagination", tags=[T], summary="深分页响应", **order(3))
def stress_pagination(
    page: int = Query(1, ge=1, le=10000, description="页码（最大 10000）"),
    page_size: int = Query(50, ge=1, le=200, description="每页条数（最大 200）"),
) -> dict[str, Any]:
    """模拟深分页（总数固定为 100 万条），用于验证分页控件与响应结构。"""
    total = 1_000_000
    items = [{"id": (page - 1) * page_size + i, "name": f"记录 {(page - 1) * page_size + i}"} for i in range(1, page_size + 1)]
    return page_data(items, total, page, page_size)


@app.get("/stress/wide-row", tags=[T], summary="宽行记录（多字段）", **order(4))
def stress_wide_row(count: int = Query(20, ge=1, le=200, description="返回记录数")) -> list[dict[str, Any]]:
    """返回每条包含 20+ 字段的宽记录，用于验证表格/JSON 的横向滚动。"""
    return [
        {
            **{f"field_{j:02d}": f"值 {i}-{j}" for j in range(1, 21)},
            "id": i,
            "description": LONG_TEXT,
        }
        for i in range(1, count + 1)
    ]


@app.get("/stress/error-cases", tags=[T], summary="按参数返回不同错误码", **order(5), responses={
    **ERROR_RESPONSES,
    500: {"model": ErrorResponse, "description": "服务器内部错误"},
    503: {"model": ErrorResponse, "description": "服务不可用"},
})
def stress_error_cases(
    code: int = Query(400, description="要返回的 HTTP 状态码：400 / 401 / 403 / 404 / 500 / 503"),
) -> dict[str, Any]:
    """根据 `code` 参数返回对应的错误状态码，用于验证调试区对不同状态码的展示。"""
    allowed = {400, 401, 403, 404, 500, 503}
    if code not in allowed:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, f"仅支持 {sorted(allowed)}")
    raise HTTPException(code, f"演示错误：HTTP {code}")


# ---------------------------------------------------------------------------
# 12. 多标签（同一接口属于多个分组）
# ---------------------------------------------------------------------------
@app.get(
    "/search",
    tags=["用户管理", "商品管理", "订单管理"],
    summary="全局搜索（用户 / 商品 / 订单）",
    **order(99),
    responses=ERROR_RESPONSES,
)
def global_search(
    q: str = Query(..., min_length=1, description="搜索关键字"),
    scope: list[str] = Query(["user", "product", "order"], description="搜索范围，可多选：user / product / order"),
) -> dict[str, Any]:
    """同时属于「用户管理」「商品管理」「订单管理」三个分组的接口，用于验证多 Tag 展示。

    返回各范围内匹配的数量与样例数据。
    """
    kw = q.lower()
    result: dict[str, Any] = {"keyword": q}
    if "user" in scope:
        hits = [u for u in USERS if kw in u["username"].lower() or kw in u["nickname"]]
        result["users"] = {"count": len(hits), "items": hits[:5]}
    if "product" in scope:
        hits = [p for p in PRODUCTS if kw in p["name"].lower()]
        result["products"] = {"count": len(hits), "items": hits[:5]}
    if "order" in scope:
        hits = [o for o in ORDERS if kw in o["order_no"].lower()]
        result["orders"] = {"count": len(hits), "items": hits[:5]}
    return result


@app.get(
    "/dashboard/overview",
    tags=["数据统计", "系统配置"],
    summary="仪表盘概览（跨分组）",
    **order(98),
)
def dashboard_overview() -> dict[str, Any]:
    """同时属于「数据统计」与「系统配置」两个分组，返回仪表盘概览数据。"""
    return {
        "stats": {
            "total_users": len(USERS),
            "total_orders": len(ORDERS),
            "total_products": len(PRODUCTS),
        },
        "features": [
            {"key": c["key"], "enabled": bool(c["value"])}
            for c in CONFIGS
            if c["type"] == ConfigType.boolean.value
        ],
    }


# ---------------------------------------------------------------------------
# 文档挂载
# ---------------------------------------------------------------------------

# 「更新日志」自定义文档直接复用仓库根目录 CHANGELOG.md（单一来源，避免重复维护）。
# - 版本号与实际发行版本及 Git Tag（vX.Y.Z）一致；
# - 页面标题已由菜单名「更新日志」提供，因此去掉文件的一级标题，避免标题重复；
# - 上方各节为 yao-api-plus 独立版本，文末「原项目 yao-api 历史记录」为上游 yao-api 的历史，页首注明以示区分。
_REPO_ROOT = Path(__file__).resolve().parent.parent


def _load_changelog_markdown() -> str:
    path = _REPO_ROOT / "CHANGELOG.md"
    if not path.is_file():
        return "仓库根目录 `CHANGELOG.md` 不存在，无法生成更新日志。"
    lines = path.read_text(encoding="utf-8").splitlines()
    for i, line in enumerate(lines):
        if line.startswith("# "):
            del lines[i]
            break
    body = "\n".join(lines).lstrip("\n")
    lead = (
        "> 本页内容同步自仓库根目录 `CHANGELOG.md`：上方各节为 yao-api-plus 独立版本（与 Git Tag `vX.Y.Z` 对应），"
        "文末为上游原项目 yao-api 的历史记录（版权归原作者）。\n\n"
    )
    return lead + body


def _aggregation_from_env() -> list[dict[str, str]] | None:
    """读取仅供示例/Compose 使用的额外聚合配置（JSON 数组，结构与 aggregation 参数一致）。"""
    raw = os.environ.get("YAO_API_PLUS_EXAMPLE_AGGREGATION")
    if not raw:
        return None
    try:
        value = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise ValueError("YAO_API_PLUS_EXAMPLE_AGGREGATION 必须是合法的 JSON 数组") from exc
    if not isinstance(value, list) or any(
        not isinstance(item, dict)
        or not isinstance(item.get("name"), str)
        or not isinstance(item.get("url"), str)
        for item in value
    ):
        raise ValueError(
            "YAO_API_PLUS_EXAMPLE_AGGREGATION 必须是形如 "
            '[{"name": "用户服务", "url": "http://user-svc:8001/openapi.json"}] 的 JSON 数组'
        )
    return value


# 默认使用已安装包的内置前端产物（src/yao_api_plus/ui/dist），无需单独配置 frontend_dist。
# 普通启动与 Compose 都走这里：仅 Compose 通过示例专用环境变量额外启用聚合。
YaoAPI(
    app,
    # 默认挂载路径 /docs/yao-api-plus：页面、静态资源与内部数据接口统一位于该路径下
    #（内置前端以相对 base 构建，如需自定义挂载路径，传入 mount_path 如 /api-reference 即可）
    mount_path="/docs/yao-api-plus",
    title="企业管理系统 API（演示）",
    openapi_url="/openapi.json",
    description=(
        "用于演示 yao-api-plus 文档能力的模拟企业管理系统 API：\n\n"
        "- 业务分组：用户、角色、部门、商品、订单、文件、配置、消息、统计、慢请求、压力测试\n"
        "- Schema 测试分组（`测试 · xxx`）：基础类型、参数来源、字段说明、必填与可空、默认值、DTO 与嵌套、"
        "数组与字典、枚举与约束、组合与引用、请求媒体类型、响应与状态码、示例声明\n\n"
        "版本更新说明见左侧「文档管理 → 更新日志」。"
    ),
    global_headers=[{"name": "Authorization", "required": False, "example": "Bearer "}],
    group_order=[
        "用户管理",
        "角色管理",
        "部门管理",
        "商品管理",
        "订单管理",
        "文件管理",
        "系统配置",
        "消息管理",
        "数据统计",
        "慢请求",
        "压力测试",
    ] + [t["name"] for t in SCHEMA_TEST_TAGS],
    doc_username="admin",
    doc_password="yao123",  # 设为 None 即关闭文档密码
    # 自定义文档示例：仅保留面向使用者的「更新日志」。
    # 开发维护用的 Schema 覆盖矩阵与验收资料保留在仓库 docs/ 与测试代码中，不作为演示菜单展示。
    custom_docs=[
        {
            "id": "changelog",
            "name": "更新日志",
            "markdown": _load_changelog_markdown(),
        },
    ],
    # 普通示例默认不聚合；Compose 演示通过示例专用环境变量提供聚合服务配置。
    aggregation=_aggregation_from_env(),
)
