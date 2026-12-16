"""把前端构建产物 frontend/dist 同步进 src/yao_api_plus/ui/dist（wheel 打包用）。

本地重新 build 前端后运行：

    uv run python scripts/sync_ui_dist.py

CI 的 build job 也会调用本脚本，确保 wheel 内含最新前端产物。
"""
from __future__ import annotations

import re
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "frontend" / "dist"
DST = ROOT / "src" / "yao_api_plus" / "ui" / "dist"


def main() -> int:
    if not SRC.exists():
        print(f"[sync_ui_dist] 源目录不存在：{SRC}\n请先在前端执行 `npm run build:docs`")
        return 1
    # 同步前校验产物完整性，避免把不完整/过期的构建打进 wheel
    index = SRC / "index.html"
    if not index.is_file():
        print(f"[sync_ui_dist] 构建产物缺少 index.html：{SRC}")
        return 1
    html = index.read_text(encoding="utf-8")
    refs = re.findall(r'(?:src|href)="(/docs/yao-api/[^"]+)"', html)
    if not refs:
        print("[sync_ui_dist] index.html 未引用任何 /docs/yao-api/ 资源，疑似 base 配置错误")
        return 1
    missing = [r for r in refs if not (SRC / r.removeprefix("/docs/yao-api/")).is_file()]
    if missing:
        print(f"[sync_ui_dist] index.html 引用的资源不存在：{missing}")
        return 1
    if (SRC / "yao-api").exists():
        print("[sync_ui_dist] 警告：构建产物包含开发 Mock 目录 yao-api/（publicDir 应为 false），已跳过复制")
    stale = sorted(p.name for p in (DST / "assets").glob("*") ) if (DST / "assets").exists() else []
    if DST.exists():
        shutil.rmtree(DST, ignore_errors=True)
    if DST.exists():
        # 个别环境下 rmtree 可能因文件占用失败，二次尝试并明确报错
        shutil.rmtree(DST)
    shutil.copytree(
        SRC,
        DST,
        ignore=shutil.ignore_patterns("yao-api") if (SRC / "yao-api").exists() else None,
    )
    n = sum(1 for _ in DST.rglob("*") if _.is_file())
    print(f"[sync_ui_dist] 已同步 {n} 个文件：{SRC} -> {DST}（清理旧文件 {len(stale)} 个）")
    return 0


if __name__ == "__main__":
    sys.exit(main())
