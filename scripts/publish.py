"""本地发布预检：构建 wheel/sdist 并执行 twine check，不执行 PyPI 上传。

正式发布由 GitHub Actions 的 Release 工作流通过 Trusted Publishing（OIDC）完成，
需要维护者人工触发并确认；本脚本不再读取或使用 PyPI API Token。

用法：
    uv run python scripts/publish.py
    uv run python scripts/publish.py --rebuild-ui

说明：
    - 构建前会校验所有项目版本声明一致；
    - --rebuild-ui 会重新执行前端构建并同步到包内；
    - 预检产物固定写入仓库根目录下的 dist-preflight/，不覆盖正式发行目录 dist/；
    - 不递归删除目录；只清理该目录内可确认的旧发行文件和 uv 生成的 .gitignore；
    - 拒绝符号链接、Windows junction 及其他目录重定向；
    - 产物必须恰好包含一个 wheel 和一个 sdist；
    - 脚本不会调用 twine upload，也不会查询或修改 PyPI 上的版本状态。
"""
from __future__ import annotations

import argparse
import os
import shutil
import stat
import subprocess
import sys
from pathlib import Path
from typing import Sequence

ROOT = Path(__file__).resolve().parent.parent
OUTPUT_DIR_NAME = "dist-preflight"
_REPARSE_POINT = 0x400  # FILE_ATTRIBUTE_REPARSE_POINT（Windows junction 等）
_ALLOWED_RELEASE_SUFFIXES = (".whl", ".tar.gz")
_ALLOWED_OUTPUT_FILES = {".gitignore"}


class PublishError(RuntimeError):
    """预检目录或预检产物不满足安全约束。"""


def _is_reparse_point(info: os.stat_result) -> bool:
    return bool(getattr(info, "st_file_attributes", 0) & _REPARSE_POINT)


def _assert_real_directory(path: Path) -> None:
    try:
        info = path.lstat()
    except FileNotFoundError:
        raise PublishError(f"目录不存在：{path}") from None
    if stat.S_ISLNK(info.st_mode) or _is_reparse_point(info):
        raise PublishError(f"拒绝使用符号链接或目录重定向：{path}")
    if not stat.S_ISDIR(info.st_mode):
        raise PublishError(f"路径不是真实目录：{path}")


def _assert_regular_file(entry: Path) -> None:
    try:
        info = entry.lstat()
    except FileNotFoundError:
        raise PublishError(f"条目不存在：{entry}") from None
    if (
        stat.S_ISLNK(info.st_mode)
        or _is_reparse_point(info)
        or not stat.S_ISREG(info.st_mode)
    ):
        raise PublishError(f"拒绝处理符号链接、重定向或非普通文件：{entry}")


def _assert_real_output_path(root: Path) -> Path:
    resolved_root = Path(root).resolve()
    _assert_real_directory(resolved_root)
    return resolved_root


def output_directory(root: Path | None = None) -> Path:
    """返回固定的预检目录路径；不接受命令行或调用方指定其他目录。"""
    base = _assert_real_output_path(ROOT if root is None else root)
    return base / OUTPUT_DIR_NAME


def _validate_release_files(entries: list[Path]) -> None:
    for entry in entries:
        _assert_regular_file(entry)
        if entry.name in _ALLOWED_OUTPUT_FILES or entry.name.endswith(_ALLOWED_RELEASE_SUFFIXES):
            continue
        raise PublishError(f"预检目录包含无法安全清理的条目：{entry}")


def prepare_output_directory(root: Path | None = None) -> Path:
    """创建或安全清理 dist-preflight，并返回该目录。

    已有目录只允许包含旧 wheel、sdist 以及 uv 生成的 .gitignore。
    任一未知条目、子目录、符号链接或 Windows junction 都会使清理整体中止，
    不会先删除已确认的条目。
    """
    directory = output_directory(root)
    try:
        directory.lstat()
    except FileNotFoundError:
        directory.mkdir()
        _assert_real_directory(directory)
        return directory

    _assert_real_directory(directory)
    entries = sorted(directory.iterdir())
    _validate_release_files(entries)
    for entry in entries:
        entry.unlink()
    _assert_real_directory(directory)
    if any(directory.iterdir()):
        raise PublishError(f"预检目录清理后仍存在条目：{directory}")
    return directory


def release_artifacts(directory: Path) -> list[Path]:
    """校验预检目录恰好有一个 wheel 和一个 sdist。"""
    _assert_real_directory(directory)
    entries = sorted(directory.iterdir())
    _validate_release_files(entries)
    wheels = [entry for entry in entries if entry.name.endswith(".whl")]
    sdists = [entry for entry in entries if entry.name.endswith(".tar.gz")]
    if len(wheels) != 1 or len(sdists) != 1:
        raise PublishError(
            f"预检产物必须恰好包含一个 wheel 和一个 sdist，实际："
            f"wheel={len(wheels)}，sdist={len(sdists)}"
        )
    return [wheels[0], sdists[0]]


def _run(cmd: list[str]) -> None:
    print("+ " + " ".join(cmd))
    subprocess.run(cmd, check=True, cwd=ROOT)


def _check_versions() -> None:
    _run([sys.executable, str(ROOT / "scripts" / "bump_version.py"), "--check"])


def _rebuild_ui() -> None:
    print("[publish] 重新构建前端（相对 base ./，不生成 source map）...")
    frontend = ROOT / "frontend"
    if not (frontend / "package.json").exists():
        sys.exit("[publish] 未找到 frontend/package.json，无法重建前端。")
    npm = shutil.which("npm") or "npm"
    subprocess.run([npm, "ci"], check=True, cwd=frontend)
    subprocess.run([npm, "run", "build:docs"], check=True, cwd=frontend)
    print("[publish] 同步前端产物到 src/yao_api_plus/ui/dist ...")
    subprocess.run([sys.executable, "scripts/sync_ui_dist.py"], check=True, cwd=ROOT)


def _build_distribution(directory: Path) -> None:
    uv = shutil.which("uv")
    if uv:
        _run([uv, "build", "--out-dir", str(directory)])
    else:
        _run([sys.executable, "-m", "build", "--outdir", str(directory)])


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="构建并校验 yao-api-plus 发行包（不上传 PyPI）")
    parser.add_argument("--rebuild-ui", action="store_true", help="构建前先重建并同步前端")
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    args = build_parser().parse_args(argv)

    _check_versions()
    try:
        dist = prepare_output_directory()
    except PublishError as exc:
        print(f"[publish] {exc}", file=sys.stderr)
        return 1

    if args.rebuild_ui:
        _rebuild_ui()

    _build_distribution(dist)
    try:
        artifacts = release_artifacts(dist)
    except PublishError as exc:
        print(f"[publish] {exc}", file=sys.stderr)
        return 1

    _run([sys.executable, "-m", "twine", "check", *(str(path) for path in artifacts)])
    print(f"[publish] 本地发布预检完成：{artifacts[0].name}, {artifacts[1].name}")
    print(f"[publish] 产物目录：{dist}")
    print("[publish] 未上传 PyPI；正式发布请在 GitHub Actions 中人工触发 Release 工作流（Trusted Publishing / OIDC）。")
    return 0


if __name__ == "__main__":
    sys.exit(main())
