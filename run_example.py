"""本地启动 example 演示服务。

推荐通过 uv 运行：
    uv run python run_example.py            # 默认 0.0.0.0:8000
    uv run python run_example.py --port 8023
然后访问 http://localhost:8000/docs/yao-api-plus/ （文档登录 admin / yao123）
"""

import argparse

import uvicorn

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="启动 yao-api-plus 演示应用")
    parser.add_argument("--host", default="0.0.0.0")
    parser.add_argument("--port", type=int, default=8000)
    args = parser.parse_args()
    uvicorn.run("example.main:app", host=args.host, port=args.port)
