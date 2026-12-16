"""维护 yao-api-plus 的版本号声明。

同步更新以下属于项目自身的版本字段：

- pyproject.toml
- src/yao_api_plus/__init__.py
- frontend/package.json
- frontend/package-lock.json（顶层与 packages[""] 中的项目版本）
- uv.lock（yao-api-plus 包自身的版本）

用法：
    uv run python scripts/bump_version.py patch          # 0.2.1 -> 0.2.2
    uv run python scripts/bump_version.py minor          # 0.2.1 -> 0.3.0
    uv run python scripts/bump_version.py major          # 0.2.1 -> 1.0.0
    uv run python scripts/bump_version.py --set 0.2.3    # 直接指定
    uv run python scripts/bump_version.py --check        # 只校验版本声明一致性
    uv run python scripts/bump_version.py --check --expect v0.3.0
    uv run python scripts/bump_version.py patch --tag    # bump 后打 git tag v0.2.2
    uv run python scripts/bump_version.py patch --commit # bump 后 git commit

注意：--tag / --commit 需本地有 git。仅打印新版本（不写文件）可用 --dry-run。
本脚本不修改 README、CHANGELOG 等历史文档，也不修改第三方依赖版本。
"""
from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PYPROJECT = ROOT / "pyproject.toml"
INIT = ROOT / "src" / "yao_api_plus" / "__init__.py"
PACKAGE_JSON = ROOT / "frontend" / "package.json"
PACKAGE_LOCK = ROOT / "frontend" / "package-lock.json"
UV_LOCK = ROOT / "uv.lock"
VERSION_RE = re.compile(r"^\d+\.\d+\.\d+$")


def _read_pyproject_name_and_version() -> tuple[str, str]:
    text = PYPROJECT.read_text(encoding="utf-8")
    version = re.search(r'(?m)^version\s*=\s*["\']([^"\']+)["\']', text)
    name = re.search(r'(?m)^name\s*=\s*["\']([^"\']+)["\']', text)
    if not version or not name:
        sys.exit("[bump] 未能在 pyproject.toml 中读取项目名称或版本")
    return name.group(1), version.group(1)


def _read_init_version() -> str:
    text = INIT.read_text(encoding="utf-8")
    match = re.search(r'__version__\s*=\s*["\']([^"\']+)["\']', text)
    if not match:
        sys.exit("[bump] 未能在 src/yao_api_plus/__init__.py 中读取 __version__")
    return match.group(1)


def _read_frontend_versions() -> tuple[str, str]:
    package = json.loads(PACKAGE_JSON.read_text(encoding="utf-8"))
    lock = json.loads(PACKAGE_LOCK.read_text(encoding="utf-8"))
    try:
        return package["version"], lock["packages"][""]["version"]
    except (KeyError, TypeError):
        sys.exit("[bump] 未能从 frontend/package.json 或 package-lock.json 读取项目版本")


def _read_uv_lock_version(package_name: str) -> str:
    text = UV_LOCK.read_text(encoding="utf-8")
    pattern = (
        r"\[\[package\]\]\r?\nname = \""
        + re.escape(package_name)
        + r"\"\r?\nversion = \"([^\"]+)\""
    )
    match = re.search(pattern, text)
    if not match:
        sys.exit(f"[bump] 未能在 uv.lock 中找到 {package_name} 的版本")
    return match.group(1)


def read_versions() -> dict[str, str]:
    name, pyproject_version = _read_pyproject_name_and_version()
    package_version, lock_version = _read_frontend_versions()
    return {
        "pyproject.toml": pyproject_version,
        "src/yao_api_plus/__init__.py": _read_init_version(),
        "frontend/package.json": package_version,
        "frontend/package-lock.json": lock_version,
        "uv.lock": _read_uv_lock_version(name),
    }


def check_versions(expect: str | None = None) -> str:
    versions = read_versions()
    for label, version in versions.items():
        if not VERSION_RE.fullmatch(version):
            sys.exit(f"[bump] {label} 的版本号格式非法：{version!r}（需为 X.Y.Z）")
    if len(set(versions.values())) != 1:
        details = "\n".join(f"  {label} = {version!r}" for label, version in versions.items())
        sys.exit(f"[bump] 版本声明不一致，请先对齐：\n{details}")

    version = versions["pyproject.toml"]
    if expect:
        expected = expect[1:] if expect.startswith("v") else expect
        if not VERSION_RE.fullmatch(expected):
            sys.exit(f"[bump] 期望版本格式非法：{expect!r}（需为 X.Y.Z 或 vX.Y.Z）")
        if expected != version:
            sys.exit(
                f"[bump] 期望版本 {expected!r} 与项目版本 {version!r} 不一致："
                "请确认 Git Tag 与版本声明"
            )
    return version


def _bump(current: str, part: str) -> str:
    if not VERSION_RE.fullmatch(current):
        sys.exit(f"[bump] 无法解析当前版本号 {current!r}（需为 X.Y.Z）")
    major, minor, patch = (int(x) for x in current.split("."))
    if part == "major":
        major, minor, patch = major + 1, 0, 0
    elif part == "minor":
        minor, patch = minor + 1, 0
    elif part == "patch":
        patch += 1
    return f"{major}.{minor}.{patch}"


def _replace_once(pattern: str, text: str, new_version: str, label: str) -> str:
    updated, count = re.subn(pattern, lambda m: m.group(1) + new_version + m.group(2), text)
    if count != 1:
        sys.exit(f"[bump] 未能在 {label} 中唯一定位需要更新的版本字段（匹配 {count} 次）")
    return updated


def _write(new_version: str) -> None:
    name, _ = _read_pyproject_name_and_version()

    ptext = PYPROJECT.read_text(encoding="utf-8")
    ptext = _replace_once(
        r'(?m)^(version\s*=\s*")[^"]+(")$',
        ptext,
        new_version,
        "pyproject.toml",
    )

    itext = INIT.read_text(encoding="utf-8")
    itext = _replace_once(
        r'(__version__\s*=\s*")[^"]+(")',
        itext,
        new_version,
        "src/yao_api_plus/__init__.py",
    )

    jtext = PACKAGE_JSON.read_text(encoding="utf-8")
    jtext = _replace_once(
        r'(?m)^(\s{2}"version":\s*")[^"]+(",?)$',
        jtext,
        new_version,
        "frontend/package.json",
    )

    ltext = PACKAGE_LOCK.read_text(encoding="utf-8")
    ltext = _replace_once(
        r'(?m)^(\s{2}"version":\s*")[^"]+(",?)$',
        ltext,
        new_version,
        "frontend/package-lock.json 顶层版本",
    )
    ltext = _replace_once(
        r'("packages":\s*\{\s*"":\s*\{\s*"name":\s*"[^"]+",\s*"version":\s*")[^"]+(")',
        ltext,
        new_version,
        "frontend/package-lock.json 根包版本",
    )

    utext = UV_LOCK.read_text(encoding="utf-8")
    utext = _replace_once(
        r'(\[\[package\]\]\r?\nname = "'
        + re.escape(name)
        + r'"\r?\nversion = ")[^"]+(")',
        utext,
        new_version,
        "uv.lock",
    )

    # 所有替换都成功后再写回，避免中途失败留下半更新状态。
    PYPROJECT.write_text(ptext, encoding="utf-8")
    INIT.write_text(itext, encoding="utf-8")
    PACKAGE_JSON.write_text(jtext, encoding="utf-8")
    PACKAGE_LOCK.write_text(ltext, encoding="utf-8")
    UV_LOCK.write_text(utext, encoding="utf-8")


def main() -> int:
    ap = argparse.ArgumentParser(description="维护 yao-api-plus 版本声明")
    action = ap.add_mutually_exclusive_group(required=True)
    action.add_argument("part", nargs="?", choices=["major", "minor", "patch"], help="自增级别")
    action.add_argument("--set", dest="explicit", help="直接指定版本号 X.Y.Z")
    action.add_argument("--check", action="store_true", help="只校验所有版本声明一致性")
    ap.add_argument("--expect", help="与 --check 搭配，校验项目版本等于指定值（可为 vX.Y.Z）")
    ap.add_argument("--tag", action="store_true", help="bump 后打 git tag vX.Y.Z")
    ap.add_argument("--commit", action="store_true", help="bump 后 git commit")
    ap.add_argument("--dry-run", action="store_true", help="只打印新版本，不写文件")
    args = ap.parse_args()

    if args.expect and not args.check:
        ap.error("--expect 需与 --check 一起使用")
    if args.check:
        if args.tag or args.commit or args.dry_run or args.explicit:
            ap.error("--check 不能与 --tag / --commit / --dry-run / --set 同时使用")
        version = check_versions(args.expect)
        print(f"[bump] 版本校验通过：{version}")
        return 0

    old = check_versions()
    if args.explicit:
        new = args.explicit[1:] if args.explicit.startswith("v") else args.explicit
        if not VERSION_RE.fullmatch(new):
            sys.exit(f"[bump] 目标版本格式非法：{args.explicit!r}（需为 X.Y.Z）")
    else:
        new = _bump(old, args.part)

    if args.dry_run:
        print(f"[bump] {old} -> {new}（dry-run，未写入）")
        return 0

    _write(new)
    print(f"[bump] 版本已更新：{old} -> {new}")

    msg = f"release: {new}"
    if args.commit:
        files = [PYPROJECT, INIT, PACKAGE_JSON, PACKAGE_LOCK, UV_LOCK]
        subprocess.run(["git", "add", *(str(path) for path in files)], check=True, cwd=ROOT)
        subprocess.run(["git", "commit", "-m", msg], check=True, cwd=ROOT)
        print(f"[bump] 已提交：{msg}")
    if args.tag:
        subprocess.run(["git", "tag", f"v{new}"], check=True, cwd=ROOT)
        print(f"[bump] 已打 tag：v{new}（记得 git push --tags）")
    return 0


if __name__ == "__main__":
    sys.exit(main())
