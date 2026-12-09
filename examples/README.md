# Examples

`tour.mjs` walks the whole SDK against a running KnowShowGo, with fake data
only (Avery Example, Contoso), every write private and marked
`provenance.test = true`:

1. objects as instances of schema.org prototypes, written as propositions;
2. `bind_pattern`: who works where, with the claim behind each answer;
3. `close_relation`: `manager_of`, transitively;
4. `evaluate_joins`: two `manager_of` hops make a `skip_manager_of`;
5. `match_prototypes({ object })`: unlabeled objects classified, with
   typicality and the properties that say so.

```sh
KSG_API_URL=http://127.0.0.1:3000 KSG_API_TOKEN=… node examples/tour.mjs
```

The knowshowgo repo runs it against an in-memory server in
`tests/dev-ladder/ac1-client-tour.test.js`.

## MCP examples (`mcp/`)

`mcp/k1-remember.mjs` … `mcp/k5-private.mjs` are the five tasks of the
[MCP quick start](../docs/QUICKSTART-MCP.md), written with the official MCP SDK
(`@modelcontextprotocol/sdk`, installed by `npm install` in this repository).
They read `KSG_API_TOKEN` (and `KSG_API_TOKEN_B` for K5) and, optionally,
`KSG_MCP_URL` from the environment, and use fake data:

```sh
KSG_API_TOKEN=ksg_… node examples/mcp/k1-remember.mjs
```

`js/mcp_examples_live.test.mjs` runs all five against a KnowShowGo it starts
itself (`KSG_SERVICE_DIR` names the server checkout) and checks the output the
quick start shows.
