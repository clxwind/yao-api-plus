# YaoDoc development guide

This guide covers the development environment, local demos, frontend/backend workflow, tests, builds, CI, versioning, release checks, and repository layout. For product usage and configuration, see the [English user guide](guide.md) / [简体中文使用指南](guide.zh-CN.md). For the product overview, see [README.md](../README.md).

## Source checkout vs installed package

- In this repository, the built frontend lives at `src/yaodoc/ui/dist`; `frontend/` contains its source and tests.
- A wheel installs the built UI inside the Python package as `yaodoc/ui/dist` under the environment's `site-packages`. At runtime the installed package serves those assets; the repository `src/...` path is not used from an installed wheel.
- `uv run python scripts/sync_ui_dist.py` copies `frontend/dist` into `src/yaodoc/ui/dist` for packaging. Normal users installing from PyPI or a wheel do not need Node.js or the frontend source.
- `docs/` (including `docs/images/`) is source-repository documentation and showcase material. README image URLs point to the public repository; screenshots are not included in the wheel or sdist. See `MANIFEST.in` and `pyproject.toml` for packaging patterns.

## Development and testing

For project contributors. Python development uses [uv](https://docs.astral.sh/uv/) (default Python 3.12 via `.python-version`, dependencies locked in `uv.lock`, runtime support remains Python >= 3.9); the frontend uses `npm`.

### Set up the environment

```bash
uv sync

# Add dependencies when needed:
# uv add <pkg>                # runtime dependency
# uv add --group dev <pkg>    # development dependency
```

### Run local demos and develop the frontend

The demo applications and `run_example.py` live in this source repository, not in the PyPI package. Run the Python commands below from the repository root.

```powershell
# Windows PowerShell: run the CLI demo with the bundled frontend
uv run yaodoc example.cli_demo:app --port 8000

# Run the fully configured demo application (bundled frontend; no frontend/dist build needed)
uv run python run_example.py

# Standalone frontend development (uses public/*.json mocks by default)
Set-Location frontend
npm ci
npm run dev

# Frontend against the local backend (http://localhost:8000)
$env:VITE_USE_BACKEND = "true"
npm run dev
```

```bash
# Linux / macOS
uv run yaodoc example.cli_demo:app --port 8000
uv run python run_example.py

cd frontend && npm ci && npm run dev
VITE_USE_BACKEND=true npm run dev
```

Standalone frontend development serves `http://localhost:5173/yaodoc/`.

### Linting and tests

```bash
# Python static checks across the repository
uv run ruff check .

# Python unit, adapter, and smoke tests
uv run pytest
uv run python tests/smoke.py

# Frontend type checks and unit tests
cd frontend && npm ci
npm run typecheck
npm test
cd ..

# Verify uv.lock matches pyproject.toml
uv lock --check
```

### Build and packaging

```bash
# After frontend source changes, build and sync the bundled frontend
cd frontend && npm ci && npm run build:docs
cd ..
uv run python scripts/sync_ui_dist.py

# Build the wheel and sdist and validate metadata
uv build
uv run twine check dist/*.whl dist/*.tar.gz

# Local release preflight: writes only under dist-preflight/, never overwrites dist/ or uploads to PyPI
uv run python scripts/publish.py
```

- **CI**: `.github/workflows/ci.yml` uses `uv` (locked dependencies + `uv lock --check`): repository-wide `ruff` → frontend `typecheck` + `npm test` → `pytest` and smoke tests across Python 3.9–3.13 → production frontend build (without development mocks) + `sync_ui_dist.py` integrity checks + `uv build` + `twine check`.
- **Versioning**: `scripts/bump_version.py` synchronizes five files and six version fields: `pyproject.toml`, `src/yaodoc/__init__.py`, `frontend/package.json`, top-level and `packages[""].version` in `frontend/package-lock.json`, and the project version in `uv.lock`. Run `uv run python scripts/bump_version.py --check` to validate; the script updates, previews, and checks versions only and never commits or creates tags.
- **Local release preflight**: `scripts/publish.py` always writes to `dist-preflight/` at the repository root and accepts no custom output directory. It removes only known old distribution files and uv's `.gitignore` inside that directory, rejects symlinks and Windows junctions, and requires exactly one wheel and one sdist.
- **Publishing**: `.github/workflows/release.yml` is triggered only manually via `workflow_dispatch`, requires an existing `vX.Y.Z` tag and explicit confirmation, and validates tag format, existence, and that the checked-out commit matches before installing dependencies. It then verifies source and final wheel / sdist metadata versions. `confirm_publish` defaults to `false`, so the workflow only builds, validates, and uploads an artifact without running the Publish Job. Only the Publish Job has a `release` environment and `id-token: write` OIDC permission. Configure a Trusted Publisher before an actual release; ordinary pushes or tag creation do not publish automatically.

## Repository layout

```text
yaodoc/
├── AGENTS.md                # Collaboration conventions: documentation roles, changelog rules, common conventions
├── README.md / README.zh-CN.md  # Concise product home and quick start (English / Simplified Chinese)
├── CHANGELOG.md             # Additions, improvements, and fixes by release
├── src/yaodoc/              # Python package: auth / spec / config / aggregate / security / core / adapters / ui/dist
├── frontend/                # Custom frontend source (Vue 3 + TypeScript + Element Plus + CodeMirror 6), vitest tests, OpenAPI fixtures
├── example/                 # Demo apps: enterprise-management groups + schema_tests feature groups; English showcase
├── tests/                   # pytest unit / adapter / smoke tests
├── scripts/                 # Version bump / bundled UI sync / local release preflight
├── docs/                    # User guides, development guide, technical notes; docs/images/ is showcase material
├── .github/workflows/       # CI (ruff + frontend checks + multi-version pytest + build) and manual release workflow
├── LICENSE / THIRD_PARTY_LICENSES.md  # Project and third-party license notices
└── Dockerfile / docker-compose.yml
```

`docs/guide.md` and `docs/guide.zh-CN.md` hold the full bilingual usage and configuration guide; `docs/development.md` holds this development workflow; technical notes such as `schema-feature-matrix.md`, `json-response-viewer.md`, `i18n-design.md`, and `mount-path-research.md` keep their dedicated roles. `docs/images/` contains the product screenshots referenced by the READMEs. They are repository showcase assets only: they are not included in the runtime wheel or in the sdist. See [AGENTS.md](https://github.com/clxwind/yaodoc/blob/main/AGENTS.md) for documentation roles and changelog conventions. Keep the English and Chinese READMEs in sync, and keep the user guides in sync.

## Documentation maintenance

- Keep the product-facing [README.md](../README.md) and [README.zh-CN.md](../README.zh-CN.md) concise and synchronized; each shows only its own language's three screenshots.
- Full usage and configuration details belong in the synchronized [guide.md](guide.md) and [guide.zh-CN.md](guide.zh-CN.md).
- Development, test, build, CI, and release workflow details belong in this guide. Design notes, feature matrices, and measured viewer behavior stay in their dedicated documents under `docs/`.
- Update [CHANGELOG.md](../CHANGELOG.md) for user-visible changes. Collaboration rules and documentation roles are in [AGENTS.md](../AGENTS.md).
