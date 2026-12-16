"""发布预检与前端产物同步脚本的安全回归测试。

所有目录操作都在 pytest 的独立临时目录内完成，不接触真实仓库的
dist-preflight/ 或正式 dist/。
"""

from __future__ import annotations

import importlib.util
import os
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent


def _load_publish_module():
    spec = importlib.util.spec_from_file_location("yao_publish_script", ROOT / "scripts" / "publish.py")
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _load_sync_module():
    spec = importlib.util.spec_from_file_location(
        "yao_sync_ui_dist_script", ROOT / "scripts" / "sync_ui_dist.py"
    )
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.fixture
def publish():
    return _load_publish_module()


@pytest.fixture
def sync_ui_dist():
    return _load_sync_module()


def _prepare_sync_tree(tmp_path: Path, index_html: str) -> tuple[Path, Path]:
    src = tmp_path / "frontend-dist"
    dst = tmp_path / "ui-dist"
    (src / "assets").mkdir(parents=True)
    (src / "index.html").write_text(index_html, encoding="utf-8")
    (src / "assets" / "app.js").write_text("console.log('ok')\n", encoding="utf-8")
    return src, dst


def _create_directory_link(link: Path, target: Path) -> str:
    try:
        link.symlink_to(target, target_is_directory=True)
        return "symlink"
    except OSError:
        if os.name != "nt":
            pytest.skip("目录符号链接创建受当前环境限制")
        completed = subprocess.run(
            ["cmd", "/c", "mklink", "/J", str(link), str(target)],
            capture_output=True,
            text=True,
            check=False,
        )
        if completed.returncode != 0:
            pytest.skip("无法创建 Windows junction")
        return "junction"


def test_preflight_path_is_fixed_and_dist_option_is_removed(publish, tmp_path):
    parser = publish.build_parser()
    args = parser.parse_args([])
    assert args.rebuild_ui is False
    assert not hasattr(args, "dist")
    with pytest.raises(SystemExit):
        parser.parse_args(["--dist", "somewhere-else"])
    assert publish.output_directory(tmp_path) == tmp_path.resolve() / "dist-preflight"


def test_prepare_cleans_only_known_preflight_files(publish, tmp_path):
    root = tmp_path / "repo"
    output = root / "dist-preflight"
    formal = root / "dist"
    output.mkdir(parents=True)
    formal.mkdir()
    (output / "old.whl").write_text("old wheel", encoding="utf-8")
    (output / "old.tar.gz").write_text("old sdist", encoding="utf-8")
    (output / ".gitignore").write_text("*\n", encoding="utf-8")
    (formal / "formal.whl").write_text("must survive", encoding="utf-8")

    result = publish.prepare_output_directory(root)

    assert result == root.resolve() / "dist-preflight"
    assert list(output.iterdir()) == []
    assert (formal / "formal.whl").read_text(encoding="utf-8") == "must survive"


def test_prepare_rejects_unknown_entry_without_partial_deletion(publish, tmp_path):
    root = tmp_path / "repo"
    output = root / "dist-preflight"
    output.mkdir(parents=True)
    (output / "old.whl").write_text("old wheel", encoding="utf-8")
    (output / "keep.txt").write_text("keep", encoding="utf-8")

    with pytest.raises(publish.PublishError, match="无法安全清理"):
        publish.prepare_output_directory(root)

    assert (output / "old.whl").exists()
    assert (output / "keep.txt").read_text(encoding="utf-8") == "keep"


def test_prepare_rejects_file_at_preflight_path(publish, tmp_path):
    root = tmp_path / "repo"
    root.mkdir()
    target = root / "dist-preflight"
    target.write_text("not a directory", encoding="utf-8")

    with pytest.raises(publish.PublishError, match="不是真实目录"):
        publish.prepare_output_directory(root)
    assert target.read_text(encoding="utf-8") == "not a directory"


def test_prepare_rejects_linked_preflight_directory(publish, tmp_path):
    root = tmp_path / "repo"
    outside = tmp_path / "outside"
    root.mkdir()
    outside.mkdir()
    sentinel = outside / "sentinel.txt"
    sentinel.write_text("must survive", encoding="utf-8")
    link = root / "dist-preflight"
    _create_directory_link(link, outside)

    with pytest.raises(publish.PublishError, match="符号链接|目录重定向"):
        publish.prepare_output_directory(root)

    assert sentinel.read_text(encoding="utf-8") == "must survive"
    assert link.lstat() is not None


def test_prepare_rejects_link_inside_preflight_directory(publish, tmp_path):
    root = tmp_path / "repo"
    output = root / "dist-preflight"
    outside = tmp_path / "outside"
    root.mkdir()
    output.mkdir()
    outside.mkdir()
    sentinel = outside / "sentinel.txt"
    sentinel.write_text("must survive", encoding="utf-8")
    _create_directory_link(output / "redirected", outside)

    with pytest.raises(publish.PublishError, match="拒绝处理"):
        publish.prepare_output_directory(root)

    assert sentinel.read_text(encoding="utf-8") == "must survive"


@pytest.mark.skipif(os.name != "nt", reason="Windows junction test")
def test_prepare_rejects_windows_junction(publish, tmp_path):
    root = tmp_path / "repo"
    outside = tmp_path / "outside"
    root.mkdir()
    outside.mkdir()
    sentinel = outside / "sentinel.txt"
    sentinel.write_text("must survive", encoding="utf-8")
    link = root / "dist-preflight"
    completed = subprocess.run(
        ["cmd", "/c", "mklink", "/J", str(link), str(outside)],
        capture_output=True,
        text=True,
        check=False,
    )
    if completed.returncode != 0:
        pytest.skip("无法创建 Windows junction")

    with pytest.raises(publish.PublishError, match="符号链接|目录重定向"):
        publish.prepare_output_directory(root)

    assert sentinel.read_text(encoding="utf-8") == "must survive"


def test_release_artifacts_requires_exactly_one_wheel_and_sdist(publish, tmp_path):
    output = tmp_path / "dist-preflight"
    output.mkdir()
    (output / "pkg-1.0.0-py3-none-any.whl").write_text("wheel", encoding="utf-8")
    (output / "pkg-1.0.0.tar.gz").write_text("sdist", encoding="utf-8")
    (output / ".gitignore").write_text("*\n", encoding="utf-8")

    assert [path.name for path in publish.release_artifacts(output)] == [
        "pkg-1.0.0-py3-none-any.whl",
        "pkg-1.0.0.tar.gz",
    ]

    (output / "second.whl").write_text("second wheel", encoding="utf-8")
    with pytest.raises(publish.PublishError, match="恰好包含一个 wheel 和一个 sdist"):
        publish.release_artifacts(output)

    (output / "second.whl").unlink()
    (output / "notes.txt").write_text("unknown", encoding="utf-8")
    with pytest.raises(publish.PublishError, match="无法安全清理"):
        publish.release_artifacts(output)


@pytest.mark.parametrize(
    "asset_path",
    [
        "/yaodoc/assets/app.js",
        "/docs/yaodoc/assets/app.js",
        "/yao-api/assets/app.js",
        "/docs/yao-api/assets/app.js",
        "/yao-api-plus/assets/app.js",
        "/docs/yao-api-plus/assets/app.js",
    ],
)
def test_sync_ui_dist_rejects_brand_absolute_asset_paths(
    sync_ui_dist, monkeypatch, capsys, tmp_path, asset_path
):
    index = f'<script type="module" src="{asset_path}"></script>'
    src, dst = _prepare_sync_tree(tmp_path, index)
    monkeypatch.setattr(sync_ui_dist, "SRC", src)
    monkeypatch.setattr(sync_ui_dist, "DST", dst)

    assert sync_ui_dist.main() == 1
    out = capsys.readouterr().out
    assert "品牌绝对路径资源引用" in out
    assert asset_path in out
    assert "历史构建产物" in out
    assert not dst.exists()


def test_sync_ui_dist_rejects_other_absolute_asset_paths(
    sync_ui_dist, monkeypatch, capsys, tmp_path
):
    index = '<script type="module" src="/static/assets/app.js"></script>'
    src, dst = _prepare_sync_tree(tmp_path, index)
    monkeypatch.setattr(sync_ui_dist, "SRC", src)
    monkeypatch.setattr(sync_ui_dist, "DST", dst)

    assert sync_ui_dist.main() == 1
    out = capsys.readouterr().out
    assert "含绝对路径资源引用" in out
    assert "/static/assets/app.js" in out
    assert not dst.exists()


def test_sync_ui_dist_skips_current_and_legacy_mock_directories(
    sync_ui_dist, monkeypatch, capsys, tmp_path
):
    index = '<script type="module" src="./assets/app.js"></script>'
    src, dst = _prepare_sync_tree(tmp_path, index)
    for name in ("yaodoc", "yao-api"):
        mock = src / name
        mock.mkdir()
        (mock / "auth.json").write_text('{"required": false}', encoding="utf-8")
    monkeypatch.setattr(sync_ui_dist, "SRC", src)
    monkeypatch.setattr(sync_ui_dist, "DST", dst)

    assert sync_ui_dist.main() == 0
    out = capsys.readouterr().out
    assert "yaodoc/" in out and "yao-api/" in out
    assert "将在复制时跳过" in out
    assert "publicDir 应为 false" in out
    assert (dst / "index.html").is_file()
    assert (dst / "assets" / "app.js").is_file()
    assert not (dst / "yaodoc").exists()
    assert not (dst / "yao-api").exists()
    assert not list(dst.rglob("auth.json"))
