"""把前端构建产物 frontend/dist 同步进 yao_api/ui/dist（wheel 打包用）。

本地重新 build 前端后运行：

    python scripts/sync_ui_dist.py

CI 的 build job 也会调用本脚本，确保 wheel 内含最新前端产物。
"""
from __future__ import annotations

import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "frontend" / "dist"
DST = ROOT / "yao_api" / "ui" / "dist"


def main() -> int:
    if not SRC.exists():
        print(f"[sync_ui_dist] 源目录不存在：{SRC}\n请先在前端执行 `npm run build:docs`")
        return 1
    if DST.exists():
        shutil.rmtree(DST)
    shutil.copytree(SRC, DST)
    n = sum(1 for _ in DST.rglob("*") if _.is_file())
    print(f"[sync_ui_dist] 已同步 {n} 个文件：{SRC} -> {DST}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
