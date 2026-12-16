"""yao_api_plus — Python 版 Knife4j 服务层（yao-api-plus）。

把自研前端 SPA 挂载到任意 ASGI / WSGI 应用，并提供文档密码鉴权、
可选的多服务 OpenAPI 聚合。FastAPI 用户零改造业务代码即可获得
本土化的 API 文档体验。
"""

__version__ = "0.2.1"

from .core import YaoAPI
from .decorators import order

# Flask / Django 为可选依赖，未安装时不阻断核心包导入
try:
    from .flask_adapter import YaoFlask
except ImportError:  # pragma: no cover
    YaoFlask = None  # type: ignore[assignment]

try:
    from .django_adapter import YaoDjango
except ImportError:  # pragma: no cover
    YaoDjango = None  # type: ignore[assignment]

__all__ = ["YaoAPI", "YaoFlask", "YaoDjango", "order", "__version__"]
