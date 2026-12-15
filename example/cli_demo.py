"""CLI 演示用纯 FastAPI 应用（不自带 YaoAPI，交给 `yao-api-plus-serve` 挂载文档）。

用于验证 yao-api-plus 命令行入口：

    uv run yao-api-plus-serve --app example.cli_demo:app --port 8011 --doc-username admin --doc-password demo123
    # 或以模块方式运行：
    uv run python -m yao_api_plus.cli --app example.cli_demo:app --port 8011
"""
from fastapi import FastAPI

app = FastAPI(title="CLI 演示服务", version="1.0.0")


@app.get("/ping", tags=["健康检查"], summary="Ping")
def ping():
    return {"ok": True}


@app.get("/items/{item_id}", tags=["商品"], summary="商品详情", response_model=dict)
def get_item(item_id: int):
    return {"id": item_id, "name": f"item-{item_id}"}


@app.post("/items", tags=["商品"], summary="创建商品")
def create_item(name: str):
    return {"id": 1, "name": name}
