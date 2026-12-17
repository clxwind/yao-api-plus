"""YaoDoc showcase application: an English "Store Management API".

A compact, realistic in-memory store API used for English screenshots, README
material and first-run experience. It deliberately exercises the documentation
features YaoDoc is meant to show off - path / query / header parameters,
pagination and enum filters, validation constraints, nested objects, object
arrays, ``allOf`` composition, request and response examples, multiple status
codes, JSON and multipart bodies, tag ordering, the debugger, mock mode and
exports - without turning into a large business system. Edge-case schema
coverage lives in ``example/schema_tests`` (Chinese demo ``example.main``).

Run:
    uv run uvicorn example.showcase:app --host 127.0.0.1 --port 8000
Docs: http://127.0.0.1:8000/yaodoc/  (no login required)

Notes:
- All data lives in process memory and resets on restart; no database or external service.
- File uploads are inspected (name, type, size, checksum) and discarded; nothing is persisted or executed.
- This module is demo material only, not part of the ``yaodoc`` runtime package.
"""

from __future__ import annotations

import hashlib
import math
import time
from datetime import date, datetime, timezone
from enum import Enum
from typing import Annotated, Literal, Optional, Union

from fastapi import FastAPI, File, Form, Header, Path, Query, Response, UploadFile
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field

from yaodoc import YaoDoc, order

APP_NAME = "Store Management API"
APP_VERSION = "1.0.0"
MAX_UPLOAD_BYTES = 2 * 1024 * 1024
_started_at = time.monotonic()

# ---------------------------------------------------------------------------
# Enums
# ---------------------------------------------------------------------------


class UserRole(str, Enum):
    customer = "customer"
    admin = "admin"


class ProductCategory(str, Enum):
    electronics = "electronics"
    home = "home"
    sports = "sports"
    books = "books"


class OrderStatus(str, Enum):
    pending = "pending"
    paid = "paid"
    shipped = "shipped"
    completed = "completed"
    cancelled = "cancelled"


#: Statuses from which an order can no longer change state.
FINAL_ORDER_STATUSES = {OrderStatus.completed, OrderStatus.cancelled}

# ---------------------------------------------------------------------------
# Shared models
# ---------------------------------------------------------------------------


class Address(BaseModel):
    """A postal address used for user addresses and order shipping."""

    model_config = ConfigDict(
        json_schema_extra={
            "example": {
                "street": "742 Evergreen Terrace",
                "city": "Springfield",
                "postal_code": "49007",
                "country": "US",
            }
        }
    )

    street: str = Field(min_length=1, max_length=120, description="Street line")
    city: str = Field(min_length=1, max_length=60, description="City or town")
    postal_code: str = Field(
        pattern=r"^[A-Z0-9][A-Z0-9 -]{2,11}$",
        description="Postal code (3-12 characters)",
    )
    country: str = Field(
        default="US",
        pattern=r"^[A-Z]{2}$",
        description="ISO 3166-1 alpha-2 country code",
    )


class Dimensions(BaseModel):
    """Physical package dimensions of a product."""

    width_cm: float = Field(gt=0, description="Width in centimetres")
    height_cm: float = Field(gt=0, description="Height in centimetres")
    depth_cm: float = Field(gt=0, description="Depth in centimetres")
    weight_kg: float = Field(gt=0, description="Weight in kilograms")


class HomeDelivery(BaseModel):
    """Parcel delivery to a postal address."""

    method: Literal["home"] = Field(default="home", description="Discriminator; always `home`")
    address: Address = Field(description="Where the parcel is sent")
    carrier: Literal["standard", "express"] = Field(
        default="standard", description="Shipping speed / carrier option"
    )


class StorePickup(BaseModel):
    """Collection of the parcel at a physical store."""

    method: Literal["pickup"] = Field(default="pickup", description="Discriminator; always `pickup`")
    store_id: int = Field(ge=1, description="Identifier of the store to collect from")
    pickup_date: date = Field(description="Earliest collection date")


#: Discriminated union: the ``method`` field decides which delivery variant applies.
DeliveryMethod = Annotated[
    Union[HomeDelivery, StorePickup],
    Field(discriminator="method", description="Home delivery or store pickup (decided by `method`)"),
]

class PageMeta(BaseModel):
    """Pagination metadata shared by all list responses."""

    page: int = Field(ge=1, description="Current page number (1-based)")
    page_size: int = Field(ge=1, description="Number of items per page")
    total_items: int = Field(ge=0, description="Total number of matching items")
    total_pages: int = Field(ge=0, description="Total number of pages (0 when there are no items)")


class ErrorResponse(BaseModel):
    """Error body returned for all non-2xx responses."""

    model_config = ConfigDict(
        json_schema_extra={"example": {"code": "not_found", "message": "User 999 does not exist", "details": None}}
    )

    code: str = Field(description="Machine-readable error code")
    message: str = Field(description="Human-readable explanation")
    details: Optional[dict[str, str]] = Field(
        default=None, description="Optional field-level or item-level details"
    )


# ---------------------------------------------------------------------------
# Users
# ---------------------------------------------------------------------------


class User(BaseModel):
    """A registered account."""

    id: int = Field(ge=1, description="Unique identifier")
    name: str = Field(description="Full name")
    email: str = Field(description="Unique e-mail address")
    role: UserRole = Field(description="Access level of the account")
    phone: Optional[str] = Field(
        default=None,
        pattern=r"^\+?[1-9]\d{7,14}$",
        description="E.164 phone number; null when not provided",
    )
    addresses: list[Address] = Field(
        default_factory=list, description="Saved addresses (may be empty)"
    )
    created_at: datetime = Field(description="Registration timestamp (UTC)")


class UserCreate(BaseModel):
    """Payload for creating a user."""

    model_config = ConfigDict(
        json_schema_extra={
            "example": {
                "name": "Dana Lee",
                "email": "dana.lee@example.com",
                "role": "customer",
                "phone": "+15550123456",
                "addresses": [
                    {
                        "street": "12 Market Street",
                        "city": "San Francisco",
                        "postal_code": "94105",
                        "country": "US",
                    }
                ],
            }
        }
    )

    name: str = Field(min_length=1, max_length=80, description="Full name")
    email: str = Field(
        pattern=r"^[\w.+-]+@[\w-]+(\.[\w-]+)+$",
        description="E-mail address; must be unique",
    )
    role: UserRole = Field(default=UserRole.customer, description="Access level")
    phone: Optional[str] = Field(
        default=None,
        pattern=r"^\+?[1-9]\d{7,14}$",
        description="Optional E.164 phone number",
    )
    addresses: list[Address] = Field(
        default_factory=list, max_length=5, description="Up to five saved addresses"
    )


class UserPage(PageMeta):
    """One page of users."""

    items: list[User]


# ---------------------------------------------------------------------------
# Products
# ---------------------------------------------------------------------------


class Product(BaseModel):
    """A product in the catalogue."""

    model_config = ConfigDict(
        json_schema_extra={
            "example": {
                "id": 101,
                "name": "Wireless Mouse",
                "sku": "ELEC-1001",
                "category": "electronics",
                "price": 24.9,
                "stock": 142,
                "tags": ["wireless", "office"],
                "description": "Ergonomic 2.4 GHz mouse with USB receiver.",
                "dimensions": {"width_cm": 6.0, "height_cm": 11.0, "depth_cm": 4.0, "weight_kg": 0.09},
                "created_at": "2025-11-03T09:15:00Z",
            }
        }
    )

    id: int = Field(ge=1, description="Unique identifier")
    name: str = Field(min_length=1, max_length=120, description="Display name")
    sku: str = Field(pattern=r"^[A-Z]{2,4}-\d{4}$", description="Stock keeping unit")
    category: ProductCategory = Field(description="Catalogue category")
    price: float = Field(gt=0, le=100000, description="Unit price in USD")
    stock: int = Field(ge=0, description="Units available in the warehouse")
    tags: list[str] = Field(default_factory=list, max_length=10, description="Free-form labels")
    description: Optional[str] = Field(
        default=None, max_length=2000, description="Marketing description; null if not written yet"
    )
    dimensions: Optional[Dimensions] = Field(
        default=None, description="Package dimensions; null for digital or unpackaged goods"
    )
    created_at: datetime = Field(description="Catalogue entry timestamp (UTC)")


class ProductCreate(BaseModel):
    """Payload for creating a product."""

    model_config = ConfigDict(
        json_schema_extra={
            "example": {
                "name": "Insulated Bottle",
                "sku": "HOME-1010",
                "category": "home",
                "price": 19.95,
                "stock": 80,
                "tags": ["drinkware", "bpa-free"],
                "description": "500 ml double-wall bottle, keeps drinks cold for 24 hours.",
                "dimensions": {"width_cm": 7.0, "height_cm": 25.0, "depth_cm": 7.0, "weight_kg": 0.35},
            }
        }
    )

    name: str = Field(min_length=1, max_length=120, description="Display name")
    sku: str = Field(pattern=r"^[A-Z]{2,4}-\d{4}$", description="Stock keeping unit; must be unique")
    category: ProductCategory = Field(description="Catalogue category")
    price: float = Field(gt=0, le=100000, description="Unit price in USD")
    stock: int = Field(default=0, ge=0, description="Initial stock level")
    tags: list[str] = Field(default_factory=list, max_length=10, description="Free-form labels")
    description: Optional[str] = Field(default=None, max_length=2000, description="Marketing description")
    dimensions: Optional[Dimensions] = Field(default=None, description="Package dimensions")


class ProductPage(PageMeta):
    """One page of products."""

    items: list[Product]


# ---------------------------------------------------------------------------
# Orders
# ---------------------------------------------------------------------------


class OrderItemInput(BaseModel):
    """A product and the quantity to order."""

    product_id: int = Field(ge=1, description="Identifier of an existing product")
    quantity: int = Field(ge=1, le=100, description="Number of units (1-100)")


class OrderItem(OrderItemInput):
    """A resolved order line."""

    product_name: str = Field(description="Product name at the time of ordering")
    unit_price: float = Field(description="Unit price in USD at the time of ordering")


class Order(BaseModel):
    """A customer order."""

    id: int = Field(ge=1000, description="Unique identifier")
    customer_id: int = Field(ge=1, description="Identifier of the ordering user")
    items: list[OrderItem] = Field(min_length=1, description="Order lines")
    status: OrderStatus = Field(description="Fulfilment status")
    total_amount: float = Field(description="Sum of unit prices times quantities, in USD")
    delivery: DeliveryMethod = Field(description="Home delivery or store pickup")
    notes: Optional[str] = Field(default=None, max_length=500, description="Free-text customer notes")
    created_at: datetime = Field(description="Order timestamp (UTC)")


class OrderCreate(BaseModel):
    """Payload for placing an order."""

    model_config = ConfigDict(
        json_schema_extra={
            "example": {
                "customer_id": 2,
                "items": [{"product_id": 101, "quantity": 2}, {"product_id": 103, "quantity": 1}],
                "delivery": {
                    "method": "home",
                    "address": {"street": "88 Shore Road", "city": "Portland", "postal_code": "97201"},
                    "carrier": "express",
                },
                "notes": "Leave the parcel at the front desk.",
            }
        }
    )

    customer_id: int = Field(ge=1, description="Identifier of an existing user")
    items: list[OrderItemInput] = Field(
        min_length=1, max_length=50, description="Between 1 and 50 order lines"
    )
    delivery: DeliveryMethod = Field(description="Home delivery or store pickup")
    notes: Optional[str] = Field(default=None, max_length=500, description="Optional customer notes")


class OrderStatusUpdate(BaseModel):
    """Payload for changing the status of an order."""

    model_config = ConfigDict(
        json_schema_extra={"example": {"status": "shipped", "reason": "Handed to the carrier"}}
    )

    status: OrderStatus = Field(description="Target status")
    reason: Optional[str] = Field(
        default=None, max_length=200, description="Optional note recorded with the change"
    )


class OrderPage(PageMeta):
    """One page of orders."""

    items: list[Order]


# ---------------------------------------------------------------------------
# Files and system
# ---------------------------------------------------------------------------


class UploadReceipt(BaseModel):
    """Confirmation that a file was received and inspected."""

    file_name: str = Field(description="Original file name")
    content_type: str = Field(description="Content type reported by the client")
    size_bytes: int = Field(ge=0, description="Size in bytes")
    sha256: str = Field(description="Hex-encoded SHA-256 digest of the content")
    purpose: str = Field(description="What the file is for")
    description: str = Field(description="Free-text description supplied by the client")
    received_at: datetime = Field(description="Server timestamp (UTC)")


class HealthReport(BaseModel):
    """Liveness and dependency report."""

    status: Literal["ok", "degraded"] = Field(description="Overall health")
    version: str = Field(description="Running API version")
    uptime_seconds: float = Field(ge=0, description="Seconds since the process started")
    dependencies: dict[str, str] = Field(
        description="Component name mapped to its current state"
    )


# ---------------------------------------------------------------------------
# In-memory store
# ---------------------------------------------------------------------------

_T0 = datetime(2025, 11, 3, 9, 15, tzinfo=timezone.utc)
_T1 = datetime(2025, 11, 20, 14, 2, tzinfo=timezone.utc)
_T2 = datetime(2025, 12, 1, 8, 45, tzinfo=timezone.utc)


def _seed_users() -> dict[int, User]:
    return {
        1: User(
            id=1,
            name="Alice Johnson",
            email="alice.johnson@example.com",
            role=UserRole.admin,
            phone="+15550100001",
            addresses=[
                Address(street="500 Market Street", city="San Francisco", postal_code="94105"),
                Address(street="18 Harbour Lane", city="Seattle", postal_code="98101"),
            ],
            created_at=_T0,
        ),
        2: User(
            id=2,
            name="Bob Smith",
            email="bob.smith@example.com",
            role=UserRole.customer,
            addresses=[Address(street="88 Shore Road", city="Portland", postal_code="97201")],
            created_at=_T1,
        ),
        3: User(
            id=3,
            name="Carol Nguyen",
            email="carol.nguyen@example.com",
            role=UserRole.customer,
            phone="+15550100003",
            addresses=[Address(street="410 Cedar Avenue", city="Austin", postal_code="78701")],
            created_at=_T2,
        ),
    }


def _seed_products() -> dict[int, Product]:
    return {
        101: Product(
            id=101,
            name="Wireless Mouse",
            sku="ELEC-1001",
            category=ProductCategory.electronics,
            price=24.9,
            stock=142,
            tags=["wireless", "office"],
            description="Ergonomic 2.4 GHz mouse with USB receiver.",
            dimensions=Dimensions(width_cm=6.0, height_cm=11.0, depth_cm=4.0, weight_kg=0.09),
            created_at=_T0,
        ),
        102: Product(
            id=102,
            name="Desk Lamp",
            sku="HOME-1002",
            category=ProductCategory.home,
            price=49.0,
            stock=0,
            tags=["lighting"],
            description="Dimmable LED desk lamp with USB-C charging port.",
            dimensions=Dimensions(width_cm=18.0, height_cm=42.0, depth_cm=18.0, weight_kg=1.2),
            created_at=_T0,
        ),
        103: Product(
            id=103,
            name="Yoga Mat",
            sku="SPT-1003",
            category=ProductCategory.sports,
            price=29.99,
            stock=58,
            tags=["fitness", "eco-friendly"],
            description=None,
            dimensions=Dimensions(width_cm=61.0, height_cm=0.6, depth_cm=173.0, weight_kg=1.0),
            created_at=_T1,
        ),
        104: Product(
            id=104,
            name="Weeknight Dinners Cookbook",
            sku="BOOK-1004",
            category=ProductCategory.books,
            price=19.95,
            stock=23,
            tags=["cooking"],
            description="80 recipes that can be on the table in under 30 minutes.",
            dimensions=None,
            created_at=_T2,
        ),
    }


def _seed_orders(products: dict[int, Product], users: dict[int, User]) -> dict[int, Order]:
    def item(product_id: int, quantity: int) -> OrderItem:
        product = products[product_id]
        return OrderItem(
            product_id=product_id,
            quantity=quantity,
            product_name=product.name,
            unit_price=product.price,
        )

    def order(
        order_id: int,
        customer_id: int,
        items: list[OrderItem],
        status: OrderStatus,
        delivery: DeliveryMethod,
        notes: Optional[str] = None,
    ) -> Order:
        return Order(
            id=order_id,
            customer_id=customer_id,
            items=items,
            status=status,
            total_amount=round(sum(i.unit_price * i.quantity for i in items), 2),
            delivery=delivery,
            notes=notes,
            created_at=_T2,
        )

    return {
        1001: order(
            1001,
            2,
            [item(101, 2), item(103, 1)],
            OrderStatus.paid,
            HomeDelivery(address=users[2].addresses[0], carrier="express"),
        ),
        1002: order(
            1002,
            3,
            [item(104, 1)],
            OrderStatus.pending,
            StorePickup(store_id=7, pickup_date=date(2025, 12, 5)),
            notes="Please gift-wrap the book.",
        ),
        1003: order(1003, 1, [item(102, 1)], OrderStatus.shipped, HomeDelivery(address=users[1].addresses[0])),
    }


class Store:
    """In-memory repository; ``reset()`` restores the seed data."""

    def __init__(self) -> None:
        self.reset()

    def reset(self) -> None:
        self.users = _seed_users()
        self.products = _seed_products()
        self.orders = _seed_orders(self.products, self.users)
        self.next_user_id = max(self.users) + 1
        self.next_product_id = max(self.products) + 1
        self.next_order_id = max(self.orders) + 1

    def now(self) -> datetime:
        return datetime.now(timezone.utc)


store = Store()

# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def error(status_code: int, code: str, message: str, details: Optional[dict[str, str]] = None) -> JSONResponse:
    """Return an ``ErrorResponse`` body with the given HTTP status."""
    return JSONResponse(
        status_code=status_code,
        content=ErrorResponse(code=code, message=message, details=details).model_dump(),
    )


def paginate(items: list, page: int, page_size: int) -> tuple[list, PageMeta]:
    """Slice ``items`` for a 1-based page and build the matching metadata."""
    start = (page - 1) * page_size
    chunk = items[start : start + page_size]
    meta = PageMeta(
        page=page,
        page_size=page_size,
        total_items=len(items),
        total_pages=math.ceil(len(items) / page_size) if items else 0,
    )
    return chunk, meta


_NOT_FOUND = {404: {"model": ErrorResponse, "description": "Resource does not exist"}}
_VALIDATION = {422: {"description": "Request validation failed (see error details)"}}

# ---------------------------------------------------------------------------
# Application
# ---------------------------------------------------------------------------

app = FastAPI(
    title=APP_NAME,
    version=APP_VERSION,
    description=(
        "A compact store management API kept in memory. It exists to show how YaoDoc "
        "documents and lets you debug a FastAPI service: paginated list endpoints, "
        "enum filters, nested request and response models, file uploads and a small "
        "set of realistic status codes.\n\n"
        "All data resets when the process restarts. See **Documentation → Getting Started** "
        "in the sidebar for sample identifiers."
    ),
)

app.openapi_tags = [
    {"name": "Users", "description": "Customer accounts and profiles", "x-yao-api-order": 1},
    {"name": "Products", "description": "Catalogue management", "x-yao-api-order": 2},
    {"name": "Orders", "description": "Placing and tracking orders", "x-yao-api-order": 3},
    {"name": "Files", "description": "Auxiliary file uploads", "x-yao-api-order": 4},
    {"name": "System", "description": "Service health", "x-yao-api-order": 5},
]

# ---------------------------------------------------------------------------
# Users
# ---------------------------------------------------------------------------


@app.get(
    "/users",
    tags=["Users"],
    summary="List users",
    description="Browse registered users with optional text search, role filter and pagination.",
    response_model=UserPage,
    **order(1),
)
def list_users(
    q: Optional[str] = Query(
        None, min_length=2, max_length=50, description="Case-insensitive match on name or e-mail"
    ),
    role: Optional[UserRole] = Query(None, description="Only return users with this role"),
    page: int = Query(1, ge=1, description="Page number (1-based)"),
    page_size: int = Query(20, ge=1, le=100, description="Items per page"),
) -> UserPage:
    users = list(store.users.values())
    if q:
        needle = q.lower()
        users = [u for u in users if needle in u.name.lower() or needle in u.email.lower()]
    if role is not None:
        users = [u for u in users if u.role is role]
    users.sort(key=lambda u: u.id)
    chunk, meta = paginate(users, page, page_size)
    return UserPage(items=chunk, **meta.model_dump())


@app.get(
    "/users/{user_id}",
    tags=["Users"],
    summary="Get user details",
    description="Look up a single user by identifier, including saved addresses.",
    response_model=User,
    responses=_NOT_FOUND,
    **order(2),
)
def get_user(
    user_id: int = Path(ge=1, description="Identifier of the user"),
) -> User:
    user = store.users.get(user_id)
    if user is None:
        return error(404, "not_found", f"User {user_id} does not exist")
    return user


@app.post(
    "/users",
    tags=["Users"],
    summary="Create user",
    description="Register a new user. E-mail addresses are unique; a duplicate returns `409 Conflict`.",
    response_model=User,
    status_code=201,
    responses={
        201: {"description": "User created"},
        409: {"model": ErrorResponse, "description": "E-mail address already registered"},
        **_VALIDATION,
    },
    **order(3),
)
def create_user(payload: UserCreate, response: Response) -> User:
    if any(u.email.lower() == payload.email.lower() for u in store.users.values()):
        return error(409, "email_taken", f"A user with e-mail {payload.email} already exists")
    user_id = store.next_user_id
    store.next_user_id += 1
    user = User(id=user_id, created_at=store.now(), **payload.model_dump())
    store.users[user_id] = user
    response.headers["Location"] = f"/users/{user_id}"
    return user


# ---------------------------------------------------------------------------
# Products
# ---------------------------------------------------------------------------


@app.get(
    "/products",
    tags=["Products"],
    summary="List products",
    description="Browse the catalogue with text search, category and price filters, sorting and pagination.",
    response_model=ProductPage,
    **order(1),
)
def list_products(
    q: Optional[str] = Query(None, min_length=2, max_length=50, description="Match on name, SKU or tags"),
    category: Optional[ProductCategory] = Query(None, description="Only return products in this category"),
    min_price: Optional[float] = Query(None, gt=0, description="Lower price bound in USD"),
    max_price: Optional[float] = Query(None, gt=0, description="Upper price bound in USD"),
    in_stock: Optional[bool] = Query(None, description="`true` for stock > 0, `false` for out of stock"),
    sort: Literal["name", "price_asc", "price_desc"] = Query("name", description="Sort order"),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
) -> ProductPage:
    products = list(store.products.values())
    if q:
        needle = q.lower()
        products = [
            p
            for p in products
            if needle in p.name.lower() or needle in p.sku.lower() or any(needle in t.lower() for t in p.tags)
        ]
    if category is not None:
        products = [p for p in products if p.category is category]
    if min_price is not None:
        products = [p for p in products if p.price >= min_price]
    if max_price is not None:
        products = [p for p in products if p.price <= max_price]
    if in_stock is not None:
        products = [p for p in products if (p.stock > 0) is in_stock]
    if sort == "name":
        products.sort(key=lambda p: p.name.lower())
    elif sort == "price_asc":
        products.sort(key=lambda p: p.price)
    else:
        products.sort(key=lambda p: p.price, reverse=True)
    chunk, meta = paginate(products, page, page_size)
    return ProductPage(items=chunk, **meta.model_dump())


@app.get(
    "/products/{product_id}",
    tags=["Products"],
    summary="Get product details",
    description="Look up a single product, including dimensions when the product is physical.",
    response_model=Product,
    responses=_NOT_FOUND,
    **order(2),
)
def get_product(
    product_id: int = Path(ge=1, description="Identifier of the product"),
) -> Product:
    product = store.products.get(product_id)
    if product is None:
        return error(404, "not_found", f"Product {product_id} does not exist")
    return product


@app.post(
    "/products",
    tags=["Products"],
    summary="Create product",
    description="Add a product to the catalogue. SKUs are unique; a duplicate returns `409 Conflict`.",
    response_model=Product,
    status_code=201,
    responses={
        201: {"description": "Product created"},
        409: {"model": ErrorResponse, "description": "SKU already in use"},
        **_VALIDATION,
    },
    **order(3),
)
def create_product(payload: ProductCreate, response: Response) -> Product:
    if any(p.sku == payload.sku for p in store.products.values()):
        return error(409, "sku_taken", f"A product with SKU {payload.sku} already exists")
    product_id = store.next_product_id
    store.next_product_id += 1
    product = Product(id=product_id, created_at=store.now(), **payload.model_dump())
    store.products[product_id] = product
    response.headers["Location"] = f"/products/{product_id}"
    return product


@app.put(
    "/products/{product_id}",
    tags=["Products"],
    summary="Update product",
    description="Replace all editable fields of a product. The identifier and creation timestamp are preserved.",
    response_model=Product,
    responses={
        **_NOT_FOUND,
        409: {"model": ErrorResponse, "description": "New SKU already in use by another product"},
        **_VALIDATION,
    },
    **order(4),
)
def update_product(
    payload: ProductCreate,
    product_id: int = Path(ge=1, description="Identifier of the product"),
) -> Product:
    existing = store.products.get(product_id)
    if existing is None:
        return error(404, "not_found", f"Product {product_id} does not exist")
    if any(p.id != product_id and p.sku == payload.sku for p in store.products.values()):
        return error(409, "sku_taken", f"A product with SKU {payload.sku} already exists")
    updated = Product(id=product_id, created_at=existing.created_at, **payload.model_dump())
    store.products[product_id] = updated
    return updated


@app.delete(
    "/products/{product_id}",
    tags=["Products"],
    summary="Delete product",
    description="Remove a product from the catalogue. Existing orders keep their price snapshots.",
    status_code=204,
    responses={204: {"description": "Product deleted, no body"}, **_NOT_FOUND},
    **order(5),
)
def delete_product(
    product_id: int = Path(ge=1, description="Identifier of the product"),
) -> Response:
    if product_id not in store.products:
        return error(404, "not_found", f"Product {product_id} does not exist")
    del store.products[product_id]
    return Response(status_code=204)


# ---------------------------------------------------------------------------
# Orders
# ---------------------------------------------------------------------------


@app.get(
    "/orders",
    tags=["Orders"],
    summary="List orders",
    description="Browse orders with optional status and customer filters. A provided `X-Request-Id` is echoed back.",
    response_model=OrderPage,
    **order(1),
)
def list_orders(
    response: Response,
    status: Optional[OrderStatus] = Query(None, description="Only return orders in this status"),
    customer_id: Optional[int] = Query(None, ge=1, description="Only return orders of this customer"),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    x_request_id: Optional[str] = Header(
        None,
        alias="X-Request-Id",
        max_length=64,
        description="Client correlation identifier, echoed in the response headers",
    ),
) -> OrderPage:
    if x_request_id:
        response.headers["X-Request-Id"] = x_request_id
    orders = list(store.orders.values())
    if status is not None:
        orders = [o for o in orders if o.status is status]
    if customer_id is not None:
        orders = [o for o in orders if o.customer_id == customer_id]
    orders.sort(key=lambda o: o.id)
    chunk, meta = paginate(orders, page, page_size)
    return OrderPage(items=chunk, **meta.model_dump())


@app.get(
    "/orders/{order_id}",
    tags=["Orders"],
    summary="Get order details",
    description="Look up an order with its resolved line items, delivery details and total.",
    response_model=Order,
    responses=_NOT_FOUND,
    **order(2),
)
def get_order(
    order_id: int = Path(ge=1000, description="Identifier of the order"),
) -> Order:
    order_ = store.orders.get(order_id)
    if order_ is None:
        return error(404, "not_found", f"Order {order_id} does not exist")
    return order_


@app.post(
    "/orders",
    tags=["Orders"],
    summary="Create order",
    description=(
        "Place a new order. Every line must reference an existing product; "
        "unit prices are copied from the catalogue at order time."
    ),
    response_model=Order,
    status_code=201,
    responses={
        201: {"description": "Order created (status `pending`)"},
        400: {"model": ErrorResponse, "description": "One or more lines reference an unknown product"},
        404: {"model": ErrorResponse, "description": "Customer does not exist"},
        **_VALIDATION,
    },
    **order(3),
)
def create_order(payload: OrderCreate, response: Response) -> Order:
    customer = store.users.get(payload.customer_id)
    if customer is None:
        return error(404, "not_found", f"User {payload.customer_id} does not exist")
    details: dict[str, str] = {}
    items: list[OrderItem] = []
    for index, line in enumerate(payload.items):
        product = store.products.get(line.product_id)
        if product is None:
            details[f"items.{index}.product_id"] = f"Product {line.product_id} does not exist"
            continue
        items.append(
            OrderItem(
                product_id=product.id,
                quantity=line.quantity,
                product_name=product.name,
                unit_price=product.price,
            )
        )
    if details:
        return error(400, "invalid_order", "The order references products that do not exist", details)
    order_id = store.next_order_id
    store.next_order_id += 1
    order_ = Order(
        id=order_id,
        customer_id=payload.customer_id,
        items=items,
        status=OrderStatus.pending,
        total_amount=round(sum(i.unit_price * i.quantity for i in items), 2),
        delivery=payload.delivery,
        notes=payload.notes,
        created_at=store.now(),
    )
    store.orders[order_id] = order_
    response.headers["Location"] = f"/orders/{order_id}"
    return order_


@app.patch(
    "/orders/{order_id}/status",
    tags=["Orders"],
    summary="Update order status",
    description=(
        "Move an order to a new status. Completed and cancelled orders are final and "
        "cannot be changed (`409 Conflict`)."
    ),
    response_model=Order,
    responses={
        **_NOT_FOUND,
        409: {"model": ErrorResponse, "description": "Order is already completed or cancelled"},
        **_VALIDATION,
    },
    **order(4),
)
def update_order_status(
    payload: OrderStatusUpdate,
    order_id: int = Path(ge=1000, description="Identifier of the order"),
) -> Order:
    order_ = store.orders.get(order_id)
    if order_ is None:
        return error(404, "not_found", f"Order {order_id} does not exist")
    if order_.status in FINAL_ORDER_STATUSES:
        return error(
            409,
            "order_finalized",
            f"Order {order_id} is {order_.status.value} and can no longer be changed",
        )
    order_.status = payload.status
    store.orders[order_id] = order_
    return order_


# ---------------------------------------------------------------------------
# Files
# ---------------------------------------------------------------------------


@app.post(
    "/files/upload",
    tags=["Files"],
    summary="Upload a file",
    description=(
        "Accept a multipart upload, inspect it and return a receipt. The content is hashed and "
        "discarded; nothing is stored or executed. Uploads above 2 MB are rejected with `413`."
    ),
    response_model=UploadReceipt,
    status_code=201,
    responses={
        201: {"description": "File received and inspected"},
        413: {"model": ErrorResponse, "description": "File exceeds the 2 MB limit"},
        **_VALIDATION,
    },
    **order(1),
)
async def upload_file(
    file: UploadFile = File(description="Any file up to 2 MB"),
    purpose: Literal["avatar", "invoice", "support-ticket", "other"] = Form(
        "other", description="Why the file is uploaded"
    ),
    description: str = Form("", max_length=200, description="Optional free-text description"),
) -> UploadReceipt:
    content = await file.read()
    if len(content) > MAX_UPLOAD_BYTES:
        return error(
            413,
            "file_too_large",
            f"Uploads are limited to {MAX_UPLOAD_BYTES // (1024 * 1024)} MB",
        )
    return UploadReceipt(
        file_name=file.filename or "unnamed",
        content_type=file.content_type or "application/octet-stream",
        size_bytes=len(content),
        sha256=hashlib.sha256(content).hexdigest(),
        purpose=purpose,
        description=description,
        received_at=store.now(),
    )


# ---------------------------------------------------------------------------
# System
# ---------------------------------------------------------------------------


@app.get(
    "/health",
    tags=["System"],
    summary="Health check",
    description="Report process liveness, version and the state of (in-memory) dependencies.",
    response_model=HealthReport,
    **order(1),
)
def health() -> HealthReport:
    return HealthReport(
        status="ok",
        version=APP_VERSION,
        uptime_seconds=round(time.monotonic() - _started_at, 3),
        dependencies={"database": "in-memory (seeded)", "storage": "not used", "mail": "not used"},
    )


# ---------------------------------------------------------------------------
# YaoDoc documentation (default mount path /yaodoc, no login required)
# ---------------------------------------------------------------------------

GETTING_STARTED = """\
# Getting started

This service is a small **Store Management API** that lives entirely in memory. It exists so you can
explore YaoDoc with realistic endpoints: try the **Debugger** tab on any operation, switch on
**Mock** to synthesize a response from the schema, or export the whole documentation from the
toolbar.

## Sample identifiers

| Resource | IDs |
| --- | --- |
| Users | `1` (admin), `2`, `3` |
| Products | `101`, `102` (out of stock), `103`, `104` |
| Orders | `1001`, `1002`, `1003` |

## Things to try

- `GET /products` supports `category`, `min_price`, `in_stock` and `sort` - combine them and watch the
  pagination metadata.
- `POST /orders` copies the catalogue price into each line; send an unknown `product_id` to see a
  structured `400` response with per-field details.
- `PATCH /orders/1001/status` works, while `PATCH /orders/1002/status` after cancelling it returns `409`.
- `POST /files/upload` hashes what you upload and returns a receipt; nothing is stored.

All changes are discarded when the process restarts.
"""

YaoDoc(
    app,
    title=APP_NAME,
    description=(
        "A compact, in-memory store management API for exploring YaoDoc.\n\n"
        "- **Users**, **Products**, **Orders**, **Files** and **System** groups cover path, query and header "
        "parameters, pagination, enum filters, nested models, request/response examples and several status codes.\n"
        "- The debugger works against the live in-memory data; sample IDs are listed in *Documentation → Getting Started*.\n"
        "- No login is required for this demo; everything resets on restart."
    ),
    group_order=["Users", "Products", "Orders", "Files", "System"],
    custom_docs=[{"id": "getting-started", "name": "Getting Started", "markdown": GETTING_STARTED}],
)
