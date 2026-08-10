"""yao-api 演示应用。

运行：
    cd /e/workspace/yao-api
    uvicorn example.main:app --port 8000

然后浏览器访问 http://localhost:8000/docs/yao-api （文档密码 yao123）。
"""

from pathlib import Path

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel

from yao_api import YaoAPI, order

app = FastAPI(title="订单服务", version="1.0.0")

# 分组排序（原生 FastAPI 能力，演示 x-yao-api-order；也可用 YaoAPI 的 group_order 配置）
app.openapi_tags = [
    {"name": "订单", "x-yao-api-order": 1, "description": "订单的查询与创建"},
    {"name": "支付", "x-yao-api-order": 2, "description": "支付回调相关"},
    {"name": "用户", "x-yao-api-order": 3, "description": "用户信息"},
]


class Order(BaseModel):
    id: int
    user_id: int
    amount: float
    status: str = "pending"


ORDERS: dict[int, Order] = {1: Order(id=1, user_id=10, amount=99.5)}


@app.get("/orders", tags=["订单"], summary="订单列表", **order(1))
def list_orders() -> list[Order]:
    return list(ORDERS.values())


@app.get("/orders/{order_id}", tags=["订单"], summary="订单详情", **order(3))
def get_order(order_id: int) -> Order:
    if order_id not in ORDERS:
        raise HTTPException(404, "订单不存在")
    return ORDERS[order_id]


@app.post("/orders", tags=["订单"], summary="创建订单", **order(2))
def create_order(order: Order) -> Order:
    ORDERS[order.id] = order
    return order


@app.post("/orders/{order_id}/pay", tags=["支付"], summary="支付回调", **order(1))
def pay_callback(order_id: int) -> dict:
    return {"received": True, "order_id": order_id}


@app.get("/users/{user_id}", tags=["用户"], summary="用户信息", **order(1))
def get_user(user_id: int) -> dict:
    return {"id": user_id, "name": f"user-{user_id}"}


# ----- 挂载 yao-api 文档 -----
DIST = Path(__file__).resolve().parent.parent / "frontend" / "dist"

YaoAPI(
    app,
    mount_path="/docs/yao-api",
    frontend_dist=str(DIST),
    title="订单服务 API",
    openapi_url="/openapi.json",
    global_headers=[{"name": "Authorization", "required": False, "example": "Bearer "}],
    group_order=["订单", "支付", "用户"],
    doc_password="yao123",  # 设为 None 即关闭文档密码
    custom_docs=[
        {
            "id": "changelog",
            "name": "更新日志",
            "markdown": "# 更新日志\n\n- v1.0.0 初始版本\n- 支持文档密码与全局参数\n",
        },
    ],
    # 可选：聚合其他服务的 OpenAPI（演示时关闭，避免依赖外部服务）
    # aggregation=[{"name": "用户服务", "url": "http://user-svc/openapi.json"}],
)
