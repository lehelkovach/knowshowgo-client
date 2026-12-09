# Changelog — knowshowgo-client

Client changes, newest first. Each client release is paired with the knowshowgo
server release of the same `X.Y.Z` (the server's `docs/CHANGELOG.md` is the
running record of both; the pairing law is its `docs/VERSION-MATRIX.md`).

## Unreleased (`dev`)

- **PROC-COPY1: `copy_procedure`, your own private copy of a shared procedure** (paired with KSG's unreleased `POST /api2.0/procedures/:uuid/copy`).
  - **JS (npm):** `copy_procedure(procedure_uuid, { version, version_uuid, title })` → `{ ok, id, procedure_uuid, created, procedure, copiedFrom }`. The copy starts as your `candidate`; `copiedFrom` names the source `{ procedureId, versionUuid, version, title, state, copiedAt }`; record runs on the copy's id. `created: false` when you already copied that version; another owner's private procedure is a 404; no owner is a 401. Test: `js/server_parity.test.mjs` (1 new).
  - **Python (PyPI):** `copy_procedure(procedure_uuid, version=None, version_uuid=None, title=None)`, the same. Test: `python/tests/test_server_parity.py` (1 new).
  - **`js/capabilities.json` synced from KSG `dev`** (`npm run sync:capabilities`): the `copy_procedure` route, plus the `text-search-embedless`, `local-embedder` and `search-mixed-models` features KSG `dev` already had; the README capability table names them (the contract test required it) and `docs/API.md` has the new method. Nothing published.

- **MCP-DOCS1: one page from zero to a working agent, and the public docs made true.** An outside-developer test (2026-12-09) stopped at the docs; this fixes what it found on the client side.
  - **New `docs/QUICKSTART-MCP.md`**, linked first from the README, `docs/MCP.md` and `llms.txt`: access (by invite today; one marked placeholder for how to get an invite), a token from the signed-in developer docs page, one curl, Claude Code and Cursor setup, the five acceptance tasks K1–K5 with their output, and limits and errors.
  - **Runnable examples `examples/mcp/k1-remember.mjs` … `k5-private.mjs`** with the official MCP SDK (`@modelcontextprotocol/sdk` 1.32.2, a new devDependency). `js/mcp_examples_live.test.mjs` starts a KnowShowGo from `KSG_SERVICE_DIR` (in-memory store, mock embedder, token auth on), runs all five, checks the output the page shows and that the page names no tool the server does not serve; it skips without `KSG_SERVICE_DIR`.
  - **Corrected:** tokens are on `/developers/docs` (not `/developers`); the stale "0.2.55 (live) … 0.2.56 not deployed" lines; install shown from GitHub first (verified for npm and pip, branch and tag), since neither package is published; the link to the private server repo's MCP doc (the needed contract text is now in `docs/MCP.md`); the self-host sections that cloned a private repo; the registry listing claim (not listed today; the workflow has never run); the dev host (removed from public docs and AGENTS.md); the hard-coded tool count (now "what `tools/list` returns"; `save_procedure` and `record_procedure_run` added to the table); "reads of the commons need no token" (the hosted API needs one on every `/api*` call except the release manifest). Nothing published.

## [0.2.40] - 2026-11-18 (paired with KSG 0.2.69)

- **Release commit:** version 0.2.40 in `package.json`, `package-lock.json`, `python/pyproject.toml` and `python/knowshowgo_client/__init__.py`; `js/capabilities.json` synced from the KSG 0.2.69 release commit (LIFECYCLE1 `whenToUse` text and `since` 0.2.69 stamps). To `main` and the release bundle only; not published to npm or PyPI.

- **LIFECYCLE1: recall never hands over a candidate or a retired procedure as trusted.** KSG's one lifecycle is candidate → validated → promoted, and retired from any of them, computed from run marks. Only validated or promoted procedures are trusted; since IR-S3 a `verified` status can still be a candidate (the page alone verified it).
  - **JS (npm):** `search_procedures(query, { include = 'trusted' })` and `search_verified_procedures({ include = 'trusted' })` (were `'verified'`). Every hit carries `trusted`. With `include: 'trusted'` alone the client also drops untrusted hits, so a server older than KSG 0.2.69 cannot hand one over; `search_verified_procedures` counts them in `excluded.candidate`. New `get_procedure_lifecycle(uuid)` → `{ procedureId, status, state, trusted, legacy, legacyReason, promotion, validation, currentVersion, runCount, lifecycle }`; new export `TRUSTED_PROCEDURE_STATES`. Tests: `js/lifecycle1.test.mjs` (11), `js/lifecycle1_live.test.mjs` (4, needs `KSG_LIVE_URL`).
  - **Python (PyPI):** the same: `search_procedures(query, include="trusted")`, `search_verified_procedures(include="trusted")`, `get_procedure_lifecycle(uuid)`, `TRUSTED_PROCEDURE_STATES`. Tests: `python/tests/test_lifecycle1.py` (11), `python/tests/test_lifecycle1_live.py` (3, needs `KSG_LIVE_URL`).
  - **Migration:** a caller that wants the old set passes `include: 'verified'` (JS) / `include="verified"` (Python); every candidate in it now carries `trusted: false`. Other `include` values are sent as before.
