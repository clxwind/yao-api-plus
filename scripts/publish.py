"""一键发布 yao-api 到 PyPI：版本校验 → build → twine check → upload。

沙箱/CI 无网时请改用 `--dry-run`（只构建 + 校验，不上传）。

⚠️ 仓库托管在 gitee 时的说明：
- 本项目的 `.github/workflows/*.yml` 是 GitHub Actions 格式，gitee 不会触发；
  若需要 gitee 上的自动构建/发布，需改用 Gitee Go。
- PyPI 的 Trusted Publisher（OIDC 免令牌）仅支持 GitHub/GitLab，gitee 不可用；
  因此 gitee 仓库请用下方「本地 Token 上传」方式发布。

本地用法（需有网 + PyPI Token）：
    pip install build twine
    # 方式 A：Token 上传（PowerShell 用 $env: 设置变量）
    $env:TWINE_USERNAME="__token__"
    $env:TWINE_PASSWORD="pypi-xxxxxxxx"
    python scripts/publish.py
    # 方式 B：只校验不发布
    python scripts/publish.py --dry-run
    # 方式 C：dist/ 已存在，跳过构建直接上传
    python scripts/publish.py --no-build
"""
from __future__ import annotations

import argparse
import os
import re
import shutil
import subprocess
import sys
import tomllib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def _run(cmd: list[str]) -> None:
    print("+ " + " ".join(cmd))
    subprocess.run(cmd, check=True, cwd=ROOT)


def _check_version() -> None:
    pyproject = tomllib.load(open(ROOT / "pyproject.toml", "rb"))
    pkg_version = pyproject["project"]["version"]
    init_text = (ROOT / "yao_api" / "__init__.py").read_text(encoding="utf-8")
    m = re.search(r'__version__\s*=\s*["\']([^"\']+)["\']', init_text)
    init_v = m.group(1) if m else None
    if init_v != pkg_version:
        sys.exit(
            f"[publish] 版本不一致，请先对齐：\n"
            f"  pyproject.toml version = {pkg_version!r}\n"
            f"  yao_api/__init__.py __version__ = {init_v!r}"
        )
    print(f"[publish] 版本校验通过：{pkg_version}")


def main() -> int:
    ap = argparse.ArgumentParser(description="发布 yao-api 到 PyPI")
    ap.add_argument("--dry-run", action="store_true", help="仅构建 + twine check，不上传")
    ap.add_argument("--no-build", action="store_true", help="跳过构建，直接上传已有 dist/")
    ap.add_argument("--dist", default="dist", help="产物目录（相对仓库根）")
    args = ap.parse_args()

    _check_version()

    dist = ROOT / args.dist
    if not args.no_build:
        if dist.exists():
            shutil.rmtree(dist)
        _run([sys.executable, "-m", "build"])

    # twine 校验产物完整性
    _run([sys.executable, "-m", "twine", "check", f"{args.dist}/*"])

    if args.dry_run:
        print("[publish] dry-run 完成，未上传。")
        return 0

    if not (os.environ.get("TWINE_USERNAME") and os.environ.get("TWINE_PASSWORD")):
        sys.exit(
            "[publish] 未检测到 TWINE_USERNAME/TWINE_PASSWORD。\n"
            "请先配置 PyPI Token：\n"
            "  export TWINE_USERNAME=__token__\n"
            "  export TWINE_PASSWORD=pypi-xxxxxxxx\n"
            "或改用 PyPI Trusted Publisher（OIDC）发布。"
        )

    _run([sys.executable, "-m", "twine", "upload", f"{args.dist}/*"])
    print("[publish] 上传完成 🎉")
    return 0


if __name__ == "__main__":
    sys.exit(main())
