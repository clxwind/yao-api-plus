"""文档登录鉴权（Basic Auth）。

设计要点：
- 用户名（``doc_username``）与密码（``doc_password``）由使用方在 ``YaoAPI``
  中**成对设置**；两者均非空才启用鉴权，任一为空则文档完全公开（无默认用户名）。
- 仅数据接口（spec / config）受保护；SPA 静态产物保持公开，使前端可以先渲染
  登录页、再由用户提交凭证拉取受保护数据（与 Knife4j 文档密码行为一致）。
- 校验失败返回 401 JSON，**不**携带 ``WWW-Authenticate``，避免浏览器弹出原生登录框覆盖自定义登录页；用户名/密码用恒定时间比较，防时序侧信道。
"""

from __future__ import annotations

import base64
import hmac
import threading
import time
from typing import Dict, List, Optional, Tuple


def basic_credentials(password: str, username: str) -> str:
    """构造前端要发送的 ``Authorization`` 头值。"""
    raw = f"{username}:{password}".encode("utf-8")
    return "Basic " + base64.b64encode(raw).decode("ascii")


def parse_basic(header: Optional[str]) -> Optional[Tuple[str, str]]:
    """解析 ``Authorization: Basic xxx``，返回 (username, password)。"""
    if not header or not header.startswith("Basic "):
        return None
    try:
        decoded = base64.b64decode(header[6:].strip()).decode("utf-8")
    except Exception:
        return None
    user, sep, pw = decoded.partition(":")
    if not sep:
        return None
    return user, pw


def verify(header: Optional[str], password: str, username: str) -> bool:
    """校验请求头是否匹配文档用户名/密码（恒定时间比较，防时序侧信道）。"""
    if not password:
        return True
    creds = parse_basic(header)
    if creds is None:
        return False
    return hmac.compare_digest(creds[0], username) and hmac.compare_digest(creds[1], password)


class AuthRateLimiter:
    """极简 in-memory 失败尝试滑动窗口（单实例）。

    仅统计**失败**的鉴权尝试，按客户端 IP 计数；达到阈值后该 IP 的受保护接口
    直接返回 429，缓解密码爆破。窗口外的记录会自动过期。

    生产多实例部署时，请改用 Redis 等共享存储（替换 ``_failures`` 即可），否则
    各实例独立计数、限速效果会被水平扩展稀释。
    """

    def __init__(self, max_failures: int = 50, window_seconds: int = 60) -> None:
        self.max_failures = max_failures
        self.window = window_seconds
        self._lock = threading.Lock()
        self._failures: Dict[str, List[float]] = {}

    def _prune(self, key: str, now: float) -> List[float]:
        cutoff = now - self.window
        kept = [t for t in self._failures.get(key, []) if t >= cutoff]
        if kept:
            self._failures[key] = kept
        else:
            # 过期记录清空后移除键，避免长期运行时按 IP 累积空条目
            self._failures.pop(key, None)
        return kept

    def record_failure(self, key: str) -> None:
        with self._lock:
            now = time.time()
            hits = self._failures.setdefault(key, [])
            hits.append(now)
            self._prune(key, now)

    def is_blocked(self, key: str) -> bool:
        with self._lock:
            now = time.time()
            return len(self._prune(key, now)) >= self.max_failures

    def reset(self, key: str) -> None:
        with self._lock:
            self._failures.pop(key, None)
