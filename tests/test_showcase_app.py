"""English showcase application (``example.showcase``) regression tests.

锁定展示型演示应用的契约：文档挂在 /yaodoc/ 且无需登录、OpenAPI 为英文并按分组排序、
内置前端资源可访问、代表性业务行为（分页 / 筛选 / 详情 / 创建 / 更新 / 删除 / 订单 / 上传）
按声明返回并与响应模型一致。数据为进程内存，每个用例前重置为初始状态。
"""

import hashlib
import re
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

pytest.importorskip("example.showcase", reason="演示应用仅存在于仓库内")

import example.showcase as showcase  # noqa: E402

import yaodoc  # noqa: E402

# 展示应用默认使用「已安装包」的内置前端产物（src 布局下位于 src/yaodoc/ui/dist）
DIST = Path(yaodoc.__file__).resolve().parent / "ui" / "dist"
MOUNT = "/yaodoc"
EXPECTED_OPERATIONS = {
    ("get", "/users"): "List users",
    ("get", "/users/{user_id}"): "Get user details",
    ("post", "/users"): "Create user",
    ("get", "/products"): "List products",
    ("get", "/products/{product_id}"): "Get product details",
    ("post", "/products"): "Create product",
    ("put", "/products/{product_id}"): "Update product",
    ("delete", "/products/{product_id}"): "Delete product",
    ("get", "/orders"): "List orders",
    ("get", "/orders/{order_id}"): "Get order details",
    ("post", "/orders"): "Create order",
    ("patch", "/orders/{order_id}/status"): "Update order status",
    ("post", "/files/upload"): "Upload a file",
    ("get", "/health"): "Health check",
}


@pytest.fixture
def client():
    showcase.store.reset()
    return TestClient(showcase.app)


def _asset_refs(index_html: str) -> list:
    return re.findall(r'(?:src|href)="(\./assets/[^\"]+)"', index_html)


# ---------------------------------------------------------------------------
# 文档挂载与 OpenAPI
# ---------------------------------------------------------------------------


def test_docs_mounted_without_login_and_assets_served(client):
    r = client.get(f"{MOUNT}/")
    assert r.status_code == 200
    assert "text/html" in r.headers["content-type"]
    assert "<title>YaoDoc</title>" in r.text
    assert "./assets/" in r.text
    # 展示应用不启用文档登录：auth.json 公开且 required=False，数据接口无需凭证
    assert client.get(f"{MOUNT}/auth.json").json() == {"required": False, "type": "basic"}
    config = client.get(f"{MOUNT}/config.json").json()
    assert config["title"] == "Store Management API"
    assert config["auth_enabled"] is False
    assert [d["name"] for d in config["custom_docs"]] == ["Getting Started"]
    assert "Sample identifiers" in config["custom_docs"][0]["markdown"]
    # 页面引用的内置资源均存在且在挂载路径下可访问
    refs = _asset_refs((DIST / "index.html").read_text(encoding="utf-8"))
    assert len(refs) >= 3
    for ref in refs:
        resp = client.get(f"{MOUNT}/{ref[2:]}")
        assert resp.status_code == 200, ref


def test_openapi_is_english_with_ordered_groups(client):
    spec = client.get("/openapi.json").json()
    assert spec["info"]["title"] == "Store Management API"
    assert [t["name"] for t in spec["tags"]] == ["Users", "Products", "Orders", "Files", "System"]
    for tag in spec["tags"]:
        assert tag["description"] and not re.search(r"[\u4e00-\u9fff]", tag["description"])
    operations = {
        (method, path): op
        for path, item in spec["paths"].items()
        for method, op in item.items()
        if method in {"get", "post", "put", "patch", "delete"}
    }
    assert {k: v["summary"] for k, v in operations.items()} == EXPECTED_OPERATIONS
    for (method, path), op in operations.items():
        assert op["tags"] in (["Users"], ["Products"], ["Orders"], ["Files"], ["System"]), (method, path)
        assert not re.search(r"[\u4e00-\u9fff]", op["summary"]), (method, path)
    # 接口排序扩展：List → Detail → Create
    assert spec["paths"]["/users"]["get"]["x-yao-api-order"] < spec["paths"]["/users/{user_id}"]["get"]["x-yao-api-order"]
    # 文档数据接口不混入业务接口
    listed = client.get(f"{MOUNT}/openapi.json").json()["paths"]
    assert not any(p.startswith(MOUNT) for p in listed)
    assert not any(p.startswith("/yao-api") for p in listed)


def test_openapi_documents_showcase_features(client):
    spec = client.get("/openapi.json").json()
    schemas = spec["components"]["schemas"]

    # Path / Query / Header 参数、枚举筛选与分页
    list_products = spec["paths"]["/products"]["get"]["parameters"]
    names = {p["name"]: p for p in list_products}
    assert names["page"]["schema"]["default"] == 1
    assert names["page_size"]["schema"]["maximum"] == 100
    # 可空枚举参数渲染为 anyOf [, null]
    category_ref = names["category"]["schema"]["anyOf"][0]["$ref"]
    assert category_ref.endswith("/ProductCategory")
    assert {"type": "null"} in names["category"]["schema"]["anyOf"]
    assert set(names["sort"]["schema"]["enum"]) == {"name", "price_asc", "price_desc"}
    min_price_schema = names["min_price"]["schema"]
    numeric = min_price_schema.get("anyOf", [min_price_schema])[0]
    assert numeric["exclusiveMinimum"] == 0
    q_schema = names["q"]["schema"]
    q_string = q_schema.get("anyOf", [q_schema])[0]
    assert q_string["minLength"] == 2 and q_string["maxLength"] == 50
    header_params = [p for p in spec["paths"]["/orders"]["get"]["parameters"] if p["in"] == "header"]
    assert header_params[0]["name"] == "X-Request-Id"
    assert spec["paths"]["/users/{user_id}"]["get"]["parameters"][0]["in"] == "path"

    # 必填 / 可空 / 默认值 / 约束 / 嵌套对象 / 对象数组
    user = schemas["User"]
    # OpenAPI 3.1 可空写法：anyOf [类型, null]（YaoDoc 以「string | null」简洁展示）
    def nullable(prop: dict) -> bool:
        return {"type": "null"} in prop.get("anyOf", [])

    assert nullable(user["properties"]["phone"])
    assert user["properties"]["addresses"]["items"]["$ref"].endswith("/Address")
    assert user["properties"]["role"]["$ref"].endswith("/UserRole")
    # phone / addresses 有默认值，不进入 required
    assert set(user["required"]) == {"id", "name", "email", "role", "created_at"}
    address = schemas["Address"]
    assert address["required"] == ["street", "city", "postal_code"]
    assert address["properties"]["country"]["default"] == "US"
    assert address["properties"]["postal_code"]["pattern"]
    product = schemas["Product"]
    assert product["properties"]["stock"]["minimum"] == 0
    assert nullable(product["properties"]["dimensions"])
    assert product["properties"]["tags"]["maxItems"] == 10
    assert nullable(product["properties"]["description"])
    assert product["properties"]["sku"]["pattern"]

    # 组合 Schema：配送方式为带判别字段的 oneOf（HomeDelivery | StorePickup）
    delivery = schemas["Order"]["properties"]["delivery"]
    assert len(delivery["oneOf"]) == 2 and delivery["discriminator"]["propertyName"] == "method"
    assert {"HomeDelivery", "StorePickup"} <= set(schemas)
    assert set(schemas["StorePickup"]["required"]) == {"store_id", "pickup_date"}
    assert schemas["StorePickup"]["properties"]["method"]["default"] == "pickup"
    assert schemas["Order"]["properties"]["items"]["minItems"] == 1
    assert schemas["Order"]["properties"]["total_amount"]["type"] == "number"

    # 请求体 / 响应体示例
    assert schemas["ProductCreate"]["example"]["sku"] == "HOME-1010"
    assert schemas["OrderCreate"]["example"]["items"][0] == {"product_id": 101, "quantity": 2}
    assert schemas["OrderCreate"]["example"]["delivery"]["carrier"] == "express"
    assert schemas["Product"]["example"]["dimensions"]["weight_kg"] == 0.09

    # 多种状态码与结构化错误模型
    create_order = spec["paths"]["/orders"]["post"]["responses"]
    assert set(create_order) >= {"201", "400", "404", "422"}
    assert create_order["400"]["content"]["application/json"]["schema"]["$ref"].endswith("/ErrorResponse")
    delete_product = spec["paths"]["/products/{product_id}"]["delete"]["responses"]
    assert set(delete_product) >= {"204", "404"}
    assert "content" not in delete_product["204"]

    # JSON 与 multipart 请求体
    upload = spec["paths"]["/files/upload"]["post"]["requestBody"]["content"]
    assert "multipart/form-data" in upload
    assert "application/json" in spec["paths"]["/products"]["post"]["requestBody"]["content"]

    # 字典类型（additionalProperties）
    assert schemas["HealthReport"]["properties"]["dependencies"]["additionalProperties"] == {"type": "string"}


# ---------------------------------------------------------------------------
# 业务行为
# ---------------------------------------------------------------------------


def test_list_users_with_search_role_filter_and_pagination(client):
    body = client.get("/users").json()
    assert body["page"] == 1 and body["total_items"] == 3
    assert [u["id"] for u in body["items"]] == [1, 2, 3]
    assert body["items"][1]["phone"] is None  # 可空字段序列化为 null
    body = client.get("/users", params={"q": "ali", "role": "admin"}).json()
    assert [u["name"] for u in body["items"]] == ["Alice Johnson"]
    body = client.get("/users", params={"page_size": 2, "page": 2}).json()
    assert body["total_pages"] == 2 and [u["id"] for u in body["items"]] == [3]


def test_user_detail_lookup_and_not_found(client):
    r = client.get("/users/2")
    assert r.status_code == 200
    assert r.json()["addresses"][0]["city"] == "Portland"
    r = client.get("/users/999")
    assert r.status_code == 404
    assert r.json() == {"code": "not_found", "message": "User 999 does not exist", "details": None}


def test_create_user_and_reject_duplicate_email(client):
    r = client.post(
        "/users",
        json={
            "name": "Dana Lee",
            "email": "dana.lee@example.com",
            "phone": "+15550123456",
            "addresses": [{"street": "12 Market Street", "city": "San Francisco", "postal_code": "94105"}],
        },
    )
    assert r.status_code == 201
    assert r.headers["location"] == "/users/4"
    created = r.json()
    assert created["role"] == "customer"
    assert created["addresses"][0]["country"] == "US"  # 默认值
    assert client.get("/users/4").json() == created
    dup = client.post("/users", json={"name": "Dup", "email": "DANA.lee@example.com"})
    assert dup.status_code == 409
    assert dup.json()["code"] == "email_taken"
    # 校验失败由框架返回 422
    bad = client.post("/users", json={"name": "", "email": "not-an-email"})
    assert bad.status_code == 422


def test_product_filters_sorting_and_crud(client):
    body = client.get("/products", params={"in_stock": "false"}).json()
    assert [p["sku"] for p in body["items"]] == ["HOME-1002"]
    body = client.get("/products", params={"category": "books", "min_price": 10, "max_price": 30}).json()
    assert [p["id"] for p in body["items"]] == [104]
    body = client.get("/products", params={"sort": "price_desc", "page_size": 2}).json()
    assert [p["id"] for p in body["items"]] == [102, 103] and body["total_pages"] == 2
    body = client.get("/products", params={"q": "cooking"}).json()
    assert [p["id"] for p in body["items"]] == [104]  # 搜索命中标签

    r = client.post(
        "/products",
        json={
            "name": "Insulated Bottle",
            "sku": "HOME-1010",
            "category": "home",
            "price": 19.95,
            "stock": 80,
            "tags": ["drinkware"],
            "description": "500 ml bottle.",
        },
    )
    assert r.status_code == 201
    pid = r.json()["id"]
    assert r.json()["dimensions"] is None
    assert client.post("/products", json={"name": "X", "sku": "HOME-1010", "category": "home", "price": 1}).status_code == 409

    r = client.put(f"/products/{pid}", json={"name": "Insulated Bottle 750ml", "sku": "HOME-1010", "category": "home", "price": 24.0})
    assert r.status_code == 200
    assert r.json()["name"] == "Insulated Bottle 750ml" and r.json()["stock"] == 0
    assert client.put("/products/999", json={"name": "X", "sku": "HOME-9999", "category": "home", "price": 1}).status_code == 404

    assert client.delete(f"/products/{pid}").status_code == 204
    assert client.delete(f"/products/{pid}").status_code == 404
    # 删除商品后，历史订单仍保留价格快照
    assert client.delete("/products/101").status_code == 204
    assert client.get("/orders/1001").json()["items"][0]["unit_price"] == 24.9


def test_orders_list_detail_create_and_status_update(client):
    r = client.get("/orders", params={"status": "paid"}, headers={"X-Request-Id": "corr-42"})
    assert r.status_code == 200
    assert [o["id"] for o in r.json()["items"]] == [1001]
    assert r.headers["x-request-id"] == "corr-42"  # Header 参数回显
    assert client.get("/orders", params={"customer_id": 3}).json()["items"][0]["id"] == 1002

    detail = client.get("/orders/1001").json()
    assert detail["total_amount"] == 79.79  # 2 x 24.90 + 29.99
    assert detail["delivery"]["carrier"] == "express" and detail["delivery"]["method"] == "home"
    assert detail["items"][1] == {
        "product_id": 103,
        "quantity": 1,
        "product_name": "Yoga Mat",
        "unit_price": 29.99,
    }
    assert client.get("/orders/9999").json()["code"] == "not_found"

    r = client.post(
        "/orders",
        json={
            "customer_id": 2,
            "items": [{"product_id": 101, "quantity": 2}, {"product_id": 103, "quantity": 1}],
            "delivery": {"method": "home", "address": {"street": "88 Shore Road", "city": "Portland", "postal_code": "97201"}, "carrier": "standard"},
            "notes": "Leave at the front desk.",
        },
    )
    assert r.status_code == 201
    created = r.json()
    assert created["status"] == "pending"
    assert created["total_amount"] == 79.79
    assert created["items"][0]["unit_price"] == 24.9  # 下单时复制目录价格
    assert created["delivery"] == {"method": "home", "address": {"street": "88 Shore Road", "city": "Portland", "postal_code": "97201", "country": "US"}, "carrier": "standard"}
    # 门店自提取货：另一种配送方式
    pickup = client.post(
        "/orders",
        json={"customer_id": 3, "items": [{"product_id": 104, "quantity": 1}], "delivery": {"method": "pickup", "store_id": 7, "pickup_date": "2026-01-10"}},
    )
    assert pickup.status_code == 201 and pickup.json()["delivery"] == {"method": "pickup", "store_id": 7, "pickup_date": "2026-01-10"}
    assert r.headers["location"] == f"/orders/{created['id']}"

    bad = client.post(
        "/orders",
        json={"customer_id": 2, "items": [{"product_id": 999, "quantity": 1}], "delivery": {"method": "home", "address": {"street": "1 Main St", "city": "Portland", "postal_code": "97201"}}},
    )
    assert bad.status_code == 400
    assert bad.json()["details"] == {"items.0.product_id": "Product 999 does not exist"}
    unknown_customer = client.post(
        "/orders",
        json={"customer_id": 99, "items": [{"product_id": 101, "quantity": 1}], "delivery": {"method": "home", "address": {"street": "1 Main St", "city": "Portland", "postal_code": "97201"}}},
    )
    assert unknown_customer.status_code == 404

    r = client.patch("/orders/1002/status", json={"status": "cancelled", "reason": "Customer request"})
    assert r.status_code == 200 and r.json()["status"] == "cancelled"
    r = client.patch("/orders/1002/status", json={"status": "paid"})
    assert r.status_code == 409 and r.json()["code"] == "order_finalized"
    assert client.patch("/orders/9999/status", json={"status": "paid"}).status_code == 404


def test_file_upload_returns_receipt_without_persisting(client):
    content = b"hello showcase"
    r = client.post(
        "/files/upload",
        files={"file": ("notes.txt", content, "text/plain")},
        data={"purpose": "support-ticket", "description": "Screenshot attached"},
    )
    assert r.status_code == 201
    body = r.json()
    assert body == {
        "file_name": "notes.txt",
        "content_type": "text/plain",
        "size_bytes": len(content),
        "sha256": hashlib.sha256(content).hexdigest(),
        "purpose": "support-ticket",
        "description": "Screenshot attached",
        "received_at": body["received_at"],
    }
    assert client.post("/files/upload", files={"file": ("big.bin", b"x" * (2 * 1024 * 1024 + 1))}).status_code == 413
    assert client.post("/files/upload", files={"file": ("a.txt", b"x")}, data={"purpose": "unknown"}).status_code == 422
    # 默认值：purpose=other、description 为空
    assert client.post("/files/upload", files={"file": ("a.txt", b"x")}).json()["purpose"] == "other"


def test_health_report(client):
    r = client.get("/health")
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "ok" and body["version"] == "1.0.0"
    assert body["dependencies"]["database"].startswith("in-memory")
    assert body["uptime_seconds"] >= 0


def test_store_resets_to_seed_state(client):
    assert client.post("/users", json={"name": "Temp", "email": "temp@example.com"}).status_code == 201
    showcase.store.reset()
    assert [u["id"] for u in client.get("/users").json()["items"]] == [1, 2, 3]
    assert len(showcase.store.products) == 4 and len(showcase.store.orders) == 3
