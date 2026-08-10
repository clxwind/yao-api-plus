"""本地启动 example 演示服务（注入 .deps 到 sys.path）。

managed python 会剥离 PYTHONPATH，故在此脚本内注入依赖目录后启动 uvicorn。

用法：
    python run_example.py
然后访问 http://localhost:8000/docs/yao-api （文档密码 yao123）
"""

import os
import sys

ROOT = os.path.dirname(os.path.abspath(__file__))
for _p in (os.path.join(ROOT, ".deps"), ROOT):
    if _p not in sys.path:
        sys.path.insert(0, _p)

import uvicorn  # noqa: E402

if __name__ == "__main__":
    uvicorn.run("example.main:app", host="0.0.0.0", port=8000)
