# YaoDoc — Interactive API documentation and debugging for Python

**English** | [简体中文](https://github.com/clxwind/yaodoc/blob/main/README.zh-CN.md)

[![CI](https://github.com/clxwind/yaodoc/actions/workflows/ci.yml/badge.svg)](https://github.com/clxwind/yaodoc/actions/workflows/ci.yml)
[![PyPI version](https://img.shields.io/pypi/v/yaodoc.svg)](https://pypi.org/project/yaodoc/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://github.com/clxwind/yaodoc/blob/main/LICENSE)

YaoDoc is a self-hosted OpenAPI documentation and API debugging tool for Python, for FastAPI, Flask, and Django. It brings the convenient, batteries-included experience of Knife4j to a custom Vue 3 + Element Plus interface: read your API reference, inspect nested Schemas, debug real requests, explore large responses in a lossless JSON viewer, and export documentation. The UI, themes, and language resources are bundled and work offline. YaoDoc is not an official Knife4j project and is not affiliated with its maintainers.

## Product preview

![YaoDoc English API reference showing nested schemas, constraints, and object arrays](https://raw.githubusercontent.com/clxwind/yaodoc/main/docs/images/overview-en.png)

*English API documentation in the default theme: nested request models, discriminated unions, array constraints, field descriptions, and request examples.*

## What you can do

- **Read OpenAPI 3.0 and 3.1 clearly.** Explore recursive DTOs, nested objects and arrays, `$ref`, `allOf` / `oneOf` / `anyOf` / `discriminator`, enums, constraints, and generated examples. Add your own Markdown guides and organize endpoints with groups, ordering, search, and tabs.
- **Debug APIs in place.** Send real requests or switch an endpoint to a mock response. Use Path, Query, and Header parameters, JSON or text bodies, multipart file uploads, global Headers and Query parameters, and OpenAPI `servers` or a manual Base URL. Each endpoint tab keeps its own request, response, and viewing state.
- **Inspect JSON without losing precision.** The Pretty tree offers syntax highlighting, expand/collapse, Pretty/Raw switching, and full-response copy. Big integers, duplicate keys, original number spellings, and string escapes stay intact. The displayed text is the browser-decoded response, not raw network bytes.
- **Work with large responses.** Row-count and preview-character budgets drive dynamic pagination, with navigation at the top and bottom of each page. Oversized fields have a segmented field viewer; large Raw text has a plain-text segmented reader; a back-to-top button keeps long pages manageable. Conservative parse and render limits are built in.
- **Edit and losslessly format JSON request bodies.** Raw + JSON mode offers syntax highlighting, line numbers, auto-indent, bracket matching, folding, undo/redo, and syntax diagnostics, with the raw text as the sole request source (line endings are normalized to LF by the editor model). A collapsible Schema reference shows the declared request body's nested fields, types, required/nullable state, defaults, enums, constraints, and combinators. Formatting changes whitespace and indentation only — not numbers, strings, duplicate keys, or member order — and has its own undo step.
- **Use it in your language.** The interface and Element Plus texts are available in English and Simplified Chinese, with Default Blue, Green, Rose, and Dark themes. The frontend, language resources, and themes are bundled for offline use. Business OpenAPI content is not translated.
- **Export and manage docs.** Export Markdown, HTML, or Word, or print to PDF; add custom Markdown docs; aggregate multiple OpenAPI services; protect the docs with HTTP Basic authentication; and mount the UI at a valid custom path. See the guide for security boundaries and limitations.

## Install

Requirements: Python 3.9+; FastAPI is installed as a dependency. Flask, Django, and Word export are optional extras.

### From PyPI

```bash
pip install yaodoc
pip install "yaodoc[flask,django,docx]"   # optional framework adapters and Word export
```

```bash
uv add yaodoc
uv add "yaodoc[flask,django,docx]"
```

Available extras: `yaodoc[flask]`, `yaodoc[django]`, `yaodoc[docx]`, and `yaodoc[all]`.

### From GitHub source

```bash
git clone https://github.com/clxwind/yaodoc.git
cd yaodoc
pip install .
```

```bash
uv add "yaodoc @ git+https://github.com/clxwind/yaodoc.git"
```

A wheel ships the frontend as `yaodoc/ui/dist` inside `site-packages`; in a source checkout the built assets live at `src/yaodoc/ui/dist`. Runtime users do not need Node.js or the frontend source. See the [development guide](https://github.com/clxwind/yaodoc/blob/main/docs/development.md) for custom frontend builds and packaging.

## Quick start with FastAPI

```python
from fastapi import FastAPI
from yaodoc import YaoDoc

app = FastAPI(title="Order Service")


@app.get("/hello")
def hello():
    return {"message": "hello"}


YaoDoc(app)
```

Save this as `main.py`, then run:

```bash
uvicorn main:app --reload

# Or, with uv in the project:
uv run uvicorn main:app --reload
```

Open `http://localhost:8000/yaodoc/` to browse `/hello` and send a request from the built-in debugger. The default mount path is `/yaodoc`; pass `mount_path="/api-reference"` (or another valid path) to change it.

`YaoDoc` accepts FastAPI and its subclasses. For Flask and Django, use the adapters below; passing a plain Starlette or other ASGI app to `YaoDoc` raises a clear error before routes are registered.

## JSON request editor, Script, and dark theme

![YaoDoc English debugger showing the JSON request-body editor beside the request body Schema reference panel](https://raw.githubusercontent.com/clxwind/yaodoc/main/docs/images/debug-en.png)

*Writing a JSON request body: syntax highlighting, line numbers, folding, and undo/redo in the editor, with the endpoint's declared field types, constraints, and enums in the collapsible Schema reference beside it.*

![YaoDoc English dark theme showing the Script tab with generated cURL code](https://raw.githubusercontent.com/clxwind/yaodoc/main/docs/images/dark-en.png)

*Dark theme with Script code generation: switch between cURL, Python, and JavaScript examples for an endpoint.*

## Integrations at a glance

### Flask

The Flask adapter displays an existing OpenAPI spec; it does not generate one from Flask routes. Load your exported OpenAPI JSON document, or set `openapi_url` to a reachable OpenAPI JSON URL:

```python
import json
from pathlib import Path

from flask import Flask
from yaodoc import YaoFlask

app = Flask(__name__)
spec = json.loads(Path(__file__).with_name("openapi.json").read_text(encoding="utf-8"))

YaoFlask(app, spec=spec)
```

Add `auth_username` and `doc_password` together to enable document login. The bundled frontend is used unless `frontend_dist` is supplied.

### Django

`YaoDjango` also accepts your own `spec` or `openapi_url`. Load the exported OpenAPI JSON document and include its URL patterns in your project:

```python
import json
from pathlib import Path

from django.urls import include, path
from yaodoc import YaoDjango

spec = json.loads(Path(__file__).with_name("openapi.json").read_text(encoding="utf-8"))
yao = YaoDjango(spec=spec)
urlpatterns = [path("", include(yao.urlpatterns))]
```

### Command line

For a plain FastAPI app that does not call `YaoDoc` itself:

```bash
yaodoc myapp:app --port 8000
yaodoc myapp:app --mount-path /api-reference --doc-username admin --doc-password secret
```

The CLI supports FastAPI applications only. Do not apply it to an app that already initializes `YaoDoc`. Run `yaodoc --help` for all options.

## Try the demos

The demo applications live in this source repository and are not included in the PyPI package. Clone the repository and run these commands from its root:

- **English — Store Management API:** `uv run uvicorn example.showcase:app --host 127.0.0.1 --port 8000`. Open `http://127.0.0.1:8000/yaodoc/` to explore Users, Products, Orders, Files, and System endpoints with in-memory data and no login. Restarting resets the data.
- **中文 — 企业管理系统 API：** `uv run python run_example.py`, then open `http://127.0.0.1:8000/yaodoc/`. The local demo account is `admin / yao123`; it is for local evaluation only.
- **Multi-service aggregation with Compose:** `docker compose up --build`, then open `http://localhost:8000/yaodoc/`. The second service is reachable only on the Compose network.

## Documentation

- **Full user guide:** [English](https://github.com/clxwind/yaodoc/blob/main/docs/guide.md) · [简体中文](https://github.com/clxwind/yaodoc/blob/main/docs/guide.zh-CN.md) — configuration parameters, CLI options, paths, authentication, internationalization, debugging, CSP, Base URL rules, aggregation, deployment, security, migrations, and known limitations.
- **Development and packaging:** [development.md](https://github.com/clxwind/yaodoc/blob/main/docs/development.md) — local development, tests, builds, CI, versioning, release checks, and repository layout.
- **Technical notes:** [Schema feature matrix](https://github.com/clxwind/yaodoc/blob/main/docs/schema-feature-matrix.md) · [JSON response viewer](https://github.com/clxwind/yaodoc/blob/main/docs/json-response-viewer.md) · [Internationalization design](https://github.com/clxwind/yaodoc/blob/main/docs/i18n-design.md) · [Mount path research](https://github.com/clxwind/yaodoc/blob/main/docs/mount-path-research.md) · [Changelog](https://github.com/clxwind/yaodoc/blob/main/CHANGELOG.md)

## Project origin, contributing, and license

YaoDoc is the successor name of yao-api-plus and continues from the original yao-api 0.1.2 (MIT, Copyright (c) 2026 yao-api authors). The original copyright and MIT license remain in place; historical contributions belong to their original authors. YaoDoc enhancements are maintained by [@clxwind](https://github.com/clxwind) and contributors.

Issues and pull requests are welcome on [GitHub](https://github.com/clxwind/yaodoc/issues). Before contributing, read [AGENTS.md](https://github.com/clxwind/yaodoc/blob/main/AGENTS.md) and run the relevant checks described in the development guide.

YaoDoc is released under the [MIT License](https://github.com/clxwind/yaodoc/blob/main/LICENSE). Third-party notices are in [THIRD_PARTY_LICENSES.md](https://github.com/clxwind/yaodoc/blob/main/THIRD_PARTY_LICENSES.md).
