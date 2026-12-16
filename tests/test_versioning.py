"""版本声明同步脚本回归测试。

只在仓库外的临时副本中运行，不修改工作区的正式版本号。
"""

import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FILES = [
    "pyproject.toml",
    "uv.lock",
    "scripts/bump_version.py",
    "src/yao_api_plus/__init__.py",
    "frontend/package.json",
    "frontend/package-lock.json",
]


def _copy_fragment(tmp_path: Path) -> None:
    for relative in FILES:
        destination = tmp_path / relative
        destination.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(ROOT / relative, destination)


def _run(tmp_path: Path, *args: str) -> subprocess.CompletedProcess:
    env = os.environ.copy()
    env["PYTHONIOENCODING"] = "utf-8"
    return subprocess.run(
        [sys.executable, str(tmp_path / "scripts" / "bump_version.py"), *args],
        cwd=tmp_path,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        env=env,
    )


def test_version_script_updates_all_project_declarations(tmp_path):
    _copy_fragment(tmp_path)
    assert _run(tmp_path, "--check").returncode == 0
    before_lock = json.loads((tmp_path / "frontend" / "package-lock.json").read_text(encoding="utf-8"))

    assert _run(tmp_path, "--set", "0.3.0").returncode == 0
    assert _run(tmp_path, "--check", "--expect", "v0.3.0").returncode == 0

    pyproject = (tmp_path / "pyproject.toml").read_text(encoding="utf-8")
    assert re.search(r'(?m)^version\s*=\s*"0\.3\.0"$', pyproject)
    init = (tmp_path / "src" / "yao_api_plus" / "__init__.py").read_text(encoding="utf-8")
    assert '__version__ = "0.3.0"' in init
    package = json.loads((tmp_path / "frontend" / "package.json").read_text(encoding="utf-8"))
    lock = json.loads((tmp_path / "frontend" / "package-lock.json").read_text(encoding="utf-8"))
    assert package["version"] == "0.3.0"
    assert lock["version"] == "0.3.0"
    assert lock["packages"][""]["version"] == "0.3.0"
    assert lock["packages"]["node_modules/vue"]["version"] == before_lock["packages"]["node_modules/vue"]["version"]
    uv_lock = (tmp_path / "uv.lock").read_text(encoding="utf-8")
    assert re.search(r'\[\[package\]\]\nname = "yao-api-plus"\nversion = "0\.3\.0"', uv_lock)


def test_version_script_rejects_invalid_target_without_changing_files(tmp_path):
    _copy_fragment(tmp_path)
    snapshots = {relative: (tmp_path / relative).read_bytes() for relative in FILES if relative != "scripts/bump_version.py"}

    result = _run(tmp_path, "--set", "0.3")
    assert result.returncode != 0
    for relative, content in snapshots.items():
        assert (tmp_path / relative).read_bytes() == content, relative


def test_version_script_check_detects_top_level_lock_mismatch(tmp_path):
    _copy_fragment(tmp_path)
    lock_path = tmp_path / "frontend" / "package-lock.json"
    lock = json.loads(lock_path.read_text(encoding="utf-8"))
    lock["version"] = "9.9.9"
    lock_path.write_text(json.dumps(lock, indent=2) + "\n", encoding="utf-8")

    result = _run(tmp_path, "--check")

    assert result.returncode != 0
    assert "package-lock.json 顶层版本" in result.stderr
    assert "9.9.9" in result.stderr


def test_version_script_does_not_manage_git(tmp_path):
    _copy_fragment(tmp_path)
    snapshots = {
        relative: (tmp_path / relative).read_bytes()
        for relative in FILES
        if relative != "scripts/bump_version.py"
    }

    for flag in ("--commit", "--tag"):
        result = _run(tmp_path, "patch", flag)
        assert result.returncode != 0
        assert "unrecognized arguments" in result.stderr

    for relative, content in snapshots.items():
        assert (tmp_path / relative).read_bytes() == content, relative
