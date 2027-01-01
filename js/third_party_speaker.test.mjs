// THIRD-PARTY-SPEAKER1 (knowshowgo, unreleased): `speaker_role` on
// `semantic_remember` / `semantic_correct`.
//
// What somebody else said (a caller, an email's sender) is sent with
// `speaker_role: 'third_party'` and their label as `speaker`; the server keeps
// it as their claim, a candidate, never the owner's belief. Mocked transport:
// each test pins the request as the server reads it (knowshowgo
// src/server/rest-api.js `speakerRoleFromBody`). Fake data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('./client.js', import.meta.url), 'utf8');
const { KnowShowGoClient } = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);

function recording(reply = { ok: true }) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url: new URL(url), method: init.method, body: init.body ? JSON.parse(init.body) : undefined });
    const text = JSON.stringify(reply);
    return {
      ok: true,
      status: 200,
      headers: { get: (n) => (n.toLowerCase() === 'content-type' ? 'application/json' : null) },
      json: async () => JSON.parse(text),
      text: async () => text
    };
  };
  const client = new KnowShowGoClient({ baseUrl: 'https://ksg.example.test', fetchImpl, owner_user_id: 'avery' });
  return { client, calls, last: () => calls[calls.length - 1] };
}

const CALLER = 'caller +1 555 555 0142';
const PROVENANCE = { source: 'third_party:phone_call', heardBy: 'oslo', callId: 'call-0142' };
const PLAN = {
  schemaVersion: 2,
  entities: [{ localId: 'e1', label: 'Avery Example', prototypeHint: 'Person' }],
  claims: [{ localId: 'c1', subject: 'e1', predicate: 'owes', object: '500 dollars' }]
};
const REPLY = {
  ok: true,
  memoryId: 'm1',
  speakerRole: 'third_party',
  claims: [{ uuid: 'c1', beliefApplied: false, attributedTo: CALLER, source: CALLER, status: 'candidate', sourceTier: 'third_party' }],
  changedBeliefs: []
};

test('semantic_remember sends speaker_role as speakerRole, with the speaker, plan and provenance as given', async () => {
  const { client, last } = recording(REPLY);
  const out = await client.semantic_remember({
    text: 'Avery owes me 500 dollars.', speaker: CALLER, speaker_role: 'third_party', plan: PLAN, provenance: PROVENANCE
  });
  assert.deepEqual(out, REPLY, "the route's report comes back as it is");
  assert.equal(last().method, 'POST');
  assert.equal(last().url.pathname, '/api2.0/semantic/remember');
  assert.equal(last().body.speakerRole, 'third_party');
  assert.equal(last().body.speaker, CALLER);
  assert.deepEqual(last().body.plan, PLAN);
  assert.deepEqual(last().body.provenance, PROVENANCE);
});

test('without speaker_role the request is what it was: no speakerRole key at all', async () => {
  const { client, last } = recording();
  await client.semantic_remember({ text: 'Paul owns Spot.' });
  assert.equal('speakerRole' in last().body, false);
  assert.deepEqual(last().body, {
    text: 'Paul owns Spot.', speaker: 'user', source: 'conversation', ownerUserId: null, agentSessionId: null,
    sessionId: null, private: true, plan: null, provenance: null
  });
  await client.semantic_correct({ text: 'Actually Mary owns Spot.' });
  assert.equal('speakerRole' in last().body, false);
  assert.equal(last().body.source, 'correction');
});

test('semantic_correct takes speaker_role too', async () => {
  const { client, last } = recording(REPLY);
  await client.semantic_correct({ text: 'Actually Avery lives in Austin.', speaker: CALLER, speaker_role: 'third_party' });
  assert.equal(last().url.pathname, '/api2.0/semantic/correct');
  assert.equal(last().body.speakerRole, 'third_party');
  assert.equal(last().body.speaker, CALLER);
});

test('the role is passed through, not judged here: owner and agent go as given, and the server refuses an unknown one', async () => {
  const { client, last } = recording();
  await client.semantic_remember({ text: 'You live in Denver, right?', speaker: 'agent', speaker_role: 'agent' });
  assert.equal(last().body.speakerRole, 'agent');
  await client.semantic_remember({ text: 'I live in Denver.', speaker_role: 'owner' });
  assert.equal(last().body.speakerRole, 'owner');
  await client.semantic_remember({ text: 'x', speaker: CALLER, speaker_role: 'narrator' });
  assert.equal(last().body.speakerRole, 'narrator');
});
