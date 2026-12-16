"""把前端构建产物 frontend/dist 同步进 src/yaodoc/ui/dist（wheel 打包用）。

本地重新 build 前端后运行：

    uv run python scripts/sync_ui_dist.py

CI 的 build job 也会调用本脚本，确保 wheel 内含最新前端产物。

契约：生产构建使用相对 base（./），index.html 中的资源引用必须是 ./assets/ 下的相对路径，
这样同一份产物可以挂载到任意 mount_path（默认 /yaodoc）。同步前还会拒绝绝对资源路径
（包括当前 /yaodoc/ 与历史 /yao-api/ 等品牌路径），并跳过 yaodoc/、yao-api/ 开发 Mock
目录，防止历史或开发构建产物污染内置 UI。
"""
from __future__ import annotations

import re
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "frontend" / "dist"
DST = ROOT / "src" / "yaodoc" / "ui" / "dist"

# 任何绝对资源路径都不允许；品牌前缀单独列出，用于明确识别新名称或历史名称的绝对路径构建。
# 保留 /yao-api/、/docs/yao-api/、/yao-api-plus/ 等历史名称检查，避免历史构建产物再次污染内置 UI。
_BRAND_ABSOLUTE_PREFIXES = (
    "/yaodoc/",
    "/docs/yaodoc/",
    "/yao-api/",
    "/docs/yao-api/",
    "/yao-api-plus/",
    "/docs/yao-api-plus/",
)

# 开发期 Mock 目录不能进入内置生产 UI；旧 yao-api/ 目录继续保留检查，防止历史产物污染。
_MOCK_DIRECTORIES = ("yaodoc", "yao-api")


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
    # 相对 base 契约：只接受 ./assets/ 开头的相对引用；任何绝对路径都拒绝。
    refs = re.findall(r'(?:src|href)="(\./[^"]+)"', html)
    absolute = re.findall(r'(?:src|href)="(/[^"]+)"', html)
    brand_absolute = [r for r in absolute if r.startswith(_BRAND_ABSOLUTE_PREFIXES)]
    if brand_absolute:
        print(
            "[sync_ui_dist] index.html 含品牌绝对路径资源引用"
            f"（生产构建必须使用 './' 相对 base；检测到：{brand_absolute}）。"
            "可能来自历史构建产物或错误的 base 配置，请重建后重试"
        )
        return 1
    if absolute:
        print(f"[sync_ui_dist] index.html 含绝对路径资源引用（无法挂载到自定义路径）：{absolute}")
        return 1
    if not refs:
        print("[sync_ui_dist] index.html 未引用任何 ./ 相对路径资源，疑似 base 配置错误（应为 './'）")
        return 1
    missing = [r for r in refs if not (SRC / r.removeprefix("./")).is_file()]
    if missing:
        print(f"[sync_ui_dist] index.html 引用的资源不存在：{missing}")
        return 1
    source_maps = sorted(p.relative_to(SRC).as_posix() for p in SRC.rglob("*.map"))
    if source_maps:
        print(f"[sync_ui_dist] 生产构建不应包含 source map：{source_maps}")
        return 1
    for js in SRC.rglob("*.js"):
        if "sourceMappingURL=" in js.read_text(encoding="utf-8"):
            print(f"[sync_ui_dist] 生产 JS 不应引用 source map：{js.relative_to(SRC).as_posix()}")
            return 1
    mock_dirs = [name for name in _MOCK_DIRECTORIES if (SRC / name).is_dir()]
    if mock_dirs:
        names = "、".join(f"{name}/" for name in mock_dirs)
        print(
            f"[sync_ui_dist] 警告：构建产物包含开发 Mock 目录 {names}"
            "（publicDir 应为 false），将在复制时跳过，避免进入内置生产 UI"
        )
    stale = sorted(p.name for p in (DST / "assets").glob("*") ) if (DST / "assets").exists() else []
    if DST.exists():
        shutil.rmtree(DST, ignore_errors=True)
    if DST.exists():
        # 个别环境下 rmtree 可能因文件占用失败，二次尝试并明确报错
        shutil.rmtree(DST)
    shutil.copytree(
        SRC,
        DST,
        ignore=shutil.ignore_patterns(*mock_dirs) if mock_dirs else None,
    )
    n = sum(1 for _ in DST.rglob("*") if _.is_file())
    print(f"[sync_ui_dist] 已同步 {n} 个文件：{SRC} -> {DST}（清理旧文件 {len(stale)} 个）")
    return 0


if __name__ == "__main__":
    sys.exit(main())
