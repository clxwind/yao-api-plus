"""本地发布预检：构建 wheel/sdist 并执行 twine check，不执行 PyPI 上传。

正式发布由 GitHub Actions 的 Release 工作流通过 Trusted Publishing（OIDC）完成，
需要维护者人工触发并确认；本脚本不再读取或使用 PyPI API Token。

用法：
    uv run python scripts/publish.py
    uv run python scripts/publish.py --rebuild-ui
    uv run python scripts/publish.py --dist .tmp-release

说明：
    - 构建前会校验所有项目版本声明一致；
    - --rebuild-ui 会重新执行前端构建并同步到包内；
    - 默认构建到独立的 dist-preflight/，不覆盖正式发行目录 dist/；
    - 脚本不会调用 twine upload，也不会查询或修改 PyPI 上的版本状态。
"""
from __future__ import annotations

import argparse
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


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


def main() -> int:
    ap = argparse.ArgumentParser(description="构建并校验 yao-api-plus 发行包（不上传 PyPI）")
    ap.add_argument("--rebuild-ui", action="store_true", help="构建前先重建并同步前端")
    ap.add_argument("--dist", default="dist-preflight", help="预检产物目录（相对仓库根；默认 dist-preflight）")
    args = ap.parse_args()

    _check_versions()
    if args.rebuild_ui:
        _rebuild_ui()

    dist = ROOT / args.dist
    if dist.exists():
        shutil.rmtree(dist)

    uv = shutil.which("uv")
    if uv:
        _run([uv, "build", "--out-dir", str(dist)])
    else:
        _run([sys.executable, "-m", "build", "--outdir", str(dist)])

    artifacts = (
        sorted(str(p) for p in dist.iterdir() if p.is_file() and p.name.endswith((".whl", ".tar.gz")))
        if dist.exists()
        else []
    )
    if not artifacts:
        sys.exit(f"[publish] 未在 {dist} 找到构建产物。")

    _run([sys.executable, "-m", "twine", "check", *artifacts])
    print("[publish] 本地发布预检完成，未上传 PyPI。")
    print("[publish] 正式发布请在 GitHub Actions 中人工触发 Release 工作流（Trusted Publishing / OIDC）。")
    return 0


if __name__ == "__main__":
    sys.exit(main())
