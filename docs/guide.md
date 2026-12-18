# YaoDoc user guide

**English** | [简体中文](guide.zh-CN.md)

This is the complete usage and configuration guide for YaoDoc. For the product overview, screenshots, installation commands, and minimal quick start, see the [English README](../README.md). For development, testing, and release maintenance, see the [development guide](development.md).

## Contents

- [Installation](#installation)
- [Quick start (FastAPI)](#quick-start-fastapi)
- [Usage guide](#usage-guide)
- [Deployment](#deployment)
- [Security](#security)
- [Known limitations](#known-limitations)
- [Related technical documents](#related-technical-documents)

## Installation

### Install from PyPI

Install the `yaodoc` package and any optional extras you need. Package installs include the bundled frontend.

```bash
pip install yaodoc

# Add extras for the Flask / Django adapters or Word export:
pip install "yaodoc[flask,django,docx]"
```

With uv, add it as a project dependency:

```bash
uv add yaodoc
uv add "yaodoc[flask,django,docx]"
```

Optional extras: `yaodoc[flask]`, `yaodoc[django]`, `yaodoc[docx]`, and `yaodoc[all]`.

### Install from GitHub source

Install from a source checkout or directly from Git:

```bash
git clone https://github.com/clxwind/yaodoc.git
cd yaodoc
pip install .

# Add extras for the Flask / Django adapters or Word export:
pip install ".[flask,django,docx]"
```

Add it directly from Git with uv:

```bash
uv add "yaodoc @ git+https://github.com/clxwind/yaodoc.git"
```

Or install the `main` branch directly with pip:

```bash
pip install "git+https://github.com/clxwind/yaodoc.git"
```

After installation, Node.js, the frontend source, and the original repository are not required. Verify the import:

```bash
python -c "import yaodoc; print(yaodoc.__version__)"
```

In a source checkout, the built frontend lives at `src/yaodoc/ui/dist`. The wheel installs those assets inside the Python package as `yaodoc/ui/dist` under the environment's `site-packages`; that installed package path, not the repository path, is what serves the UI at runtime. Normal usage and the bundled demos do not require building `frontend/dist`. Only a custom frontend requires building and passing `frontend_dist`.

## Quick start (FastAPI)

```python
from fastapi import FastAPI
from yaodoc import YaoDoc

app = FastAPI(title="Order Service")


@app.get("/hello")
def hello():
    return {"message": "hello"}


YaoDoc(app)
```

Save this as `main.py` and start the app:

```bash
uvicorn main:app --reload

# Or, with uv in the project:
uv run uvicorn main:app --reload
```

Open `http://localhost:8000/yaodoc/`. You will see `/hello` in the interface and can send a request directly from the debugger. The default mount path can be omitted or customized with `mount_path`.

`YaoDoc` accepts FastAPI and its subclasses only; passing a plain Starlette or other ASGI application raises a clear error during initialization without registering routes or modifying the host app. Use `YaoFlask` / `YaoDjango` for Flask and Django.

For titles, groups, authentication, and aggregation, see [Common FastAPI configuration](#common-fastapi-configuration); for password rules, see [Authentication](#authentication).

## Usage guide

### Common FastAPI configuration

```python
from fastapi import FastAPI
from yaodoc import YaoDoc

app = FastAPI(title="Order Service")

YaoDoc(
    app,
    mount_path="/yaodoc",   # optional; may be changed to /api-reference or another path
    title="Order Service API",
    description="Documentation for orders, payments, and users",
    version="1.0.0",
    group_order=["Orders", "Payments", "Users"],
    doc_username="admin",              # optional: set together with doc_password to enable login
    doc_password="yao123",             # optional: set together with doc_username to enable login
    aggregation=[{"name": "User Service", "url": "http://user-svc/openapi.json"}],
)
```

- `title`, `description`, and `version` fall back to the FastAPI application when omitted.
- `group_order` affects display order only and does not modify API groups.
- When authentication is enabled, the page shows a login screen first and loads protected data only after valid credentials; setting only one of the username or password raises an error.
- See the corresponding sections below or the class signature for `allowed_connect_origins`, `global_headers`, `custom_docs`, `frontend_dist`, and other parameters.

### Flask

The Flask adapter does not generate OpenAPI automatically from Flask routes. Load an existing OpenAPI document from an exported JSON file, or provide a reachable OpenAPI JSON URL with `openapi_url`:

```python
import json
from pathlib import Path

from flask import Flask
from yaodoc import YaoFlask

app = Flask(__name__)
spec = json.loads(Path(__file__).with_name("openapi.json").read_text(encoding="utf-8"))

YaoFlask(
    app,
    spec=spec,
    auth_username="admin",
    doc_password="yao123",
)
```

- `spec` is an OpenAPI dictionary; `openapi_url` is a full URL fetched by the adapter over HTTP.
- When neither is provided, documentation uses an empty `paths` object; a failed fetch also falls back to an empty spec.
- Without `frontend_dist`, the bundled SPA is used.

### Django

```python
# urls.py
import json
from pathlib import Path

from django.urls import include, path
from yaodoc import YaoDjango

spec = json.loads(Path(__file__).with_name("openapi.json").read_text(encoding="utf-8"))

yao = YaoDjango(
    spec=spec,
    auth_username="admin",
    doc_password="yao123",
)
urlpatterns = [
    path("", include(yao.urlpatterns)),
]
```

The Django adapter likewise does not generate OpenAPI automatically; pass `spec` or set `openapi_url`. The rules in `YaoDjango.urlpatterns` are ordered as: internal data endpoints (exact), redirect without a trailing slash, then page / static assets (prefix).

### Command line

The CLI is intended for FastAPI applications that have not initialized `YaoDoc` themselves:

```bash
# APP is 'module:attr'; only FastAPI and its subclasses are supported
yaodoc myapp:app --port 8000

# Enable document authentication, customize the mount path and group order
yaodoc myapp:app --mount-path /api-reference \
  --doc-username admin --doc-password secret \
  --group-order Orders,Payments,Users --title "My API"

# Use a custom frontend build
yaodoc myapp:app --dist ./frontend/dist

# Aggregate another service's OpenAPI document (repeatable; NAME=URL)
yaodoc myapp:app --aggregation "User Service=http://user-svc:8001/openapi.json"
```

| Option | Default | Description |
| --- | --- | --- |
| `app` / `--app` | required | FastAPI application import string (including subclasses), e.g. `yaodoc myapp:app` |
| `--host` | `0.0.0.0` | Listening address |
| `--port` | `8000` | Listening port |
| `--mount-path` | `/yaodoc` | Documentation mount path |
| `--openapi-url` | `/openapi.json` | The application's native OpenAPI URL |
| `--title` | app title | Documentation title |
| `--description` | app description | Documentation introduction |
| `--version` | app version | API version |
| `--doc-password` | disabled | Document login password; must be set together with `--doc-username` |
| `--doc-username` | disabled | Document login username; must be set together with `--doc-password` |
| `--group-order` | none | Comma-separated group order |
| `--aggregation` | none | Remote OpenAPI documents to aggregate; repeatable; format `NAME=URL` (a URL without a name is used as the name) |
| `--dist` | bundled `ui/dist` | Custom frontend build directory |
| `--allow-origin` | same origin | Target origins allowed for cross-origin debug requests; repeatable |

During development, run it with `uv run yaodoc myapp:app` or `uv run python -m yaodoc.cli myapp:app`; the `--app myapp:app` form is also accepted.

CLI `--reload` has been removed. For hot reload during development, initialize `YaoDoc` in your application and start that application with native `uvicorn --reload`. Running `uvicorn --reload` directly on a plain application that has not initialized `YaoDoc` will not automatically gain CLI-injected aggregation, authentication, or other options.

The CLI mounts documentation only for FastAPI applications; do not run it on an app that already initializes `YaoDoc` itself (such as `example.main:app`), or the documentation will be mounted twice.

### Demo applications and Compose

The demo applications are part of the source repository and are not included in the PyPI package. Run the commands below from the repository root after cloning it.

- **Standard demo**: `example.main:app` already initializes `YaoDoc` in full, with the demo account `admin / yao123`, group order, a global Header, and a custom "Changelog" document. Start it with `uvicorn example.main:app`, `run_example.py`, or the Docker default command; it does not aggregate other services by default. It uses the bundled frontend and does not require building `frontend/dist` first.
- **Compose aggregation demo**: `docker-compose.yml` starts `example.main:app` with native Uvicorn and enables aggregation through a demo-specific environment variable:

  ```bash
  YAODOC_EXAMPLE_AGGREGATION='[{"name":"User Service","url":"http://user-svc:8001/openapi.json"}]'
  ```

  The value is a JSON array with the same structure as `YaoDoc(aggregation=...)`. The aggregated `user-svc` is reachable only on the Compose network.
- **English showcase**: `example.showcase:app` is the "Store Management API" for the English README and for quick exploration: five groups (Users, Products, Orders, Files, System), 14 endpoints, in-memory data only, no login, and state resets on restart. Start it with `uv run uvicorn example.showcase:app --host 127.0.0.1 --port 8000` and open `http://127.0.0.1:8000/yaodoc/`.
- **CLI demo**: `example.cli_demo:app` is for the `yaodoc` CLI; it is a separate entry from `example.main:app`, and the two should not be mixed.

Both the standard demo and the Compose aggregation demo use the demo credentials `admin / yao123` for local use and acceptance only. **Never expose demo applications publicly without replacing the credentials or disabling their documentation.**

### Paths and access boundaries

`mount_path` is the reserved route namespace for the documentation tool. Default paths and access rules:

| Path | Content | Access with authentication enabled |
| --- | --- | --- |
| `{mount_path}/` | Documentation page; a path without a trailing slash redirects here | Public (the login page must load static assets first) |
| `{mount_path}/assets/*` | Bundled frontend JS / CSS / favicon | Public |
| `{mount_path}/auth.json` | Whether login is enabled and the auth type; contains no password | Public |
| `{mount_path}/openapi.json` | Aggregated OpenAPI document | Requires document credentials |
| `{mount_path}/config.json` | Page configuration, global parameters, and deployment prefix | Requires document credentials |

When authentication is disabled, those data endpoints are public as well. The document password protects only `openapi.json` / `config.json` under the mount path; the page and static assets remain public so the login flow can load. The host application's own `/docs`, `/redoc`, and `/openapi.json` are not protected by YaoDoc.

Other rules:

- Accessing the page without a trailing slash redirects with `307` in FastAPI, `308` in Flask, and `302` in Django. All use a relative `Location` and preserve the query string.
- `mount_path` may include or omit a trailing slash; `/`, absolute URLs, query strings or fragments, whitespace, `..`, and other ambiguous forms are rejected.
- OpenAPI normalization removes only the documentation tool's three internal data paths, not business endpoints by prefix; business endpoints under the mount path remain in the Schema.

**Route-conflict detection and matching differ by framework:**

| Framework | Detection at initialization | After initialization / matching behavior |
| --- | --- | --- |
| FastAPI | Detects existing routes equal to or under `mount_path`, and parent `Mount`s that would swallow `mount_path` | Business routes registered under `mount_path` after initialization are shadowed by the static `Mount`; their Schema remains and documentation generation logs a warning |
| Flask | Inspects existing URL rules; for converter rules, checks the literal prefix before the first converter to detect a rule that swallows the mount path | Rules registered later use Werkzeug specificity matching; more specific business rules remain reachable |
| Django | `YaoDjango` does not receive the host app and cannot inspect existing `urlpatterns` automatically | Matching follows the host `urlpatterns`; business routes under `mount_path` listed before `include(yao.urlpatterns)` can take precedence |

FastAPI single-segment dynamic routes (such as `/docs/{name}`) are not treated as parent containers; whether they match first depends on Starlette route registration order. Do not put business routes in the reserved `mount_path` namespace.

### Authentication

Document authentication uses HTTP Basic; username and password must be configured as a pair:

- FastAPI: `doc_username` + `doc_password`.
- Flask / Django: `auth_username` + `doc_password`.
- Authentication is enabled only when both values are set (non-empty); when both are unset (`None` or an empty string), access is public and there is no default username. Setting only one raises an error during initialization or CLI startup instead of silently disabling authentication.
- Non-empty strings are treated as valid configuration exactly as supplied and are not trimmed; whitespace-only strings are considered non-empty.
- The frontend receives only the `auth_enabled` boolean; plaintext passwords never appear in `config.json`. The backend uses constant-time comparisons.
- `openapi.json` and `config.json` return `Cache-Control: no-store`, so revoking authentication does not expose stale data from browser caches.
- After the threshold of failed attempts from one client IP is reached within a 60-second window (default 50), all requests from that IP return `429` regardless of credentials until records expire; expired records are cleaned automatically. Each instance counts independently in multi-instance deployments and needs shared storage to aggregate limits; disable with `auth_rate_limit=False`.
- Document login credentials are attached only to the current instance's `openapi.json` / `config.json` requests, never to business API debug requests or to other documentation instances.

### Interface language

The interface supports Simplified Chinese (`zh-CN`) and English (`en-US`); language resources are bundled with the frontend and work offline with no server configuration:

- Language selection: a manually saved preference wins; otherwise the first supported language in `navigator.languages` (falling back to `navigator.language`) is used. Chinese variants map to Simplified Chinese, English variants to English, and other languages to English.
- Switchers are in the top action area and at the top-right of the login page; the options always read "简体中文 / English". Switching is immediate, does not reload the page, and preserves open endpoint tabs, debug inputs, theme, and login state.
- A manual choice is stored in `localStorage` per documentation instance under `ui-locale`, like other interface preferences (such as theme) isolated per instance; automatic detection is not persisted.
- Endpoints without tags are placed in the tool-generated "(Ungrouped)" group; only this automatic group is translated. Group names explicitly declared by the business, even if literally "(Ungrouped)", remain unchanged and are not merged with the automatic group. `group_order` matches by name: when an explicitly declared group has the same name, the entry applies only to that business group.
- Only YaoDoc's own UI strings and built-in Element Plus strings are translated. Endpoint names, descriptions, group names, Schemas, and custom Markdown remain exactly as provided. The UI (login, layout, home, endpoint docs, Schema field trees, debugger, Script, and global parameters) and offline exports (Markdown / HTML / Word / PDF) follow the active language; an export uses the language at the moment it starts, and switching languages does not disturb already-open tabs, debug input, or responses.
- The top endpoint tab bar has complete tab / tablist / tabpanel associations and a roving tabindex: only the active tab is in the Tab sequence. Left / Right arrows move and automatically activate the adjacent tab (wrapping at the ends), Home / End jump to the first / last tab, Enter / Space activate the focused tab, and Delete closes the focused endpoint tab (Home is not closable). Close controls are standalone native buttons with localized names that identify the endpoint method / path. Closing the active or focused tab moves focus to the new active tab, and keyboard focus on a horizontally hidden tab scrolls it into view. The tab bar scrolls horizontally and converts a normal vertical wheel to horizontal scrolling while hovered.
- Long-term frontend internationalization conventions (stable business identifiers, structured messages, translation key parity, state preservation across language switches) are documented in [docs/i18n-design.md](https://github.com/clxwind/yaodoc/blob/main/docs/i18n-design.md).

### Global parameters and debugging

- Global Headers are inherited by endpoints that declare matching Headers, case-insensitively by name; a non-empty local value overrides the global value, while a blank local value inherits it.
- Global Query parameters are appended only when the endpoint has not declared that query parameter; declared endpoint Query parameters are never filled from global values. Query names are **case-sensitive**, including local overrides of global Query values.
- Debugging sends real requests by default; each endpoint can switch to a mock response. Non-JSON parameters default to blank, while JSON request bodies are prefilled from the generated example.
- Raw + JSON mode uses a built-in CodeMirror 6 JSON editor with syntax highlighting for keys, strings, numbers, booleans, null, and punctuation; line numbers; auto-indent; bracket matching; object and array folding; undo/redo; and inline syntax diagnostics. Syntax checking runs in the background in bounded time slices to the end of the document, independent of the viewport. Until the full parse completes it only shows a "Checking JSON syntax…" status, never treats temporary nodes at the incremental parse boundary as real errors, and never gives a premature valid conclusion. At most 100 diagnostics are returned per check; when more exist the UI explicitly says that many errors exist and only the first 100 are shown, while the document remains invalid. New input discards older check results, and closing a tab or unmounting the editor cancels pending checks. The editor's raw text remains the sole source for requests and is never rewritten through `JSON.parse` / `JSON.stringify`; big integers, duplicate keys, negative zero, exponents, and string escapes stay as typed. Line endings follow CodeMirror's document model and are normalized to LF (`\n`), so pasted CRLF / CR newlines are normalized; extreme text such as raw lone UTF-16 surrogates follows the Lezer JSON grammar and may differ from lenient string input. Invalid JSON only shows a syntax diagnostic: it is not auto-fixed and no new rule blocks sending. Common Ctrl+Z / Ctrl+Y work on Windows / Linux, and Ctrl+Shift+Z is supported for redo everywhere (macOS uses Cmd-based shortcuts).
- Request-body media types are recognized and selected by normalized essence (parameters removed, trimmed, lowercased) while the original declaration string and parameters are preserved. For raw JSON the priority is unparameterized canonical `application/json` → parameterized `application/json` → vendor / structured `+json`, with declaration order as the tie-breaker. The generated example, request-body Schema resolution, Schema panel, and automatic Content-Type share the same selected declaration and never fall back to XML, multipart, or text/plain. Only when no applicable JSON declaration exists does JSON mode stay usable with an editor and a no-Schema state; its automatic Content-Type then uses `application/json`. Manually edited request text is preserved when switching raw type or body mode. Automatic Content-Type continues to follow the existing protocol-header rule; other manual request-header settings retain their existing contract.
- The editor toolbar's Schema reference opens on demand for the request-body media type and Schema actually declared by the endpoint (never inferred from editor text). It reuses the Schema field tree to show field names, nested structure, descriptions, types, required/nullable state, defaults, enums, constraints, references, and combinators. It sits beside the editor on wide screens and stacks on narrow screens; the JSON editor can be invalid while the reference stays readable. If the current media type declares no Schema, the entry is disabled with an explanation. The panel is collapsed by default; request input, editor undo history, and panel state are kept independently per endpoint tab across tab, language, and theme switches. Closing a tab destroys its editor instance and listeners.
- The response body is represented by the complete text returned from the browser's `Response.text()`. Per the Fetch standard, `Response.text()` always decodes as UTF-8 rather than choosing an encoding from a declared `charset`; the viewer shows this decoded text, not raw network bytes, and the complete response is read into memory with no streaming read in this version. Pretty shows parseable JSON structurally, with syntax highlighting and expand / collapse (including expand all / collapse all). Raw shows the original text verbatim, with syntax highlighting where available for small text, but no structured expand / collapse. Both support full-text copy and show the estimated UTF-8 response size and actual Content-Type. Mock responses, real responses, and HTTP error responses all render normally; empty responses, valid `null`, invalid JSON, and plain text have explicit fallbacks. A mismatch between the declared Content-Type and the content is reported without blocking viewing.
- Large JSON trees use dynamic pagination with two budgets: logical rows and cumulative token-preview characters per page. A page ends before either primary budget would be exceeded and shows the current logical row range and total. The top pager keeps First / Previous / Next / Last and direct page-number jump; when multiple pages exist, a compact bottom pager shares the same state and offers Previous, current / total pages, and Next. Boundary rows report hidden rows above and below. The starting path uses compact developer-style notation such as `$[142].value` or `$[142]["user.name"]`; special keys use JSON-escaped bracket notation and path segments are length-limited. Paths are positional hints only and do not change duplicate-key identity. A user-initiated page change or jump scrolls the current `.doc-content` to the start of the response, while expand / collapse preserves the operated node position instead of forcing a scroll to the top. A page is a logical-row window, not a complete standalone JSON document. Each page gets a fresh preview budget, so long fields do not collapse into a run of empty previews; short fields render fully and oversized fields keep a non-empty bounded preview. Changing the page or expanding / collapsing only changes the rendered window; DOM rows and rendered text remain bounded, and every logical row — including the end of huge arrays / objects and nested child fields — is reachable. Responses within the budget render on a single page with no pager.
- Duplicate keys are rendered separately with low-noise markers. Big integers, exponents, `-0`, decimal spellings, and string escapes are preserved as written. A single field whose raw token exceeds 160 characters shows a bounded prefix with a "preview shown/count chars" badge and a length-protected title that never includes the full oversized value. Selecting a field offers full raw-token copy (including quotes and escapes) or full decoded-text copy. "View field" opens a bounded segmented viewer with the field path, key / value label, full lengths, a raw-token / decoded-text switch where a distinct decoded value exists (numbers and other scalars offer raw only), and First / Previous / Next / Last / segment-number navigation in chunks of at most 10,000 characters. Copy is never limited by preview or segmentation limits. Binary media types only warn that UTF-8 decoding may be unreadable; there is no file preview or download.
- Key and Value use separate flex items: ordinary JSON keys, quotes, and colons remain complete on one line and are not wrapped by long values. Values take the remaining width and wrap with continuation lines aligned to the value start. Extremely long keys use single-line ellipsis or the existing bounded preview and remain viewable / copyable. At very narrow widths keys may elide and the tree viewport may scroll horizontally, without page-level horizontal overflow.
- Resource limits are conservative: parse limits are 2 MiB of characters, 50,000 nodes, and 200 levels of nesting; exceeding any falls back to Raw with an explanation. At most 1,000 logical rows (including boundary rows) and 24,000 token-preview characters are rendered per tree page. Raw text over 100,000 characters switches to a plain-text segmented reader in 10,000-character chunks, with a complete top segment bar, a compact bottom Previous / current-total / Next bar when multiple segments exist, current character range, and full-length display; Raw text beyond the JSON parse limit is still readable this way, and a user-initiated segment change scrolls to the start of the response. The long-field dialog resets only its own text pane when changing segments or raw / decoded mode. Syntax highlighting is used for at most 100,000 characters and 8,000 tokens; beyond that, plain text is shown with a notice. Copy always returns the complete text. See [docs/json-response-viewer.md](https://github.com/clxwind/yaodoc/blob/main/docs/json-response-viewer.md) for thresholds and limits.
- **Format** in the JSON editor changes whitespace, indentation, and layout only: numeric and string tokens are not rewritten, duplicate keys are not merged, and member order is preserved. Its text change is an independent history step: when formatting immediately after a paste, the first Ctrl+Z undoes only Format and the second undoes the original paste; Redo restores them in order. Typing after Format does not merge into the Format history entry. On failure or resource-limit overflow, the original input is kept with a notice and the actual sending behavior is unchanged.
- Each endpoint tab is an independent `TryItOut` instance: response, Pretty / Raw preference, expanded / collapsed containers, page, and Raw segment position are kept per tab, survive language / theme changes, and survive Pretty / Raw switches. A new response resets expansion to the default two levels, returns to page one and the first Raw segment, closes and clears any long-field viewer and selection, while the user's explicit view-mode preference is retained for subsequent compatible responses. When the current response cannot use Pretty, it falls back to Raw automatically. Expand / collapse re-locates the page from the operated node's logical row index so it cannot remain on an out-of-range or empty page. Closing a tab destroys the instance and leaves no state behind.
- A general back-to-top button appears at the bottom-right of the main content area after the current `.doc-content` is scrolled down at least 400px and hides again at the top. It uses a simple circular up-arrow button with a light shadow, theme variables for all four themes, localized Tooltip and accessible name, native button semantics, and keyboard activation with Enter / Space; mouse hover and keyboard focus show the Tooltip. Clicking scrolls only the current `.doc-content` to the top, smoothly by default and instantly with `prefers-reduced-motion: reduce`, never calling `window.scrollTo`. Only the shared main content container is observed (not every hidden tab); the listener is unbound when the target changes or the component unmounts. Restoring scroll positions when switching endpoint tabs also refreshes the button state. The button and response page / segment navigation are independent: the former goes to the top of the current main content, the latter to the start of the response body.
- Sending the same endpoint again or closing its tab aborts unfinished requests; there is no separate request-cancel button.
- For `servers` / manual Base URL resolution, see [Base URL and Server Variables](#base-url-and-server-variables). Business credentials such as `Authorization` are entirely user-configured in global or endpoint parameters.

### Cross-origin debugging and CSP

The documentation page defaults to the CSP policy `connect-src 'self'`, so it can call only same-origin URLs by default. To call another origin, allow the exact target origin at initialization (the same parameter on FastAPI / Flask / Django; the CLI accepts repeatable `--allow-origin https://api.example.com`):

```python
YaoDoc(app, allowed_connect_origins=["https://api.example.com", "http://localhost:9000"])
```

- Only explicit `http(s)://host[:port]` origins are accepted; wildcards, paths, query strings, credentials in the URL, empty values, and other CSP syntax are rejected.
- Only `connect-src` is extended; `script-src` and other directives are not relaxed, and target-service CORS or browser mixed-content rules are not bypassed.
- Every cross-origin business request asks for confirmation before sending and shows the actual target URL. Query parameters, request bodies, and custom Headers may also contain sensitive data; canceling sends nothing.
- Multiple CSP response headers combine as an intersection. When adjusting policy in a reverse proxy, first hide the header emitted by the application, then add the complete policy. Prefer the application-level allowlist.
- Same-origin business requests include browser Cookies and accept `Set-Cookie`; cross-origin requests (including allowlisted origins) neither include browser Cookies nor persist `Set-Cookie`.
- Cookie parameters declared in OpenAPI are still shown in the documentation and in the debugger. Browsers do not let scripts set the `Cookie` request header through XHR / fetch, so the debugger's Cookie input is not sent in browsers and is clearly labeled; to test Cookie behavior, set a real cookie on the documentation site's domain or use an API debugging tool / backend proxy.
- The debugger uses `redirect: 'manual'`: as soon as the target responds with a redirect, the request is blocked with a message. No request body, query, custom Header, or credentials are forwarded to the next hop, and no automatic retry occurs. The documentation page's own trailing-slash redirect is unaffected.

### Base URL and Server Variables

Business request URLs in the debugger are independent of the documentation mount path. Resolution order:

1. A valid Base URL manually entered by the user (a full http(s) URL or a path starting with `/`; clearing it returns to automatic resolution; retained independently per endpoint).
2. The current Operation's `servers`.
3. The Path Item's `servers`.
4. The OpenAPI global `servers` (the first entry is chosen deterministically when several exist).
5. When no server is declared: the browser Origin plus the host application's deployment prefix (`root_path`).
6. Without a deployment prefix: the browser Origin.

For the business endpoint `/api/v1/users`:

| Scenario | Request target |
| --- | --- |
| Local `http://localhost:8000`, no declared servers | `http://localhost:8000/api/v1/users` |
| Deployment prefix `/backend`, no declared servers | `https://example.com/backend/api/v1/users` |
| Deployment prefix `/backend`, servers declares `/backend` | `https://example.com/backend/api/v1/users` (not duplicated) |
| servers declares `/v2` | `https://example.com/v2/api/v1/users` |
| servers declares `https://api.example.com/v3` | `https://api.example.com/v3/api/v1/users` |
| Manual Base URL `http://localhost:9000/custom` | `http://localhost:9000/custom/api/v1/users` |
| servers contains `{scheme}://{host}/v3`, with variable `default`s | Request after substituting each variable's `default` |

Details:

- A server URL may be absolute, root-relative starting with `/`, or a plain relative path. Relative URLs resolve against the source OpenAPI document (the host `openapi_url` for the primary document, the fetch URL for aggregated documents, using the final URL after redirects), not the documentation page URL.
- Every Server Variable must declare a `default`; a missing `default` makes that server declaration invalid. It does **not** fall back to the first enum value or to another server.
- Servers that already declare a deployment path do not get the deployment prefix prepended again. Appending the endpoint path preserves the path part of the server URL and avoids duplicate slashes.
- Non-http(s) URLs, embedded username / password, query strings, and fragments block sending with a clear message.
- In multi-service aggregation, a remote service's global `servers` are pushed down to its Path Items with a source marker (`x-yao-api-source`, redacted to remove credentials and queries). A remote document that declares no servers does not inherit the primary document's global servers; sending is blocked with a prompt to set a manual Base URL.
- When the same Path Item comes from multiple services, the later definition wins as a whole (Operations and source markers remain consistent); the first global server is used when several are declared.

### Compatibility and migration

YaoDoc is the successor name of yao-api-plus and continues from the original yao-api. Before upgrading, uninstall the old package name and install the new one. Distribution records for the old name yao-api-plus 0.3.0 and the original yao-api history remain traceable.

**Migrating from yao-api-plus to YaoDoc:**

- Distribution name changes from `yao-api-plus` to `yaodoc`; Python import from `yao_api_plus` to `yaodoc`.
- FastAPI entry changes from `YaoAPI` to `YaoDoc`; `YaoFlask`, `YaoDjango`, and `order` keep their names.
- CLI changes from `yao-api-plus-serve` to `yaodoc`; prefer `yaodoc main:app` (the old `--app` argument is still accepted).
- Default URL changes from `/docs/yao-api-plus/` to `/yaodoc/`; custom `mount_path` remains supported.
- Global parameters and theme settings stored in the old browser `yao-api-plus` namespace are not inherited automatically. Old storage is not read, migrated, or deleted automatically; log in again and reconfigure global parameters after upgrading.
- No automatic compatibility aliases are provided for old Python import packages, the `YaoAPI` class alias, old CLI names, old default paths, or old storage namespaces.

**Migrating from the original yao-api:**

- Python import: `from yao_api import YaoAPI` → `from yaodoc import YaoDoc` (`YaoFlask` / `YaoDjango` / `order` similarly); class names, main function signatures, and integration style are unchanged.
- CLI: `yao-api-serve` → `yaodoc`. Old import paths and command aliases are not retained; uninstall the old `yao-api` package to avoid mounting both.
- Access paths are unified under the mount path: the default page is `/yaodoc/` and internal data endpoints live under the same path. The old `/yao-api/*` prefix is no longer used; update reverse-proxy / gateway allowlists. The `x-yao-api-order` extension key is unchanged.
- Copyright, author attribution, and history of the original project are preserved. The original yao-api historical releases and `v0.1.0` tag are untouched; independent YaoDoc versioning started at `0.2.0`.

**Upgrading from 0.2.1 (breaking changes):**

| 0.2.1 | Now |
| --- | --- |
| Page at `/docs/yao-api/`, data endpoints at `/yao-api/*.json` | Page, static assets, and data endpoints all live under `mount_path`, default `/yaodoc/` |
| Custom `mount_path` required a rebuilt frontend passed via `frontend_dist` | The bundled frontend uses relative paths; any valid `mount_path` works without rebuilding |
| Custom frontend built and passed via `frontend_dist` | Must be rebuilt with relative `base: './'`; old absolute-base output shows a blank page outside `/docs/yao-api/` |
| Browser storage keys without YaoDoc instance namespaces | Storage keys are namespaced per YaoDoc instance; old keys are not read, migrated, or deleted, so log in again and reconfigure global parameters |

- The default URL is now `/yaodoc/`. To keep the old page address, set `mount_path="/docs/yao-api"` explicitly; data endpoints still move to `/docs/yao-api/*.json`.
- If a frontend proxy, gateway allowlist, bookmark, or automation references old URLs such as `/yao-api/openapi.json`, change it to `{mount_path}/openapi.json`.
- Paired authentication parameters and CLI hot-reload behavior are described under [Authentication](#authentication) and [Command line](#command-line).
- Calling `YaoDoc` directly accepts only FastAPI and its subclasses; a plain Starlette or other ASGI application raises a clear error before routes are registered or the host is modified.

## Deployment

### Docker

```bash
# Build and run the bundled demo (docs served at /yaodoc/)
docker build -t yaodoc .
docker run -p 8000:8000 yaodoc
```

The stock image contains YaoDoc and the repository's bundled demo; it does not contain an arbitrary application package. To serve your own application, first copy or install its module into an image, then point the container command at that module. For example, put a `Dockerfile` next to your application package and extend the image built above:

```dockerfile
FROM yaodoc:latest
WORKDIR /app
COPY your_pkg ./your_pkg
CMD ["yaodoc", "your_pkg.your_module:app", "--host", "0.0.0.0", "--port", "8000"]
```

Build and run that image (`docker build -t my-yaodoc .`, then `docker run -p 8000:8000 my-yaodoc`). The CLI is for FastAPI apps that do not initialize `YaoDoc` themselves; if `your_pkg.your_module:app` already calls `YaoDoc`, use `CMD ["uvicorn", "your_pkg.your_module:app", "--host", "0.0.0.0", "--port", "8000"]` instead. Replacing only the command on the stock `yaodoc` image is not enough, because your module is not in that image.

### docker-compose (aggregation demo)

`docker-compose.yml` defines `docs` (starting the fully configured `example.main:app` with native Uvicorn plus the demo-only aggregation variable) and `user-svc` (a second aggregated service). `user-svc` has a health check; `docs` waits until its OpenAPI document is actually available, avoiding connection failures during startup-aggregation:

```bash
docker compose up --build
# Open http://localhost:8000/yaodoc/
```

The Compose demo keeps the standard demo's login, group order, global Header, and custom document; `user-svc` is reachable only inside the Compose network and is not exposed on the host. Demo credentials are for local acceptance only and must not be used in production.

### Reverse proxy (HTTPS required)

The document password uses HTTP Basic. **Terminate TLS with nginx or another reverse proxy in production** and add security headers:

```nginx
server {
    listen 443 ssl;
    server_name api.example.com;

    location / {
        proxy_pass http://127.0.0.1:8000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

For multi-process ASGI deployments, Uvicorn's built-in multi-worker mode is recommended:

```bash
uvicorn your_app:app --host 0.0.0.0 --port 8000 --workers 4
```

To keep using Gunicorn, install `uvicorn-worker` separately and specify `-k uvicorn_worker.UvicornWorker`; `uvicorn.workers.UvicornWorker` is deprecated and YaoDoc does not add a dependency for it. The `yaodoc` CLI runs a single process; initialize `YaoDoc` in your app and launch your own ASGI entry point when multiple workers are needed. Use systemd / supervisor for process management.

### Reverse proxy under a deployment prefix (e.g. `/backend`)

The documentation mount path and the host application's deployment prefix are separate concepts: `mount_path` only controls the documentation tool's own pages, assets, and data endpoints. The deployment prefix comes from **standard framework information**, which is delivered to the frontend via `config.json`'s `root_path` for resolving business request URLs. Do not guess the prefix from the documentation URL and do not trust arbitrary `X-Forwarded-Prefix` headers.

nginx (strip the prefix before forwarding; TLS terminated at the proxy):

```nginx
location /backend/ {
    proxy_pass http://127.0.0.1:8000/;           # trailing slash strips /backend
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-Host $host;
}
```

Declare the deployment prefix on the application side using the standard framework mechanism (no YaoDoc parameter needed):

| Framework | Setup | Prefix source |
| --- | --- | --- |
| FastAPI / ASGI | `uvicorn app:app --root-path /backend --proxy-headers` (or `FastAPI(root_path="/backend")`) | ASGI `root_path` of the request |
| Flask / WSGI | WSGI server sets `SCRIPT_NAME=/backend` (or `ProxyFix(app, x_prefix=1)` with the proxy sending `X-Forwarded-Prefix`) | `request.script_root` |
| Django | `FORCE_SCRIPT_NAME = "/backend"` (or the WSGI server sets `SCRIPT_NAME`) | Script prefix of the request |

When configured correctly, the page, assets, and data endpoints work under the external prefix; accessing without a trailing slash returns a **relative** `Location` (preserving prefix and query), and `config.json` returns the current request's `root_path` (`Cache-Control: no-store`, so prefixes cannot pollute each other). If the proxy strips the prefix without declaring it to the application, business requests target the wrong root; this is a deployment configuration issue and is not auto-guessed.

## Security

### Implemented protections

- **Static-asset path safety**: FastAPI / Flask use their built-in safe static-file handling; the Django adapter validates the resolved real path stays inside its directory, rejecting `../`, absolute paths, and symlink escapes.
- **Frontend rendering**: OpenAPI descriptions / Markdown are rendered with markdown-it with raw HTML disabled; `info.contact/license/termsOfService` allow only http(s)/mailto links (`javascript:`, `data:`, etc. fall back to plain text); example highlighting uses text nodes, not `innerHTML`; HTML export / print-to-PDF also disable raw HTML and escape titles.
- **Sensitive values**: Global Authorization / API keys appear in the debugger only as "Inherited globally (set)" without echoing values; sensitive echo endpoints in the demo return masked Headers only.
- **Security response headers**: SPA pages and data endpoints send `Content-Security-Policy` / `X-Content-Type-Options` / `Referrer-Policy` / `Permissions-Policy`. CSP cross-origin allowlist rules are described under [Cross-origin debugging and CSP](#cross-origin-debugging-and-csp).
- **Browser storage namespaced per YaoDoc instance**: global Header / Query values live in `localStorage` across sessions; document login credentials live in `sessionStorage` and clear when the tab or window closes. Storage keys use the documentation page address (scheme + host + full deployment path, ignoring query / hash) as the instance identifier, in the form `yaodoc:{instance}:{dataKey}`. UI preferences (theme, sidebar collapse, manually selected language) are also saved per instance. This namespacing keeps normal use of different YaoDoc instances from mixing their settings; it is not a browser security sandbox (see the storage boundary below).
- **Old storage keys are not migrated**: legacy keys such as `yao-api-auth`, `yao-api-global-params`, and `yao-api-ui-theme`, and data under the old `yao-api-plus` instance namespace, are not read, migrated, or deleted; log in again and reconfigure global parameters after upgrading.
- **X-Forwarded-For**: rate limiting counts the direct client IP. Behind a reverse proxy, configure trusted proxies in the host application correctly; otherwise all requests may be grouped under one IP.

### Boundaries to handle in deployment

- **HTTPS is required**: document login uses HTTP Basic in plaintext; terminate TLS with nginx or another reverse proxy for any externally reachable service.
- **The host application's native docs are not protected**: YaoDoc's password protects only `openapi.json` / `config.json` under the mount path. FastAPI's own `/openapi.json`, `/docs`, and `/redoc` remain public. In production, disable native docs: `FastAPI(docs_url=None, redoc_url=None, openapi_url=None)`.
- **Access-control level**: the document password is lightweight protection against casual access, not strong authentication. Combine it with gateway authentication, IP allowlists, or an internal network.
- **Demo account**: the bundled demo applications use `admin / yao123` for local acceptance only. **Do not expose demo applications publicly.**
- **Browser storage is not a security sandbox**: YaoDoc's per-instance keys are namespaces only. `localStorage` is isolated by origin (scheme, host, and port), not by path: all pages on the same origin share it, so any same-origin page or script can read every YaoDoc instance's `localStorage` entries, including global parameters and interface preferences. `sessionStorage` is isolated by origin and browsing context (tab or window): it persists across reloads in that tab and clears when the tab or window closes; different YaoDoc instances on the same origin in the same tab still share that tab's `sessionStorage`, while other tabs have separate `sessionStorage` areas. Scripts in a page can read the storage available to that origin and browsing context. YaoDoc adds no credential encryption, so namespacing prevents accidental mixing, not XSS or same-origin script access. Avoid storing long-lived production credentials on shared devices.

## Known limitations

- Generated examples are not guaranteed to satisfy the Schema strictly (cycles become `null`, `oneOf` uses the first branch, `any` is not generated); the UI labels them "Generated automatically · not validated".
- Multiple named `examples` use only the first; Example Object `$ref` entries in `components/examples` are not resolved yet.
- `prefixItems` tuples display only the first element; `not` / `if-then-else` / `contains` only show a notice to inspect the raw definition.
- The debugger cannot distinguish between an unfilled value and deliberately sending an empty string; there is no per-request "disable a global Header" option; array Query parameters use a single input.
- There is no separate request-cancel button; resending the same endpoint or closing its tab aborts unfinished requests.
- Script code generation (cURL / Python / JS) does not inject parameters or global Headers; offline exports (Markdown / Word) have not yet migrated to the unified Schema parser.
- The JSON request-body editor currently provides syntax-level diagnostics only, not full live Schema constraint validation; it does not autocomplete field names or enum/other values, bind hovered fields to Schema descriptions, or perform cursor-based bidirectional field mapping. Those capabilities are left for later evaluation. Syntax checking is based on the Lezer JSON grammar, so extreme input such as lone UTF-16 surrogates may receive different verdicts than lenient JSON parsers. The editor normalizes CRLF / CR newlines to LF; otherwise it does not rewrite original numbers, string escapes, duplicate keys, or member order.
- The UI provides Simplified Chinese and English only; Traditional Chinese and other Chinese variants display Simplified Chinese. Technical identifiers (HTTP methods, Content-Type, request-body modes, Schema types, status phrases, etc.) stay unchanged in both languages.
- In multi-service aggregation, when multiple sources (including the primary document) declare the same Path Item, the later definition wins as a whole and all Operations from earlier sources for that path disappear from the docs (preventing incorrect request targets); per-method merging is not implemented yet.
- Deployment prefixes must be declared using the standard framework mechanism described in [Reverse proxy under a deployment prefix](#reverse-proxy-under-a-deployment-prefix-eg-backend); a proxy that strips a prefix without telling the application cannot be auto-detected.
- Development tooling (vite 5 / vitest 2 / happy-dom 15 / vue-tsc 2) has npm security advisories that require major upgrades to resolve; they affect development only and are not included in published artifacts.
- Coexistence with the original yao-api in the same process has been verified through the Flask adapter; see [docs/mount-path-research.md](https://github.com/clxwind/yaodoc/blob/main/docs/mount-path-research.md).

The complete Schema support matrix is in [docs/schema-feature-matrix.md](https://github.com/clxwind/yaodoc/blob/main/docs/schema-feature-matrix.md). Response viewer boundaries and measured behavior are in [docs/json-response-viewer.md](https://github.com/clxwind/yaodoc/blob/main/docs/json-response-viewer.md).

## Related technical documents

- [Schema feature matrix](schema-feature-matrix.md)
- [JSON response viewer: fidelity, limits, and benchmarks](json-response-viewer.md)
- [Internationalization design](i18n-design.md)
- [Mount path and compatibility research](mount-path-research.md)
- [Development guide](development.md)
- [Package changelog](../CHANGELOG.md)
