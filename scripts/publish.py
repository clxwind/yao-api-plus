"""一键发布 yao-api 到 PyPI（本地 Token 流程）。

前置（只需一次）：
    pip install build twine

标准本地发布流程（每次发版）：
    1) 自增版本号（同步改 pyproject.toml 与 yao_api/__init__.py）：
        python scripts/bump_version.py patch        # 0.1.0 -> 0.1.1
    2) （仅当改了前端）重新构建并同步前端到包内：
        python scripts/publish.py --rebuild-ui       # 跑 npm build + sync_ui_dist
    3) 上传（令牌存在环境变量，不外泄）：
        # PowerShell：
        $env:TWINE_USERNAME="__token__"
        $env:TWINE_PASSWORD="pypi-你的令牌"           # 含 pypi- 前缀
        python scripts/publish.py
        # 或单变量写法：
        $env:PYPI_TOKEN="pypi-你的令牌"
        python scripts/publish.py

可选参数：
    --dry-run        仅构建 + twine check，不上传（无需令牌，提前排错）
    --no-build       跳过构建，直接上传已有 dist/
    --rebuild-ui     上传前先重新构建前端（npm ci + build:docs）并同步进包
    --skip-version-check  跳过「版本是否已存在于 PyPI」的在线检查（离线时用）

说明：
    PyPI 不允许上传重复版本号。脚本会在上传前查询
    https://pypi.org/pypi/<name>/json，若该版本已存在会直接中止并提示先 bump。
"""
from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import tomllib
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def _run(cmd: list[str]) -> None:
    print("+ " + " ".join(cmd))
    subprocess.run(cmd, check=True, cwd=ROOT)


def _read_pyproject() -> dict:
    return tomllib.load(open(ROOT / "pyproject.toml", "rb"))


def _check_version() -> str:
    pyproject = _read_pyproject()
    pkg_version = pyproject["project"]["version"]
    init_text = (ROOT / "yao_api" / "__init__.py").read_text(encoding="utf-8")
    m = re.search(r'__version__\s*=\s*["\']([^"\']+)["\']', init_text)
    init_v = m.group(1) if m else None
    if init_v != pkg_version:
        sys.exit(
            f"[publish] 版本不一致，请先对齐：\n"
            f"  pyproject.toml version = {pkg_version!r}\n"
            f"  yao_api/__init__.py __version__ = {init_v!r}\n"
            f"  可用：python scripts/bump_version.py patch"
        )
    print(f"[publish] 版本校验通过：{pkg_version}")
    return pkg_version


def _version_exists_on_pypi(name: str, version: str) -> bool | None:
    """查询 PyPI；返回 True/False，离线或异常返回 None（交由后续上传报错）。"""
    url = f"https://pypi.org/pypi/{name}/json"
    try:
        with urllib.request.urlopen(url, timeout=10) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        return version in data.get("releases", {})
    except Exception as e:  # 网络/离线/项目不存在均视为未知
        print(f"[publish] 无法查询 PyPI（{e}），跳过在线版本检查。")
        return None


def _rebuild_ui() -> None:
    print("[publish] 重新构建前端（base=/docs/yao-api/）...")
    frontend = ROOT / "frontend"
    if not (frontend / "package.json").exists():
        sys.exit("[publish] 未找到 frontend/package.json，无法重建前端。")
    subprocess.run(["npm", "ci"], check=True, cwd=frontend)
    subprocess.run(["npm", "run", "build:docs"], check=True, cwd=frontend)
    print("[publish] 同步前端产物到 yao_api/ui/dist ...")
    subprocess.run([sys.executable, "scripts/sync_ui_dist.py"], check=True, cwd=ROOT)


def main() -> int:
    ap = argparse.ArgumentParser(description="发布 yao-api 到 PyPI（本地 Token 流程）")
    ap.add_argument("--dry-run", action="store_true", help="仅构建 + twine check，不上传")
    ap.add_argument("--no-build", action="store_true", help="跳过构建，直接上传已有 dist/")
    ap.add_argument("--rebuild-ui", action="store_true", help="上传前先重建并同步前端")
    ap.add_argument("--skip-version-check", action="store_true", help="跳过 PyPI 在线版本检查")
    ap.add_argument("--dist", default="dist", help="产物目录（相对仓库根）")
    args = ap.parse_args()

    version = _check_version()

    if args.rebuild_ui:
        _rebuild_ui()

    pyproject = _read_pyproject()
    pkg_name = pyproject["project"]["name"]

    if not args.skip_version_check and not args.dry_run:
        exists = _version_exists_on_pypi(pkg_name, version)
        if exists is True:
            sys.exit(
                f"[publish] ❌ 版本 {version} 已存在于 PyPI，无法重复上传。\n"
                f"  请先自增版本号：python scripts/bump_version.py patch"
            )
        if exists is False:
            print(f"[publish] PyPI 上尚无 {version}，可发布。")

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

    username = os.environ.get("TWINE_USERNAME")
    password = os.environ.get("TWINE_PASSWORD")
    token = os.environ.get("PYPI_TOKEN")
    if token and not (username and password):
        username, password = "__token__", token

    if not (username and password):
        sys.exit(
            "[publish] 未检测到 PyPI 凭据。请设置：\n"
            "  PowerShell:\n"
            "    $env:TWINE_USERNAME=\"__token__\"\n"
            "    $env:TWINE_PASSWORD=\"pypi-你的令牌\"\n"
            "  或单变量：\n"
            "    $env:PYPI_TOKEN=\"pypi-你的令牌\""
        )

    _run([sys.executable, "-m", "twine", "upload", f"{args.dist}/*"])
    print(f"[publish] 上传完成 🎉  版本 {version} 已发布到 PyPI。")
    return 0


if __name__ == "__main__":
    sys.exit(main())
