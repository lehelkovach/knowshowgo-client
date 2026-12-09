// MCP-DOCS1: the K1–K5 examples in docs/QUICKSTART-MCP.md, run as written
// against a KnowShowGo started here (in-memory store, mock embedder, token
// auth on, as the hosted API has it), so the quick start cannot rot.
//
//   KSG_SERVICE_DIR=/path/to/knowshowgo node --test js/mcp_examples_live.test.mjs
//
// The knowshowgo checkout needs its own `npm ci`. Without KSG_SERVICE_DIR the
// suite skips, like the other *_live tests. No network beyond 127.0.0.1.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFile } from 'node:child_process';
import { mkdtempSync, existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EXAMPLES = path.join(ROOT, 'examples', 'mcp');
const SERVICE = process.env.KSG_SERVICE_DIR || '';
const skip = !SERVICE || !existsSync(path.join(SERVICE, 'src/server/rest-api.js'))
  ? 'set KSG_SERVICE_DIR to a knowshowgo checkout (with node_modules) to run the MCP examples'
  : false;

const ADMIN = 'example-admin-secret-not-real'; // pragma: allowlist secret
let server;
let base;
const tokens = {};

const freePort = () => new Promise((resolve, reject) => {
  const s = createServer();
  s.once('error', reject);
  s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

async function mint(owner) {
  const res = await fetch(`${base}/api2.0/auth/tokens`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-ksg-admin': ADMIN },
    body: JSON.stringify({ ownerUserId: owner, label: 'examples' })
  });
  assert.equal(res.status, 201, `minting a token for ${owner}`);
  return (await res.json()).token;
}

before(async () => {
  if (skip) return;
  const dir = mkdtempSync(path.join(os.tmpdir(), 'ksg-mcp-examples-'));
  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  server = spawn(process.execPath, ['src/server/rest-api.js'], {
    cwd: SERVICE,
    // A clean environment: no provider keys reach the server, so nothing calls out.
    env: {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      PORT: String(port),
      KSG_MEMORY_BACKEND: 'in-memory',
      KSG_EMBED_PROVIDER: 'mock',
      KSG_API_TOKEN_SECRET: 'example-token-secret-not-real', // pragma: allowlist secret
      KSG_API_TOKEN_STORE: path.join(dir, 'tokens.jsonl'),
      KSG_API_TOKEN_ADMIN: ADMIN,
      KSG_OAUTH_STORE: path.join(dir, 'oauth.jsonl'),
      KSG_PUBLIC_BASE_URL: base
    },
    stdio: ['ignore', 'ignore', 'pipe']
  });
  let stderr = '';
  server.stderr.on('data', (d) => { stderr += d; });
  const deadline = Date.now() + 60_000;
  for (;;) {
    try {
      if ((await fetch(`${base}/health`)).ok) break;
    } catch { /* not up yet */ }
    if (Date.now() > deadline || server.exitCode !== null) throw new Error(`KnowShowGo did not start:\n${stderr.slice(-2000)}`);
    await new Promise((r) => setTimeout(r, 250));
  }
  tokens.a = await mint('example-a@example.test');
  tokens.b = await mint('example-b@example.test');
});

after(() => { server?.kill(); });

async function example(file, tag) {
  const { stdout } = await run(process.execPath, [path.join(EXAMPLES, file)], {
    cwd: ROOT,
    env: {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      KSG_MCP_URL: `${base}/mcp`,
      KSG_API_TOKEN: tokens.a,
      KSG_API_TOKEN_B: tokens.b,
      KSG_EXAMPLE_TAG: tag
    },
    timeout: 60_000
  });
  const lines = Object.fromEntries(stdout.trim().split('\n').map((l) => {
    const i = l.indexOf(': ');
    return [l.slice(0, i), JSON.parse(l.slice(i + 2))];
  }));
  return { stdout, lines };
}

test('without a token /mcp answers 401 and says where to sign in (the quick start check)', { skip }, async () => {
  const res = await fetch(`${base}/mcp`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' })
  });
  assert.equal(res.status, 401);
  assert.match(res.headers.get('www-authenticate') || '', /^Bearer .*resource_metadata=/);
  const withToken = await fetch(`${base}/mcp`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${tokens.a}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' })
  });
  assert.equal(withToken.status, 200);
  const names = (await withToken.json()).result.tools.map((t) => t.name);
  // Every tool the quick start uses is served.
  for (const name of ['remember', 'ask', 'correct', 'recall', 'verify_answer', 'save_procedure', 'search_procedures', 'record_procedure_run', 'procedure_evaluation']) {
    assert.ok(names.includes(name), `${name} is served`);
  }
  // The quick start names no tool the server does not serve.
  const doc = readFileSync(path.join(ROOT, 'docs', 'QUICKSTART-MCP.md'), 'utf8');
  for (const [, name] of doc.matchAll(/`([a-z]+(?:_[a-z]+)+)`/g)) {
    if (['top_k', 'procedure_uuid', 'verified_by', 'resource_metadata'].includes(name)) continue; // arguments and header fields, not tools
    assert.ok(names.includes(name), `QUICKSTART-MCP.md names \`${name}\`, which tools/list does not serve`);
  }
});

test('K1: a new connection reads the fact back with its source and date', { skip }, async () => {
  const { lines } = await example('k1-remember.mjs', 'k1');
  assert.equal(lines.stored.ok, true);
  assert.equal(lines['read back'].state, 'supported');
  assert.equal(lines['read back'].object, 'Bin 7');
  assert.equal(lines['read back'].statedBy, 'agent-one');
  assert.match(lines['read back'].statedAt, /^\d{4}-\d\d-\d\dT/);
  assert.equal(lines['read back'].sourceMemoryId, lines.stored.memoryId);
});

test('K2: the correction is current and the old value stays as history', { skip }, async () => {
  const { lines } = await example('k2-correct.mjs', 'k2');
  assert.deepEqual(lines.current, { state: 'supported', object: 'Bin 9' });
  assert.deepEqual(lines.history, [{ object: 'Bin 7', supersededByObject: 'Bin 9' }]);
  assert.deepEqual(lines['old value'], { state: 'refuted', reason: 'superseded', supersededBy: ['Bin 9'] });
});

test('K3: the answer names its grounds; claims nothing supports are not passed', { skip }, async () => {
  const { lines } = await example('k3-grounds.mjs', 'k3');
  assert.equal(lines.grounds.length, 1);
  assert.equal(lines.grounds[0].object, 'Bin 9');
  assert.equal(lines.grounds[0].statedBy, 'agent-one');
  assert.ok(lines.grounds[0].sourceMemoryId);
  assert.deepEqual(lines['per claim'].map((c) => c.status), ['supported', 'competing', 'unknown']);
  assert.equal(lines.verdict, 'disputed');
});

test('K4: a saved procedure is found by a new agent (as a draft) and its run is recorded', { skip }, async () => {
  const { lines } = await example('k4-procedure.mjs', 'k4');
  assert.ok(lines.saved.procedureUuid);
  assert.equal(lines.saved.steps, 3);
  assert.equal(lines['trusted hits'], 0);
  assert.equal(lines['found with drafts'].uuid, lines.saved.procedureUuid);
  assert.equal(lines['found with drafts'].trusted, false);
  assert.equal(lines['found with drafts'].steps, 3);
  assert.deepEqual(lines['run recorded'], { ok: true, status: 'verified' });
  // A run the agent checked on the page counts as a run, not as an independently verified success.
  assert.deepEqual(lines.evaluation, { runs: 1, verifiedSuccesses: 0, state: 'candidate' });
});

test('K5: another account cannot read a private fact; a revoked token is refused', { skip }, async () => {
  const { lines } = await example('k5-private.mjs', 'k5');
  assert.equal(lines['account A asks'], 'supported');
  assert.equal(lines['account B asks'], 'unknown');
  assert.equal(lines.minted.status, 201);
  assert.equal(lines.revoked, 200);
  assert.equal(lines['revoked token'], 'refused (401)');
});
