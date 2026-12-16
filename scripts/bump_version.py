"""自增 yao-api-plus 版本号，并同步 pyproject.toml 与 src/yao_api_plus/__init__.py。

PyPI 不允许上传重复版本号，因此每次发版前必须先 bump。

用法：
    uv run python scripts/bump_version.py patch          # 0.2.1 -> 0.2.2
    uv run python scripts/bump_version.py minor          # 0.2.1 -> 0.3.0
    uv run python scripts/bump_version.py major          # 0.2.1 -> 1.0.0
    uv run python scripts/bump_version.py --set 0.2.3    # 直接指定
    uv run python scripts/bump_version.py patch --tag    # bump 后打 git tag v0.2.2
    uv run python scripts/bump_version.py patch --commit # bump 后 git commit

注意：--tag / --commit 需本地有 git。仅打印新版本（不写文件）可用 --dry-run。
"""
from __future__ import annotations

import argparse
import re
import subprocess
import sys
from pathlib import Path

import tomllib

ROOT = Path(__file__).resolve().parent.parent
PYPROJECT = ROOT / "pyproject.toml"
INIT = ROOT / "src" / "yao_api_plus" / "__init__.py"


def _current() -> str:
    v = tomllib.load(open(PYPROJECT, "rb"))["project"]["version"]
    return v


def _bump(v: str, part: str) -> str:
    m = re.fullmatch(r"(\d+)\.(\d+)\.(\d+)", v)
    if not m:
        sys.exit(f"[bump] 无法解析版本号 {v!r}（需为 X.Y.Z）")
    major, minor, patch = (int(x) for x in m.groups())
    if part == "major":
        major, minor, patch = major + 1, 0, 0
    elif part == "minor":
        minor, patch = minor + 1, 0
    elif part == "patch":
        patch += 1
    return f"{major}.{minor}.{patch}"


def _write(new_v: str) -> None:
    # pyproject.toml：version = "x.y.z"
    ptext = PYPROJECT.read_text(encoding="utf-8")
    ptext, n = re.subn(r'(version\s*=\s*["\'])[^"\']+(["\'])', lambda m: m.group(1) + new_v + m.group(2), ptext, count=1)
    if n != 1:
        sys.exit("[bump] 未能在 pyproject.toml 中替换 version")
    PYPROJECT.write_text(ptext, encoding="utf-8")

    # __init__.py：__version__ = "x.y.z"
    itext = INIT.read_text(encoding="utf-8")
    itext, n = re.subn(r'(__version__\s*=\s*["\'])[^"\']+(["\'])', lambda m: m.group(1) + new_v + m.group(2), itext, count=1)
    if n != 1:
        sys.exit("[bump] 未能在 __init__.py 中替换 __version__")
    INIT.write_text(itext, encoding="utf-8")


def main() -> int:
    ap = argparse.ArgumentParser(description="自增 yao-api-plus 版本号")
    grp = ap.add_mutually_exclusive_group(required=True)
    grp.add_argument("part", nargs="?", choices=["major", "minor", "patch"], help="自增级别")
    grp.add_argument("--set", dest="explicit", help="直接指定版本号 X.Y.Z")
    ap.add_argument("--tag", action="store_true", help="bump 后打 git tag vX.Y.Z")
    ap.add_argument("--commit", action="store_true", help="bump 后 git commit")
    ap.add_argument("--dry-run", action="store_true", help="只打印新版本，不写文件")
    args = ap.parse_args()

    old = _current()
    new = args.explicit if args.explicit else _bump(old, args.part)

    if args.dry_run:
        print(f"[bump] {old} -> {new}（dry-run，未写入）")
        return 0

    _write(new)
    print(f"[bump] 版本已更新：{old} -> {new}")

    msg = f"release: {new}"
    if args.commit:
        subprocess.run(["git", "add", str(PYPROJECT), str(INIT)], check=True, cwd=ROOT)
        subprocess.run(["git", "commit", "-m", msg], check=True, cwd=ROOT)
        print(f"[bump] 已提交：{msg}")
    if args.tag:
        subprocess.run(["git", "tag", f"v{new}"], check=True, cwd=ROOT)
        print(f"[bump] 已打 tag：v{new}（记得 git push --tags）")
    return 0


if __name__ == "__main__":
    sys.exit(main())
