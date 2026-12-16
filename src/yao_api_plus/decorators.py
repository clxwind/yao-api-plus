"""FastAPI 接入注解：为接口 / 分组设置文档内排序。

对应设计文档「接口排序注解 @yao.order」。前端 ``normalizeSpec`` 已按
``x-yao-api-order``（兼容标准 ``x-order``）与 ``group_order`` 配置排序；本模块只
负责让 FastAPI 用户能便捷地把排序写进 spec。

接口排序：
    from yao_api_plus import order

    @app.get("/orders", **order(1))
    def list_orders(): ...

等价于在路由装饰器上注入 ``openapi_extra={"x-yao-api-order": 1}``，
FastAPI 会把它合并进该接口 operation 的顶层扩展字段。

分组排序（原生 FastAPI 能力，顺带说明）：
    app.openapi_tags = [
        {"name": "订单", "x-yao-api-order": 1, "description": "..."},
        {"name": "支付", "x-yao-api-order": 2},
    ]
前端会按 ``x-yao-api-order`` 排序分组；也可用 YaoAPI 的 ``group_order=[...]`` 配置。
"""

from typing import Any, Dict


def order(n: int) -> Dict[str, Any]:
    """返回可展开进 FastAPI 路由装饰器的 kwargs，把接口排到第 n 位（越小越前）。"""
    return {"openapi_extra": {"x-yao-api-order": n}}
