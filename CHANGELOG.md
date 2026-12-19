# Changelog — knowshowgo-client

Client changes, newest first. Each client release is paired with the knowshowgo
server release of the same `X.Y.Z` (the server's `docs/CHANGELOG.md` is the
running record of both; the pairing law is its `docs/VERSION-MATRIX.md`).

## Unreleased (`dev`)

- **LOGIC-IR-CLIENT1: `evaluate` — does what is stored answer this question?** (paired with KSG's unreleased `entailment` on `POST /api2.0/logic-ir/evaluate`, GROUND-Q1).
  - **JS (npm) and Python (PyPI):** `evaluate(formula, { entailment, asOf, scales, bindings, domainLimit })` / `evaluate(formula, entailment=True, as_of=None, ...)` → `{ answer: 'yes'|'no'|'unknown', truth, refused, bindings, variables, derivation: { claims, atoms, entailment }, diagnostics, result }`. Entailment is on by default; `false` is the plain KG1 reading; nothing is recorded. A 400 raises `KsgEvaluateError` (JS `Error`, Python `requests.HTTPError`) with `code` `KSG_EVALUATE_BAD_ENTAILMENT`, `KSG_EVALUATE_RECORD_REFUSED`, `KSG_EVALUATE_IR_REQUIRED` or `KSG_EVALUATE_BAD_REQUEST`; other failures are unchanged. `evaluateLogicIr` / `evaluate_logic_ir` take `entailment` too, passed through as given (sent only when given).
  - `js/capabilities.json` synced from the KSG rung branch: `evaluate` under `logic`, and PROP-MATCH1's `POST /propositions/match` (no client method yet, the manifest says why).
  - Tests: `js/logic_ir_evaluate.test.mjs` (7), `python/tests/test_logic_ir_evaluate.py` (6). Nothing published.

- **FLOCK-EVENTS1: the meeting registry and validity on claims** (paired with KSG's unreleased `/meetings` routes and `validFrom` / `validTo` reads).
  - **JS (npm) and Python (PyPI):** `import_meetings`, `search_meetings`, `get_meeting` (`json`, `ics`, `jsonld`); `valid_from` / `valid_to` on `create_assertion`; `as_of` / `during` on `get_assertions`; `as_of` on `get_snapshot`. Every new parameter is sent only when given, so an existing call's request is unchanged. The Python client gains an internal text mode for the iCalendar answer.
  - `js/capabilities.json` synced from KSG `dev` (the `meetings` capability).
  - Tests: `js/meetings.test.mjs` (4), `python/tests/test_meetings.py` (5).

- **FLOCK-PROFILE1: your own profile** (paired with KSG's unreleased `GET|PUT /me/profile`).
  - **JS (npm) and Python (PyPI):** `get_my_profile` and `put_my_profile` (`display_name`, `biography`). One public profile per owner; the uuid never changes, so a shared link keeps working; an edit is a new claim, the old name stays in the history. Entries that name no profile show on it.
  - `js/capabilities.json` synced from KSG `dev` (the two routes under `topic-lists`).
  - Tests: `js/topic_lists.test.mjs`, `python/tests/test_topic_lists.py`.

- **FLOCK-LISTS1 + FLOCK-CARD1: typed topic lists, people search and the profile card** (paired with KSG's unreleased `/me/topic-lists`, `/topic-list-types`, `/search/graph` and `/profiles/:uuid/topic-lists`; capability `topic-lists`).
  - **JS (npm) and Python (PyPI):** `put_topic_list_entry`, `list_topic_lists`, `list_topic_list_entries`, `accept_topic_list_entry`, `remove_topic_list_entry`, `list_topic_list_types`, `create_topic_list_type`, `search_graph`, `get_profile_topic_lists`. An entry names a topic by uuid or by a phrase the server resolves to one topic; sensitive topics stay private; an agent's suggestion (`proposed: true` with `provenance`) waits for the person to accept it; removing keeps the record. Tests: `js/topic_lists.test.mjs` (3), `python/tests/test_topic_lists.py` (3).
  - **`js/capabilities.json` synced from KSG `dev`**: the `topic-lists` capability, the S5 `POST /beta/signup` route (no client method, by design) and `POST /logic-ir/compare` (no client method yet). README capability table and `docs/API.md` updated.

- **PROC-COPY1: `copy_procedure`, your own private copy of a shared procedure** (paired with KSG's unreleased `POST /api2.0/procedures/:uuid/copy`).
  - **JS (npm):** `copy_procedure(procedure_uuid, { version, version_uuid, title })` → `{ ok, id, procedure_uuid, created, procedure, copiedFrom }`. The copy starts as your `candidate`; `copiedFrom` names the source `{ procedureId, versionUuid, version, title, state, copiedAt }`; record runs on the copy's id. `created: false` when you already copied that version; another owner's private procedure is a 404; no owner is a 401. Test: `js/server_parity.test.mjs` (1 new).
  - **Python (PyPI):** `copy_procedure(procedure_uuid, version=None, version_uuid=None, title=None)`, the same. Test: `python/tests/test_server_parity.py` (1 new).
  - **`js/capabilities.json` synced from KSG `dev`** (`npm run sync:capabilities`): the `copy_procedure` route, plus the `text-search-embedless`, `local-embedder` and `search-mixed-models` features KSG `dev` already had; the README capability table names them (the contract test required it) and `docs/API.md` has the new method. Nothing published.

## [0.2.76] - 2026-12-09 (paired with KSG 0.2.76)

- **Release commit:** version 0.2.76 in `package.json`, `package-lock.json`, `python/pyproject.toml`, `python/knowshowgo_client/__init__.py` and `mcp/server.json`; `js/capabilities.json` synced from the KSG 0.2.76 release commit (the `admin-ops` `GET /ops/db-health` route and the features `text-search-embedless`, `local-embedder`, `search-mixed-models`, none with a client method change), and one README capability row naming those three features. The client number jumps from 0.2.40 to the server's 0.2.76 so the pair has one `X.Y.Z` again (KSG 0.2.70–0.2.75 shipped with the client unchanged). Ships the MCP quick start `docs/QUICKSTART-MCP.md` with the runnable K1–K5 examples under `examples/mcp/` (held by `js/mcp_examples_live.test.mjs`) and the corrected public docs (MCP-DOCS1, #147, below; published on the owner's words, 2026-12-09); `mcp/server.json` made publishable (MCP-LISTING1, #146); and `generalize_from_exemplar` / `match_prototypes` in a caller's own embedding space (`embedding_space_id`, both SDKs, #105). To `main` and the release bundle only; not published to npm, PyPI or the MCP Registry.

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
