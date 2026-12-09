# Quick start: an agent with KnowShowGo memory over MCP

From nothing to an agent that remembers, corrects itself, shows its grounds,
reuses a procedure and keeps private things private. About fifteen minutes once
you have an account.

## What you get

KnowShowGo is memory for agents at `https://api.knowshowgo.com/mcp`, served
over the [Model Context Protocol](https://modelcontextprotocol.io) to Claude
Code, Cursor or any MCP client. Every fact an agent stores keeps who said it,
when, and the memory it came from; a correction replaces the current value and
keeps the old one as history. The server runs no language model: your agent
passes the facts it read as `claims`, and reads them back with their evidence.

## 1. Get access

Accounts are by invite today: signing up at <https://knowshowgo.com/register>
asks for an invite code.

<!-- ACCESS: coordinator fills how to get an invite or a self-serve account -->

## 2. Get a token

1. Sign in, then open the developer docs page,
   <https://knowshowgo.com/developers/docs>, section **API tokens**. (The page
   at `/developers` has no tokens; it links here.)
2. Give the token a label, pick when it expires, and press **Create token**.
3. Copy the `ksg_…` value now. It is shown once; store it like a password.

```bash
export KSG_API_TOKEN='ksg_…'   # your token
```

## 3. Check it with one curl

```bash
curl -s https://api.knowshowgo.com/mcp \
  -H "Authorization: Bearer $KSG_API_TOKEN" \
  -H 'content-type: application/json' \
  -H 'accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' | jq -r '.result.tools[].name'
```

Expected: the names of the tools your token may call, one per line: `ask` and
`recall` among them, and, with a token that may write, `remember` and
`correct`. Without a token the same request gets HTTP 401 (see
[Limits and errors](#limits-and-errors)).

## 4. Add it to your agent

Claude Code:

```bash
claude mcp add --transport http knowshowgo https://api.knowshowgo.com/mcp \
  --header "Authorization: Bearer $KSG_API_TOKEN"
```

Cursor (`~/.cursor/mcp.json`, or `.cursor/mcp.json` in a project), and other
clients that read the same shape:

```json
{
  "mcpServers": {
    "knowshowgo": {
      "url": "https://api.knowshowgo.com/mcp",
      "headers": { "Authorization": "Bearer ksg_…" }
    }
  }
}
```

Then ask the agent to use the tools, for example: "Remember that the spare
keys are in drawer 3, then ask KnowShowGo where the spare keys are."

## 5. The five tasks, as code you can run

Each task below is a script in [`examples/mcp/`](../examples/mcp/) that uses
the official MCP SDK (`@modelcontextprotocol/sdk`). They read the endpoint and
the tokens from the environment and use fake data. Run them from a clone of
this repository:

```bash
git clone https://github.com/lehelkovach/knowshowgo-client.git
cd knowshowgo-client
npm install
export KSG_API_TOKEN='ksg_…'
node examples/mcp/k1-remember.mjs
```

Optional settings: `KSG_MCP_URL` (default `https://api.knowshowgo.com/mcp`) and
`KSG_EXAMPLE_TAG` (a word added to this run's names; random by default). In
the outputs below, your ids, tags and times differ.

The same scripts run in this repository's tests against a local server
(`js/mcp_examples_live.test.mjs`), so the outputs shown are the ones the code
produces.

### K1. Remember across sessions

One connection stores a fact with `remember`; a new connection, as a later
session would, reads it back with `ask`, with who stated it, when, and the
memory it came from ([`k1-remember.mjs`](../examples/mcp/k1-remember.mjs)).

```text
stored: {"ok":true,"memoryId":"baff63bc-0ace-42ed-ba76-98df18b78020"}
read back: {"state":"supported","object":"Bin 7","statedBy":"agent-one","statedAt":"2026-12-09T02:23:08.675Z","sourceMemoryId":"baff63bc-0ace-42ed-ba76-98df18b78020"}
```

### K2. Correct, and keep the history

`correct` stores the new value; `ask` then returns it as current, lists the old
value under `history`, and answers a question about the old value with
`refuted`, reason `superseded` ([`k2-correct.mjs`](../examples/mcp/k2-correct.mjs)).

```text
current: {"state":"supported","object":"Bin 9"}
history: [{"object":"Bin 7","supersededByObject":"Bin 9"}]
old value: {"state":"refuted","reason":"superseded","supersededBy":["Bin 9"]}
```

### K3. Answer on grounds

`ask` returns the stored claims an answer rests on. `verify_answer` checks a
drafted answer claim by claim: a stored claim is `supported`, a value other
than the stored one is `competing`, and a claim nothing stored speaks to is
`unknown`, never true ([`k3-grounds.mjs`](../examples/mcp/k3-grounds.mjs)).

```text
grounds: [{"object":"Bin 9","statedBy":"agent-one","sourceMemoryId":"8e206d1d-dadc-4621-b42d-e1f607e5c70e"}]
verdict: "disputed"
per claim: [{"predicate":"stored_in","object":"Bin 9","status":"supported"},{"predicate":"stored_in","object":"Bin 3","status":"competing"},{"predicate":"painted","object":"red","status":"unknown"}]
```

The script passes the subject's uuid (from `ask`) to `verify_answer`. By name,
a subject whose name is close to another one you stored (two runs of these
examples, say) can come back `ambiguous`, which means "say which one".

### K4. Reuse a procedure

One agent saves the steps of a task it finished with `save_procedure`. A second
agent finds them with `search_procedures`, follows them, and records the run
with `record_procedure_run`; `procedure_evaluation` shows the record
([`k4-procedure.mjs`](../examples/mcp/k4-procedure.mjs)).

```text
saved: {"procedureUuid":"b8603d35-3faf-4066-9c8d-57bbee8347fe","steps":3}
trusted hits: 0
found with drafts: {"uuid":"b8603d35-3faf-4066-9c8d-57bbee8347fe","trusted":false,"steps":3}
run recorded: {"ok":true,"status":"verified"}
evaluation: {"runs":1,"verifiedSuccesses":0,"state":"candidate"}
```

A saved procedure starts as a candidate: a default search (trusted only) does
not return it, and `include: "drafts"` does, marked `trusted: false`. A run the
agent checked on the page counts as a run, not as an independently verified
success; only runs confirmed by an independent signal (`verified_by: "email"`
or `"api"` with `evidence`) count toward making it trusted.

### K5. Private stays private

Account A stores a fact (private by default); account B asks for it and gets
`unknown`, the same answer as for a fact that does not exist. Then a token is
created and revoked, and the revoked token is refused
([`k5-private.mjs`](../examples/mcp/k5-private.mjs)). This one needs a token of
a second account as `KSG_API_TOKEN_B`.

```text
account A asks: "supported"
account B asks: "unknown"
minted: {"status":201,"tokenHint":"ksg_…TgzN30"}
revoked: 200
revoked token: "refused (401)"
```

The script creates and revokes its token through the API with your token
(`POST /api2.0/auth/tokens`, then `POST /api2.0/auth/tokens/<jti>/revoke`);
revoking a token on the developer docs page does the same.

## Limits and errors

**Rate limits.** Requests are counted per minute, reads and writes apart: per
account with a token, per IP address without one. Replies carry
`RateLimit-*` headers (`RateLimit-Policy: 60;w=60` means 60 in a 60-second
window). The server's defaults are 60 reads and 10 writes a minute without a
token, 600 reads and 120 writes with one, and 120 MCP tool calls per token per
minute; the numbers in force are in `GET https://api.knowshowgo.com/api/release`
under `api.rateLimits`.

| What you see | What it means | What to do |
|---|---|---|
| 401 with `WWW-Authenticate: Bearer … resource_metadata=…` and JSON-RPC error `-32001` | No token was sent (or not as `Authorization: Bearer`) | Send the header |
| 401 when you did send a token | The token is malformed, expired or revoked | Create a new token |
| HTTP 200, JSON-RPC error `-32003` (`data.scope`, `data.tool`) | The token's scope does not allow that tool | Use a token that allows writes |
| HTTP 200, JSON-RPC error `-32029` (`data.retryAfterSeconds`) | The token's tool-call budget for this minute is spent | Wait that long |
| 429 with `Retry-After` | The rate limit above | Wait `Retry-After` seconds; the refused request was not processed |
| `isError: true` in a tool result | The tool refused the arguments; `error` says why | Fix the call |

**Recall.** `recall` finds memories by meaning across everything you can read
and adds their one-hop neighbours, so it can return up to twice `top_k` hits.
It can miss a fact you just stored when other records rank above it; for one
fact, ask for it by subject and predicate with `ask`, as K1 does.

**Signing in with OAuth instead of a token.** The server also acts as an OAuth
2.1 authorization server for clients that connect by URL (claude.ai custom
connectors, for example). Today its consent page asks you to paste a `ksg_…`
token, so you need a token either way, and clients built on the official MCP
TypeScript SDK stop at client registration. Use the token setup above.

More on the tools and the transport: [`MCP.md`](MCP.md).
