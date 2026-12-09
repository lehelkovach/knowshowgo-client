# Installation

Two SDKs, one API. Install whichever language you work in, point it at a
KnowShowGo service, and you are done. No build step, no native dependencies.

---

## 1. JavaScript / TypeScript (Node.js)

Requires **Node.js 18 or newer**. The SDK is ESM and uses the runtime's
built-in `fetch`.

The package is not on the npm registry yet. Install it from GitHub:

```bash
# the main branch
npm install git+https://github.com/lehelkovach/knowshowgo-client.git
# or a release tag, from https://github.com/lehelkovach/knowshowgo-client/tags
npm install git+https://github.com/lehelkovach/knowshowgo-client.git#<tag>
```

```js
import { KnowShowGoClient } from '@lehelkovach/knowshowgo-client';
```

Exports: `KnowShowGoClient`, `KSGObject`, `PUBLIC_API_BASE_URL`,
`LOCAL_API_BASE_URL`, `resolveBaseUrl`, `matchesRoute`.

Works in Node. In a browser it works wherever `fetch` and CORS allow; the
hosted API's CORS policy is advertised at `GET /api/release` under `api.cors`.

## 2. Python

Requires **Python 3.8 or newer**. The only dependency is `requests`.

The package is not on PyPI yet. Install it from GitHub:

```bash
# the main branch
pip install "git+https://github.com/lehelkovach/knowshowgo-client.git#subdirectory=python"
# or pin a tag
pip install "git+https://github.com/lehelkovach/knowshowgo-client.git@<tag>#subdirectory=python"
```

```python
from knowshowgo_client import KnowShowGoClient
```

## 3. The server

The server is the hosted API at `https://api.knowshowgo.com`. It needs a token
on every `/api*` call except the release manifest (`GET /api/release`). The
server's source is not public today; if you are given another KnowShowGo base
URL, pass it as `baseUrl` (see Configuration below).

Accounts are by invite today; see the
[MCP quick start](QUICKSTART-MCP.md#1-get-access). Signed in, create a token
on the developer docs page, <https://knowshowgo.com/developers/docs>. Put it in
the environment and never in code:

```bash
export KSG_API_TOKEN=ksg_...
```

```js
const client = KnowShowGoClient.publicApi({
  defaultOwnerUserId: 'my-app',
  authToken: process.env.KSG_API_TOKEN,
});
```

```python
client = KnowShowGoClient.public_api(
    default_owner_user_id="my-app", auth_token=os.environ["KSG_API_TOKEN"]
)
```

The same token also opens the server's MCP endpoint (`POST /mcp`) for Claude
Code, Cursor and other MCP clients, with no SDK in between. See the
[MCP quick start](QUICKSTART-MCP.md).

## 4. Configuration

The base URL resolves in this order, in both languages:

1. the explicit `baseUrl` / `base_url` argument
2. `KSG_API_URL`
3. `KSG_PUBLIC_API_URL`
4. `http://localhost:3000`

Other settings:

| Setting | JS | Python | Default |
|---|---|---|---|
| Owner namespace | `defaultOwnerUserId` | `default_owner_user_id` | none |
| Agent session (sub-scope of an owner) | `defaultAgentSessionId` | `default_agent_session_id` | none |
| Bearer token | `authToken` (aliases `accessToken`, `apiToken`) | `auth_token` (`access_token`, `api_token`) | none |
| Token supplier, for rotation | `tokenProvider` (function) | `token_provider` | none |
| Request timeout | `timeoutMs` or env `KSG_TIMEOUT_MS` | library default | 30 000 ms |
| API prefix for newer routes | `prototypeApiPrefix`, `topicApiPrefix` | `prototype_api_prefix`, `topic_api_prefix` | `/api2.0` |

## 5. Verify the connection

```js
const manifest = await client.connect();
console.log(manifest.version, manifest.channel, manifest.api.publicBaseUrl);
```

```python
m = client.connect()
print(m["version"], m["channel"], m["api"]["publicBaseUrl"])
```

`connect()` reads the server's release manifest. To fail fast when the server
is not the version you tested against, pass `expected_release: 'vX.Y.Z'` (and
optionally `expected_channel: 'release'`). To follow whatever host the server
advertises, pass `adopt_advertised_base_url: true`.

## 6. Versions and pairing

Client and server pair by version. The `dev` branch of the client pairs with
the `dev` branch of the server; `main` with `main`; a release tag
`vX.Y.Z-client` with server `vX.Y.Z`. The client's version is in
`package.json` and `python/pyproject.toml`; the server reports its own at
`GET /api/release`. A mismatched pair usually still works for the stable
`/api` surface, but new `/api2.0` methods may be missing on an older server.

## 7. Upgrading

Run the install command from sections 1 and 2 again (with a newer tag if you
pinned one); for pip add `--force-reinstall`, because the version number of the
branch may not have changed:

```bash
npm install git+https://github.com/lehelkovach/knowshowgo-client.git
pip install --force-reinstall "git+https://github.com/lehelkovach/knowshowgo-client.git#subdirectory=python"
```

New methods land under `/api2.0`; the `/api` prefix stays as a
backward-compatible alias, so an upgraded client keeps working against a
server that has not moved yet.

## 8. Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `401` on a call | the hosted API needs a bearer token on every `/api*` call except `GET /api/release` | pass `authToken` |
| `401` with a token | token malformed, expired or revoked | create a new one on <https://knowshowgo.com/developers/docs> |
| Search returns nothing | the server matched no stored text closely enough | use a word that appears in what you stored; check you read under the same owner you wrote with |
| Private objects not visible | reading under a different owner than you wrote with | same `defaultOwnerUserId`, or the token for that owner |
| `expected release` error from `connect()` | you pinned a version the server does not run | drop the pin, or point at the matching server |
| Request hangs | slow server, default timeout 30 s | lower `timeoutMs`; check `GET /health` |

Next: [Getting started](GETTING-STARTED.md).
