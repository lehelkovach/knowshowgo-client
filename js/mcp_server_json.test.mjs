// MCP-LISTING1: mcp/server.json is what `publish-mcp-registry.yml` sends to the
// official MCP Registry. These are the constraints of the schema it names
// (static.modelcontextprotocol.io/schemas/2025-09-29/server.schema.json, read
// 2026-11-29), checked here so a publish is never the first place a mistake
// shows up: description at most 100 characters, a plain version (no range),
// a streamable-http remote on https, and a header the OAuth clients can do
// without.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const manifest = JSON.parse(readFileSync(new URL('../mcp/server.json', import.meta.url), 'utf8'));
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

test('server.json: name is the GitHub-OIDC namespace the workflow can prove', () => {
  assert.match(manifest.name, /^io\.github\.lehelkovach\/[a-z0-9-]+$/);
  assert.ok(manifest.name.length >= 3 && manifest.name.length <= 200);
});

test('server.json: description fits the registry limit of 100 characters', () => {
  assert.equal(typeof manifest.description, 'string');
  assert.ok(manifest.description.length >= 1, 'description is required');
  assert.ok(manifest.description.length <= 100, `description is ${manifest.description.length} characters; the registry allows 100`);
});

test('server.json: version is a plain version, not a range', () => {
  assert.equal(typeof manifest.version, 'string');
  assert.ok(manifest.version.length <= 255);
  assert.doesNotMatch(manifest.version, /^[~^<>=]|\.x$|\*/);
  assert.match(manifest.version, /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/);
});

test('server.json: version is not ahead of this package', () => {
  const [a, b] = [manifest.version, pkg.version].map((v) => v.split('-')[0].split('.').map(Number));
  const cmp = a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
  assert.ok(cmp <= 0, `server.json ${manifest.version} is ahead of package ${pkg.version}`);
});

test('server.json: one streamable-http remote on https at /mcp', () => {
  assert.ok(Array.isArray(manifest.remotes) && manifest.remotes.length >= 1);
  const [remote] = manifest.remotes;
  assert.equal(remote.type, 'streamable-http');
  assert.match(remote.url, /^https:\/\/[^/]+\/mcp$/);
});

test('server.json: the Authorization header is optional (OAuth clients sign in instead) and secret', () => {
  const headers = manifest.remotes[0].headers || [];
  const auth = headers.find((h) => h.name === 'Authorization');
  assert.ok(auth, 'the header is still described for clients that send one');
  assert.equal(auth.isRequired, false);
  assert.equal(auth.isSecret, true);
  assert.match(auth.description, /OAuth/);
});
