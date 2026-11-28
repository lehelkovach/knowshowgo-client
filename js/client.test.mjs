import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

async function loadClientModule() {
  const sourcePath = new URL('./client.js', import.meta.url);
  const source = await readFile(sourcePath, 'utf8');
  const moduleUrl = `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
  return import(moduleUrl);
}

async function loadClientClass() {
  const mod = await loadClientModule();
  return mod.KnowShowGoClient;
}

function makeJsonResponse(payload, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get(name) {
        return name.toLowerCase() === 'content-type' ? 'application/json' : null;
      }
    },
    async json() {
      return payload;
    },
    async text() {
      return JSON.stringify(payload);
    }
  };
}

test('create_assertion maps payload fields to assertion endpoint', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ id: 'assertion-1' });
  };

  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });
  const result = await client.create_assertion({
    subject: 's1',
    predicate: 'status',
    obj: 'approved',
    vote_score: 2.5,
    prev_assertion_id: 'prev-1'
  });

  assert.equal(result.id, 'assertion-1');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://example.test/api/assertions');
  assert.equal(calls[0].options.method, 'POST');
  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.object, 'approved');
  assert.equal(body.voteScore, 2.5);
  assert.equal(body.prevAssertionId, 'prev-1');
});

test('get_assertions encodes query filters and unwraps assertions array', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ assertions: [{ id: 'a1' }] });
  };

  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });
  const assertions = await client.get_assertions({ subject: 'entity-1', obj: 'approved' });

  assert.equal(assertions[0].id, 'a1');
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /\/api\/assertions\?/);
  assert.match(calls[0].url, /subject=entity-1/);
  assert.match(calls[0].url, /object=approved/);
  assert.equal(calls[0].options.method, 'GET');
});

test('vote_assertion returns nested assertion payload', async () => {
  const fetchMock = async () => makeJsonResponse({ assertion: { id: 'a1', voteScore: 4 } });
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });

  const assertion = await client.vote_assertion('a1', { delta: 3 });
  assert.equal(assertion.id, 'a1');
  assert.equal(assertion.voteScore, 4);
});

test('reinforce_assertion and get_beliefs hit belief endpoints', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    if (String(url).includes('/beliefs')) {
      return makeJsonResponse({
        subject: 'person:Bob',
        beliefs: { health: { value: 'has cancer', disagreeing: true, speakers: ['Alice', 'Tracy'] } },
        snapshot: { health: 'has cancer' }
      });
    }
    return makeJsonResponse({ ok: true, reinforced: true, assertion: { uuid: 'a1', voteScore: 10 } });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });

  const r = await client.reinforce_assertion({
    subject: 'person:Bob',
    predicate: 'health',
    obj: 'has cancer',
    speaker: 'Tracy'
  });
  assert.equal(r.reinforced, true);
  assert.match(calls[0].url, /\/api\/assertions\/reinforce$/);
  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.speaker, 'Tracy');

  const beliefs = await client.get_beliefs('person:Bob', { predicate: 'health' });
  assert.equal(beliefs.snapshot.health, 'has cancer');
  assert.match(calls[1].url, /\/api\/entities\/person%3ABob\/beliefs/);
});

test('contradict_assertion and retract_assertion post correctly', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ ok: true });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });
  await client.contradict_assertion({
    subject: 'person:Bob',
    predicate: 'health',
    obj: 'very healthy',
    speaker: 'Dan',
    truth: 0.9
  });
  assert.match(calls[0].url, /\/api\/assertions\/contradict$/);
  await client.retract_assertion('a9', { speaker: 'Alice', reason: 'wrong' });
  assert.match(calls[1].url, /\/api\/assertions\/a9\/retract$/);
});

test('contradict_assertion and reinforce_assertion omit optional fields they were not given', async () => {
  // The server validates `truth` as a number in [0, 1]. Sending `truth: null`
  // for a caller that simply did not pass one made every such call a 500
  // ("truth must be a number between 0 and 1") against a live server, while
  // the mocked tests stayed green because they always passed a truth.
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ ok: true });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });

  await client.contradict_assertion({ subject: 'Ada', predicate: 'born_in', obj: '1816', speaker: 'forum' });
  const contradict = JSON.parse(calls[0].options.body);
  assert.deepEqual(contradict, { subject: 'Ada', predicate: 'born_in', object: '1816', speaker: 'forum', source: 'user' });
  assert.equal('truth' in contradict, false);
  assert.equal('againstAssertionId' in contradict, false);

  await client.reinforce_assertion({ subject: 'Ada', predicate: 'born_in', obj: '1815' });
  const reinforce = JSON.parse(calls[1].options.body);
  assert.deepEqual(reinforce, { subject: 'Ada', predicate: 'born_in', object: '1815', source: 'user' });

  // A truth that IS given still goes through, including 0.
  await client.contradict_assertion({ subject: 'Ada', predicate: 'born_in', obj: '1816', truth: 0 });
  assert.equal(JSON.parse(calls[2].options.body).truth, 0);
});

test('assertion writes send securityClass only when asked (security_class or its alias scope)', async () => {
  // The server (POST /api/assertions, /reinforce, /contradict) stores a claim
  // as the caller's private row when the body says securityClass: 'private';
  // a body without the key is a public row, byte-for-byte as before. The
  // client therefore adds the key only when a caller gave a value, and passes
  // that value through as typed: the server validates it, not the client.
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ ok: true });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });
  const body = (i) => JSON.parse(calls[i].options.body);
  const claim = { subject: 'ns:owner-a-example:person:user', predicate: 'health_note', obj: 'allergic to fake-ingredient-zz9' };

  // Not given: no key, and the rest of the body is exactly what it was.
  await client.create_assertion(claim);
  assert.deepEqual(body(0), {
    subject: claim.subject, predicate: claim.predicate, object: claim.obj, truth: 1, source: 'user',
    strength: null, voteScore: null, sourceRel: null, status: null, prevAssertionId: null, provenance: null
  });
  assert.equal('securityClass' in body(0), false);
  assert.equal('scope' in body(0), false);
  await client.reinforce_assertion(claim);
  assert.equal('securityClass' in body(1), false);
  await client.contradict_assertion(claim);
  assert.equal('securityClass' in body(2), false);

  // Given: carried as securityClass on all three writes.
  await client.create_assertion({ ...claim, security_class: 'private' });
  assert.equal(body(3).securityClass, 'private');
  assert.equal('scope' in body(3), false);
  await client.reinforce_assertion({ ...claim, speaker: 'owner-a-example', security_class: 'private' });
  assert.equal(body(4).securityClass, 'private');
  await client.contradict_assertion({ ...claim, obj: 'no known allergies', security_class: 'private' });
  assert.equal(body(5).securityClass, 'private');

  // `scope` is an alias; `security_class` wins when both are given.
  await client.create_assertion({ ...claim, scope: 'private' });
  assert.equal(body(6).securityClass, 'private');
  assert.equal('scope' in body(6), false);
  await client.create_assertion({ ...claim, security_class: 'public', scope: 'private' });
  assert.equal(body(7).securityClass, 'public');

  // An explicit public, and an invalid value, both go through untouched.
  await client.reinforce_assertion({ ...claim, security_class: 'public' });
  assert.equal(body(8).securityClass, 'public');
  await client.create_assertion({ ...claim, security_class: 'secret' });
  assert.equal(body(9).securityClass, 'secret');
  // null is "not given", as for every other optional field.
  await client.create_assertion({ ...claim, security_class: null, scope: null });
  assert.equal('securityClass' in body(10), false);
});

test('store_facts_bulk normalizes tuple-style and object-style facts', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ stored: 2 });
  };

  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });
  await client.store_facts_bulk([
    ['Bell', 'invented', 'telephone'],
    { subject: 'Curie', predicate: 'researched', obj: 'radioactivity' }
  ]);

  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.facts.length, 2);
  assert.deepEqual(body.facts[0], { subject: 'Bell', predicate: 'invented', object: 'telephone' });
  assert.deepEqual(body.facts[1], {
    subject: 'Curie',
    predicate: 'researched',
    object: 'radioactivity'
  });
});

// ===== Topics =====
test('create_topic posts label/phrase to topics endpoint', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ ok: true, created: true, topic: { uuid: 'topic-1' } });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });

  const result = await client.create_topic({ label: 'Invoices', summary: 'Money docs', aliases: ['#[invoice]'] });
  assert.equal(result.created, true);
  assert.equal(calls[0].url, 'https://example.test/api2.0/topics');
  assert.equal(calls[0].options.method, 'POST');
  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.label, 'Invoices');
  assert.equal(body.summary, 'Money docs');
  assert.deepEqual(body.aliases, ['#[invoice]']);
  assert.equal('language' in body, false);
});

test('get_topic unwraps nested topic payload', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ ok: true, topic: { uuid: 'topic-1', name: 'Invoices' } });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });

  const topic = await client.get_topic('topic-1');
  assert.equal(topic.uuid, 'topic-1');
  assert.equal(calls[0].url, 'https://example.test/api2.0/topics/topic-1');
  assert.equal(calls[0].options.method, 'GET');
});

test('resolve_topic_tag maps top_k and create_if_missing to camelCase', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ ok: true, topics: [] });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });

  await client.resolve_topic_tag({ tag: '#[invoice]', top_k: 3, create_if_missing: true });
  assert.equal(calls[0].url, 'https://example.test/api2.0/topics/resolve-tag');
  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.tag, '#[invoice]');
  assert.equal(body.topK, 3);
  assert.equal(body.createIfMissing, true);
});

test('topicApiPrefix falls back to the legacy /api alias when requested', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ ok: true, created: true, topic: { uuid: 'topic-1' } });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({
    baseUrl: 'https://example.test',
    fetchImpl: fetchMock,
    topicApiPrefix: '/api'
  });

  await client.create_topic({ label: 'Invoices' });
  assert.equal(calls[0].url, 'https://example.test/api/topics');

  await client.get_topic('topic-1');
  assert.equal(calls[1].url, 'https://example.test/api/topics/topic-1');

  await client.resolve_topic_tag({ tag: '#[invoice]' });
  assert.equal(calls[2].url, 'https://example.test/api/topics/resolve-tag');
});

// ===== Object Categories =====
test('create_object_category maps parent fields to camelCase', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ ok: true, categoryPrototypeUuid: 'cat-1' });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });

  const result = await client.create_object_category({
    name: 'Person',
    parent_category_name: 'Thing',
    source: 'schema.org'
  });
  assert.equal(result.categoryPrototypeUuid, 'cat-1');
  assert.equal(calls[0].url, 'https://example.test/api/object-categories');
  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.name, 'Person');
  assert.equal(body.context, 'object-category');
  assert.equal(body.parentCategoryName, 'Thing');
  assert.equal(body.source, 'schema.org');
});

test('upsert_object_category maps category_lineage_key', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ ok: true, categoryPrototypeUuid: 'cat-2' });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });

  await client.upsert_object_category({ name: 'Person', category_lineage_key: 'category:person' });
  assert.equal(calls[0].url, 'https://example.test/api/object-categories/upsert');
  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.categoryLineageKey, 'category:person');
});

test('upsert_object_category maps prototype match contract fields', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ ok: true, categoryPrototypeUuid: 'proposition-1' });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });

  await client.upsert_object_category({
    name: 'Proposition',
    hard_constraints: ['has_semantic_expression'],
    soft_constraints: ['semantic_coherence'],
    min_score: 0.75,
    decision_policy: 'hard_gate_min_score'
  });
  const body = JSON.parse(calls[0].options.body);
  assert.deepEqual(body.hardConstraints, ['has_semantic_expression']);
  assert.deepEqual(body.softConstraints, ['semantic_coherence']);
  assert.equal(body.minScore, 0.75);
  assert.equal(body.decisionPolicy, 'hard_gate_min_score');
});

test('get_object_category targets the category uuid endpoint', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ ok: true, categoryPrototypeUuid: 'cat-3' });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });

  await client.get_object_category('cat-3');
  assert.equal(calls[0].url, 'https://example.test/api/object-categories/cat-3');
  assert.equal(calls[0].options.method, 'GET');
});

// ===== Objects =====
test('upsert_object maps snake_case fields to camelCase body', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ ok: true, objectUuid: 'obj-1' });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });

  const result = await client.upsert_object({
    title: 'David Bowie',
    category_prototype_uuid: 'cat-1',
    knowledge_kind: 'fact',
    owner_user_id: 'user-1',
    private: true
  });
  assert.equal(result.objectUuid, 'obj-1');
  assert.equal(calls[0].url, 'https://example.test/api/objects/upsert');
  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.title, 'David Bowie');
  assert.equal(body.categoryPrototypeUuid, 'cat-1');
  assert.equal(body.knowledgeKind, 'fact');
  assert.equal(body.ownerUserId, 'user-1');
  assert.equal(body.private, true);
});

test('get_object encodes scope query params', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ ok: true, objectUuid: 'obj-1' });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });

  await client.get_object('obj-1', { owner_user_id: 'user-1' });
  assert.match(calls[0].url, /\/api\/objects\/obj-1\?/);
  assert.match(calls[0].url, /ownerUserId=user-1/);
  assert.equal(calls[0].options.method, 'GET');
});

test('resolve_object maps lineage key and private flag', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ ok: true, selectedObjectUuid: 'obj-1' });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });

  await client.resolve_object({ object_lineage_key: 'obj:person:bowie', private: true, owner_user_id: 'user-1' });
  assert.equal(calls[0].url, 'https://example.test/api/objects/resolve');
  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.objectLineageKey, 'obj:person:bowie');
  assert.equal(body.private, true);
  assert.equal(body.ownerUserId, 'user-1');
  assert.equal('evidence' in body, false, 'no evidence key unless given');
});

test('resolve_object passes evidence through for a title tie (KG9a)', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ ok: true, selectedObjectUuid: 'lehel-a' });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });

  const result = await client.resolve_object({ title: 'Lehel Kovach', evidence: { has_pet: 'hermione-uuid' } });
  const body = JSON.parse(calls[0].options.body);
  assert.deepEqual(body.evidence, { has_pet: 'hermione-uuid' });
  assert.equal(body.title, 'Lehel Kovach');
  assert.equal(result.objectUuid, 'lehel-a');
});

test('generalize_object maps source and target fields', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ ok: true });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });

  await client.generalize_object({
    source_object_uuid: 'obj-1',
    target_category_name: 'Person',
    mode: 'schema_only',
    publish_assertion: true
  });
  assert.equal(calls[0].url, 'https://example.test/api/objects/generalize');
  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.sourceObjectUuid, 'obj-1');
  assert.equal(body.targetCategoryName, 'Person');
  assert.equal(body.mode, 'schema_only');
  assert.equal(body.publishAssertion, true);
  assert.equal(body.assertionPredicate, 'generalized_fact');
});

// ===== Procedures =====
test('list_procedures GETs /api/procedures and normalises the listing', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ ok: true, procedures: [{ uuid: 'p-1', title: 'Expense report', stepCount: 3 }], total: 7, truncated: true });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });

  const out = await client.list_procedures({ limit: 1 });
  assert.match(calls[0].url, /^https:\/\/example\.test\/api\/procedures\?/);
  assert.match(calls[0].url, /limit=1/);
  assert.equal(calls[0].options.method, 'GET');
  assert.deepEqual(out, { procedures: [{ uuid: 'p-1', title: 'Expense report', stepCount: 3 }], total: 7, truncated: true });
});

test('create_procedure maps extra_props to extraProps', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ procedure_uuid: 'proc-1', step_uuids: ['s1'] });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });

  const result = await client.create_procedure({
    title: 'Apply to job',
    steps: [{ title: 'Open form' }],
    dependencies: [[0, 0]],
    extra_props: { source: 'agent' }
  });
  assert.equal(result.procedure_uuid, 'proc-1');
  assert.equal(calls[0].url, 'https://example.test/api/procedures');
  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.title, 'Apply to job');
  assert.deepEqual(body.steps, [{ title: 'Open form' }]);
  assert.deepEqual(body.extraProps, { source: 'agent' });
});

test('get_procedure targets the procedure uuid endpoint', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ ok: true, steps: [] });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });

  await client.get_procedure('proc-1');
  assert.equal(calls[0].url, 'https://example.test/api/procedures/proc-1');
  assert.equal(calls[0].options.method, 'GET');
});

test('get_procedure passes source A/B query param', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ ok: true, loadPath: 'dagJson', steps: [] });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });

  await client.get_procedure('proc-1', { source: 'dagJson' });
  assert.equal(calls[0].url, 'https://example.test/api/procedures/proc-1?source=dagJson');
  assert.equal(calls[0].options.method, 'GET');
});

test('put_procedure_dag maps dag_json body', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ ok: true, dagJson: { version: 1, steps: [] } });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });

  await client.put_procedure_dag('proc-1', {
    dag_json: { version: 1, title: 'P', steps: [{ id: '0', title: 'A' }] },
    rematerialize: false
  });
  assert.equal(calls[0].url, 'https://example.test/api/procedures/proc-1/dag');
  assert.equal(calls[0].options.method, 'PUT');
  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.dagJson.title, 'P');
  assert.equal(body.rematerialize, false);
});

test('list_memory_roles hits /api2.0/memory/roles by default', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ ok: true, roles: [{ role: 'mandate' }] });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });
  const roles = await client.list_memory_roles();
  assert.equal(calls[0].url, 'https://example.test/api2.0/memory/roles');
  assert.equal(calls[0].options.method, 'GET');
  assert.equal(roles[0].role, 'mandate');
});

test('instantiate_memory maps role + upsert fields under /api2.0', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ ok: true, objectUuid: 'mem-1', claims: [] });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });
  await client.instantiate_memory({
    role: 'schedule',
    title: 'Sunday chores',
    properties: [{ propertyName: 'cron', value: '0 9 * * 0' }],
    private: true,
    owner_user_id: 'lehel'
  });
  assert.match(calls[0].url, /^https:\/\/example\.test\/api2\.0\/memory\/instantiate/);
  assert.equal(calls[0].options.method, 'POST');
  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.role, 'schedule');
  assert.equal(body.title, 'Sunday chores');
  assert.equal(body.private, true);
  assert.equal(body.ownerUserId, 'lehel');
  assert.equal(body.properties[0].propertyName, 'cron');
});

test('instantiate_memory honors memory_api_prefix=/api fallback', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ ok: true, objectUuid: 'mem-2' });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });
  await client.instantiate_memory({
    role: 'mandate',
    title: 'Pay rent',
    memory_api_prefix: '/api'
  });
  assert.equal(calls[0].url, 'https://example.test/api/memory/instantiate');
});

test('get_memory_object hits /api2.0/memory/:uuid', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ ok: true, objectUuid: 'mem-1', claims: [] });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({
    baseUrl: 'https://example.test',
    fetchImpl: fetchMock,
    defaultOwnerUserId: 'lehel'
  });
  await client.get_memory_object('mem-1');
  assert.match(calls[0].url, /https:\/\/example\.test\/api2\.0\/memory\/mem-1/);
  assert.equal(calls[0].options.method, 'GET');
});

test('add_procedure_step maps insertion anchors and omits undefined fields', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ ok: true, step_uuid: 'step-2' });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });

  await client.add_procedure_step('proc-1', {
    title: 'Accept terms',
    tool: 'browser.click',
    payload: { selector: '#accept' },
    after_step_uuid: 'step-open',
    before_step_uuid: 'step-submit'
  });
  assert.equal(calls[0].url, 'https://example.test/api/procedures/proc-1/steps');
  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.title, 'Accept terms');
  assert.equal(body.tool, 'browser.click');
  assert.deepEqual(body.payload, { selector: '#accept' });
  assert.equal(body.afterStepUuid, 'step-open');
  assert.equal(body.beforeStepUuid, 'step-submit');
  assert.equal('guard' in body, false);
  assert.equal('order' in body, false);
});

test('generalize_procedure posts title and mode', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ ok: true, generalized_procedure_uuid: 'proc-2' });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });

  const result = await client.generalize_procedure('proc-1', { title: 'Generic apply', mode: 'safe' });
  assert.equal(result.generalized_procedure_uuid, 'proc-2');
  assert.equal(calls[0].url, 'https://example.test/api/procedures/proc-1/generalize');
  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.title, 'Generic apply');
  assert.equal(body.mode, 'safe');
});

test('repair_procedure_selector maps selector fields to camelCase', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ ok: true, form_element_uuid: 'fe-2' });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });

  await client.repair_procedure_selector('proc-1', {
    step_uuid: 'step-1',
    form_element_uuid: 'fe-1',
    failed_selector: '#old',
    repaired_selector: '#new'
  });
  assert.equal(calls[0].url, 'https://example.test/api/procedures/proc-1/repair-selector');
  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.stepUuid, 'step-1');
  assert.equal(body.formElementUuid, 'fe-1');
  assert.equal(body.failedSelector, '#old');
  assert.equal(body.repairedSelector, '#new');
});

test('search_procedures unwraps results and maps top_k', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ results: [{ uuid: 'proc-1', status: 'verified', state: 'validated' }] });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });

  const results = await client.search_procedures('apply to job', { top_k: 3 });
  assert.equal(results[0].uuid, 'proc-1');
  assert.equal(calls[0].url, 'https://example.test/api/procedures/search');
  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.query, 'apply to job');
  assert.equal(body.topK, 3);
  // LIFECYCLE1 (was KSG-L1 'verified'): only trusted procedures unless the caller opts in.
  assert.equal(body.include, 'trusted');
  assert.equal(results[0].trusted, true);
});

test('search_procedures: include opts in to drafts, retired or all (KSG-L1)', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ results: [] });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });
  await client.search_procedures('apply to job', { include: 'all' });
  await client.search_procedures('apply to job', { include: ['drafts', 'retired'] });
  assert.equal(JSON.parse(calls[0].options.body).include, 'all');
  assert.equal(JSON.parse(calls[1].options.body).include, 'drafts,retired');
});

test('import_procedure_json maps form element category field', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ ok: true, procedure_uuid: 'proc-1' });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });

  await client.import_procedure_json({
    procedure: { title: 'Apply', steps: [{ id: 'a', title: 'Open' }] },
    form_element_category_prototype_uuid: 'fe-cat-1'
  });
  assert.equal(calls[0].url, 'https://example.test/api/procedures/import-json');
  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.procedure.title, 'Apply');
  assert.equal(body.formElementCategoryPrototypeUuid, 'fe-cat-1');
});

// ===== Concept Objects =====
test('suggest_concept_objects maps text/top_k/create flag', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ ok: true, candidates: [] });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });

  await client.suggest_concept_objects({ text: 'Bowie', top_k: 5, create_tag_if_missing: true });
  assert.equal(calls[0].url, 'https://example.test/api/concept-objects/suggest');
  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.text, 'Bowie');
  assert.equal(body.query, 'Bowie');
  assert.equal(body.topK, 5);
  assert.equal(body.createTagIfMissing, true);
});

test('search_concept_objects unwraps results and maps top_k', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ ok: true, results: [{ uuid: 'o1' }] });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });

  const results = await client.search_concept_objects({ query: 'Bowie', top_k: 3 });
  assert.equal(results[0].uuid, 'o1');
  assert.equal(calls[0].url, 'https://example.test/api/concept-objects/search');
  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.query, 'Bowie');
  assert.equal(body.topK, 3);
});

test('suggest_concept_object_prototypes maps category uuids and top_k', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ ok: true, selected: null, candidates: [] });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });

  await client.suggest_concept_object_prototypes({
    label: 'Person',
    properties: [{ name: 'name', type: 'string' }],
    category_prototype_uuids: ['cat-1'],
    top_k: 4
  });
  assert.equal(calls[0].url, 'https://example.test/api/concept-objects/suggest-prototypes');
  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.label, 'Person');
  assert.deepEqual(body.categoryPrototypeUuids, ['cat-1']);
  assert.equal(body.topK, 4);
});

// ===== Composites =====
test('create_composite maps category and components', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ ok: true, composite: { object: { uuid: 'comp-1' } } });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });

  await client.create_composite({
    category_prototype_uuid: 'cat-1',
    title: 'Band',
    components: [{ categoryPrototypeUuid: 'cat-1', title: 'Member' }]
  });
  assert.equal(calls[0].url, 'https://example.test/api/composites');
  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.categoryPrototypeUuid, 'cat-1');
  assert.equal(body.title, 'Band');
  assert.equal(body.components.length, 1);
});

test('get_composite targets composite uuid endpoint', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ ok: true, components: [] });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });

  await client.get_composite('comp-1');
  assert.equal(calls[0].url, 'https://example.test/api/composites/comp-1');
  assert.equal(calls[0].options.method, 'GET');
});

test('update_composite_component builds nested component update URL', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ ok: true, previous_component_uuid: 'cmp-1' });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });

  await client.update_composite_component('comp-1', 'cmp-1', { title: 'Member v2' });
  assert.equal(calls[0].url, 'https://example.test/api/composites/comp-1/components/cmp-1/update');
  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.title, 'Member v2');
});

// ===== Logic / Syllogisms =====
test('create_syllogism posts premises and conclusion', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ ok: true, syllogism_uuid: 'syl-1' });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });

  const result = await client.create_syllogism({
    title: 'Mortality',
    premises: [{ text: 'All men are mortal' }],
    conclusion: { text: 'Socrates is mortal' }
  });
  assert.equal(result.syllogism_uuid, 'syl-1');
  assert.equal(calls[0].url, 'https://example.test/api/logic/syllogisms');
  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.premises.length, 1);
  assert.deepEqual(body.conclusion, { text: 'Socrates is mortal' });
});

test('get_syllogism targets syllogism uuid endpoint', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ ok: true, steps: [] });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });

  await client.get_syllogism('syl-1');
  assert.equal(calls[0].url, 'https://example.test/api/logic/syllogisms/syl-1');
  assert.equal(calls[0].options.method, 'GET');
});

// ===== Market =====
test('register_market_match maps actor_id and object_uuid', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ ok: true, intent_uuid: 'intent-1' });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });

  await client.register_market_match({ kind: 'offer', actor_id: 'actor-1', object_uuid: 'obj-1', tags: ['#[guitar]'] });
  assert.equal(calls[0].url, 'https://example.test/api/market/matches/register');
  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.kind, 'offer');
  assert.equal(body.actorId, 'actor-1');
  assert.equal(body.objectUuid, 'obj-1');
});

test('search_market_matches unwraps matches array', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ ok: true, matches: [{ score: 2 }] });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });

  const matches = await client.search_market_matches({ kind: 'offer', tags: ['#[guitar]'] });
  assert.equal(matches[0].score, 2);
  assert.equal(calls[0].url, 'https://example.test/api/market/matches/search');
});

// ===== Channels =====
test('subscribe_channel maps channel_tag and actor_id', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ ok: true, subscription_uuid: 'sub-1' });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });

  await client.subscribe_channel({ channel_tag: '#[news]', actor_id: 'actor-1' });
  assert.equal(calls[0].url, 'https://example.test/api/channels/subscribe');
  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.channelTag, '#[news]');
  assert.equal(body.actorId, 'actor-1');
});

test('post_channel_message maps message fields', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ ok: true, message_uuid: 'msg-1' });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });

  await client.post_channel_message({ channel_tag: '#[news]', actor_id: 'actor-2', message: 'hi', tags: ['#[t]'] });
  assert.equal(calls[0].url, 'https://example.test/api/channels/messages');
  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.channelTag, '#[news]');
  assert.equal(body.actorId, 'actor-2');
  assert.equal(body.message, 'hi');
});

test('get_channel_feed passes actorId param and unwraps items', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ ok: true, items: [{ uuid: 'm1' }] });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });

  const items = await client.get_channel_feed('actor-1');
  assert.equal(items[0].uuid, 'm1');
  assert.match(calls[0].url, /\/api\/channels\/feed\?/);
  assert.match(calls[0].url, /actorId=actor-1/);
  assert.equal(calls[0].options.method, 'GET');
});

// ===== Events =====
test('create_repeating_event maps category and title', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ ok: true, event_uuid: 'evt-1' });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });

  const result = await client.create_repeating_event({ category_prototype_uuid: 'cat-1', title: 'Standup', tags: ['#[standup]'] });
  assert.equal(result.event_uuid, 'evt-1');
  assert.equal(calls[0].url, 'https://example.test/api/events/repeating');
  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.categoryPrototypeUuid, 'cat-1');
  assert.equal(body.title, 'Standup');
});

// ===== Ratings =====
test('rate_entity maps actor_id/value/metric to rating endpoint', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ ok: true, rating: { id: 'a1' } });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });

  await client.rate_entity('obj-1', { actor_id: 'actor-1', value: 4, metric: 'quality' });
  assert.equal(calls[0].url, 'https://example.test/api/ratings/obj-1');
  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.actorId, 'actor-1');
  assert.equal(body.value, 4);
  assert.equal(body.metric, 'quality');
  assert.equal(body.scale, 5);
});

test('get_ratings targets ratings uuid endpoint', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ ok: true, summary: {}, evidence: [] });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });

  await client.get_ratings('obj-1');
  assert.equal(calls[0].url, 'https://example.test/api/ratings/obj-1');
  assert.equal(calls[0].options.method, 'GET');
});

test('generalize_from_exemplar maps snake_case to camelCase payload', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ prototypeUuid: 'p1', created: true, exemplarCount: 1, typicality: 1 });
  };
  const ClientClass = await loadClientClass(); // pragma: allowlist secret
  const client = new ClientClass({ baseUrl: 'https://example.test', fetchImpl: fetchMock });

  const out = await client.generalize_from_exemplar({
    text: 'login username password submit',
    label: 'Login Form',
    threshold: 0.8,
    create_if_no_match: true
  });
  assert.equal(out.prototypeUuid, 'p1');
  assert.equal(calls[0].url, 'https://example.test/api2.0/prototypes/generalize');
  assert.equal(calls[0].options.method, 'POST');
  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.text, 'login username password submit');
  assert.equal(body.label, 'Login Form');
  assert.equal(body.threshold, 0.8);
  assert.equal(body.createIfNoMatch, true);
});

test('a client vector generalizes and matches within its own embedding space', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return url.endsWith('/generalize')
      ? makeJsonResponse({ prototypeUuid: 'v1', created: true, exemplarCount: 1, embeddingSpaceId: 'yolov8n_embed_l21_160_v1' })
      : makeJsonResponse({ matches: [{ uuid: 'v1', name: 'mug', score: 0.97, embeddingSpaceId: 'yolov8n_embed_l21_160_v1' }] });
  };
  const ClientClass = await loadClientClass(); // pragma: allowlist secret
  const client = new ClientClass({ baseUrl: 'https://example.test', fetchImpl: fetchMock });

  const out = await client.generalize_from_exemplar({
    embedding: new Float32Array([0, 1, 0]), embedding_space_id: 'yolov8n_embed_l21_160_v1', label: 'mug'
  });
  assert.equal(out.embeddingSpaceId, 'yolov8n_embed_l21_160_v1');
  const g = JSON.parse(calls[0].options.body);
  assert.deepEqual(g.embedding, [0, 1, 0]);
  assert.equal(g.embeddingSpaceId, 'yolov8n_embed_l21_160_v1');
  assert.equal(g.text, null);

  const matches = await client.match_prototypes({
    embedding: [0, 1, 0], embedding_space_id: 'yolov8n_embed_l21_160_v1', top_k: 2
  });
  assert.equal(matches[0].uuid, 'v1');
  const m = JSON.parse(calls[1].options.body);
  assert.equal(m.embeddingSpaceId, 'yolov8n_embed_l21_160_v1');
  assert.deepEqual(m.embedding, [0, 1, 0]);
});

test('match_prototypes posts query and unwraps matches array', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ matches: [{ uuid: 'p1', name: 'Login Form', score: 0.92 }] });
  };
  const ClientClass = await loadClientClass(); // pragma: allowlist secret
  const client = new ClientClass({ baseUrl: 'https://example.test', fetchImpl: fetchMock });

  const matches = await client.match_prototypes({ text: 'email password submit', top_k: 3 });
  assert.equal(matches[0].name, 'Login Form');
  assert.equal(calls[0].url, 'https://example.test/api2.0/prototypes/match');
  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.topK, 3);
  assert.equal(body.space, undefined);
  // A text call does not name a space: the body of legacy callers is unchanged.
  assert.equal('embeddingSpaceId' in body, false);
});

test('search_property_definitions answers which field a label names', async () => {
  const fetchMock = async () => makeJsonResponse({
    results: [
      // A value node and a prototype must not be mistaken for field definitions.
      { uuid: 'v1', similarity: 0.91, props: { isObjectPropertyValue: true, name: 'number:4766' } },
      { uuid: 'd1', similarity: 0.78, props: { isObjectPropertyDefinition: true, propertyName: 'name_on_card', valueType: 'string' } },
      { uuid: 'd2', similarity: 0.66, props: { isObjectPropertyDefinition: true, propertyName: 'number', valueType: 'string' } },
      // Same property from another category collapses to one entry.
      { uuid: 'd3', similarity: 0.51, props: { isObjectPropertyDefinition: true, propertyName: 'number', valueType: 'string' } }
    ]
  });
  const ClientClass = await loadClientClass(); // pragma: allowlist secret
  const client = new ClientClass({ baseUrl: 'https://example.test', fetchImpl: fetchMock });

  const defs = await client.search_property_definitions('Cardholder name');
  assert.deepEqual(defs.map((d) => d.property), ['name_on_card', 'number']);
  assert.equal(defs[0].valueType, 'string');
  assert.equal(defs[0].score, 0.78);
});

test('prototypeApiPrefix falls back to the legacy /api alias when requested', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ matches: [] });
  };
  const ClientClass = await loadClientClass(); // pragma: allowlist secret
  const client = new ClientClass({ baseUrl: 'https://example.test', fetchImpl: fetchMock, prototypeApiPrefix: '/api' });

  await client.match_prototypes({ text: 'username password submit' });
  assert.equal(calls[0].url, 'https://example.test/api/prototypes/match');
});

test('search_prototypes posts label query and unwraps prototypes array', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ prototypes: [{ uuid: 'p1', name: 'Person' }] });
  };
  const ClientClass = await loadClientClass(); // pragma: allowlist secret
  const client = new ClientClass({ baseUrl: 'https://example.test', fetchImpl: fetchMock });

  const protos = await client.search_prototypes({ query: 'Pers', top_k: 5 });
  assert.equal(protos[0].name, 'Person');
  assert.equal(calls[0].url, 'https://example.test/api2.0/prototypes/search');
  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.query, 'Pers');
  assert.equal(body.topK, 5);
});

test('attach_exemplar targets prototype exemplars endpoint', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ prototypeUuid: 'p1', exemplarCount: 2, typicality: 0.9 });
  };
  const ClientClass = await loadClientClass(); // pragma: allowlist secret
  const client = new ClientClass({ baseUrl: 'https://example.test', fetchImpl: fetchMock });

  await client.attach_exemplar('p1', 'c2');
  assert.equal(calls[0].url, 'https://example.test/api2.0/prototypes/p1/exemplars');
  assert.equal(calls[0].options.method, 'POST');
  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.conceptUuid, 'c2');
});

test('evaluatePrototypeMatch is distinct from centroid prototypes/match', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ decision: 'unresolved', hardPass: false });
  };
  const ClientClass = await loadClientClass();
  const client = new ClientClass({ baseUrl: 'https://example.test', fetchImpl: fetchMock });
  await client.evaluatePrototypeMatch({
    objectRevisionUuid: 'o-god',
    prototypeRevisionUuid: 'prop-1'
  });
  await client.evaluate_prototype_match({
    object_revision_uuid: 'o-god',
    prototype_revision_uuid: 'prop-1'
  });
  assert.equal(calls.length, 2);
  assert.ok(calls.every((c) => c.url.endsWith('/api2.0/prototype-matches/evaluate')));
  assert.ok(calls.every((c) => !c.url.includes('/prototypes/match')));
});

test('evaluatePrototypeMatch posts exact revision UUIDs', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({
      objectRevisionUuid: 'object-2',
      prototypeRevisionUuid: 'prototype-1',
      contextRevisionUuid: 'context-3',
      decision: 'match'
    });
  };
  const ClientClass = await loadClientClass(); // pragma: allowlist secret
  const client = new ClientClass({ baseUrl: 'https://example.test', fetchImpl: fetchMock });

  const result = await client.evaluatePrototypeMatch({
    objectRevisionUuid: 'object-2',
    prototypeRevisionUuid: 'prototype-1',
    contextRevisionUuid: 'context-3'
  });
  assert.equal(result.decision, 'match');
  assert.equal(calls[0].url, 'https://example.test/api2.0/prototype-matches/evaluate');
  const body = JSON.parse(calls[0].options.body);
  assert.deepEqual(body, {
    objectRevisionUuid: 'object-2',
    prototypeRevisionUuid: 'prototype-1',
    contextRevisionUuid: 'context-3'
  });
});

test('evaluatePrototypeMatchList posts a list request, not WTA', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({
      ok: true,
      policy: 'list',
      wta: false,
      matches: [{ decision: 'match' }, { decision: 'no_match' }]
    });
  };
  const ClientClass = await loadClientClass();
  const client = new ClientClass({ baseUrl: 'https://example.test', fetchImpl: fetchMock });
  const result = await client.evaluatePrototypeMatchList({
    objectRevisionUuid: 'obj-1',
    prototypeRevisionUuids: ['p-a', 'p-b']
  });
  await client.evaluate_prototype_match_list({
    object_revision_uuid: 'obj-1',
    prototype_revision_uuids: ['p-a', 'p-b']
  });
  assert.equal(result.wta, false);
  assert.equal(result.policy, 'list');
  assert.equal(calls.length, 2);
  assert.ok(calls.every((c) => c.url.endsWith('/api2.0/prototype-matches/list')));
  assert.ok(calls.every((c) => !c.url.includes('/prototype-matches/evaluate')));
});

test('cast_object posts an explicit cast and keeps evaluate unchanged', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ ok: true, wta: false, objectUuid: 'cast-1' });
  };
  const ClientClass = await loadClientClass();
  const client = new ClientClass({ baseUrl: 'https://example.test', fetchImpl: fetchMock });
  const result = await client.cast_object({
    objectRevisionUuid: 'obj-1',
    prototypeRevisionUuid: 'proto-claim',
    requireMatch: true
  });
  assert.equal(result.objectUuid, 'cast-1');
  assert.equal(calls[0].url, 'https://example.test/api2.0/prototype-matches/cast');
  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.requireMatch, true);
  assert.equal(body.objectRevisionUuid, 'obj-1');
});

test('evaluateLogicInference posts premise and conclusion revision UUIDs', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ decision: 'valid', rule: 'universal_modus_ponens' });
  };
  const ClientClass = await loadClientClass();
  const client = new ClientClass({ baseUrl: 'https://example.test', fetchImpl: fetchMock });
  const result = await client.evaluateLogicInference({
    premiseRevisionUuids: ['p1', 'p2'],
    conclusionRevisionUuid: 'p3'
  });
  await client.evaluate_logic_inference({
    argument_revision_uuid: 'arg-1'
  });
  assert.equal(result.decision, 'valid');
  assert.equal(calls[0].url, 'https://example.test/api2.0/logic-ir/infer');
  assert.deepEqual(JSON.parse(calls[0].options.body), {
    premiseRevisionUuids: ['p1', 'p2'],
    conclusionRevisionUuid: 'p3',
    argumentRevisionUuid: null
  });
  assert.equal(calls[1].url, 'https://example.test/api2.0/logic-ir/infer');
  assert.equal(JSON.parse(calls[1].options.body).argumentRevisionUuid, 'arg-1');
});

test('evaluateLogicInference sends record only when asked, and derivation endpoints walk it back', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    if (url.includes('/logic-ir/derivations?')) {
      return makeJsonResponse({ ok: true, derivations: [{ derivation: { uuid: 'd-1' } }] });
    }
    if (url.includes('/logic-ir/derivations/')) {
      return makeJsonResponse({ ok: true, derivation: { uuid: 'd-1' }, rule: { name: 'modus_ponens' }, premises: [], conclusion: { uuid: 'p3' } });
    }
    if (url.endsWith('/logic-ir/evaluate')) {
      return makeJsonResponse({ ok: true, truth: 'true', derivation: { ok: true, derivationUuid: 'd-1' } });
    }
    return makeJsonResponse({ decision: 'valid', derivation: { ok: true, created: true, derivationUuid: 'd-1' } });
  };
  const ClientClass = await loadClientClass();
  const client = new ClientClass({ baseUrl: 'https://example.test', fetchImpl: fetchMock });

  const recorded = await client.evaluateLogicInference({
    premiseRevisionUuids: ['p1', 'p2'],
    conclusionRevisionUuid: 'p3',
    record: true
  });
  assert.equal(recorded.derivation.derivationUuid, 'd-1');
  assert.equal(JSON.parse(calls[0].options.body).record, true);

  await client.evaluate_logic_inference({ premise_revision_uuids: ['p1'], conclusion_revision_uuid: 'p1' });
  assert.equal('record' in JSON.parse(calls[1].options.body), false, 'record is omitted unless true');

  const evaluated = await client.evaluateLogicIr({
    ir: { kind: 'Predicate' },
    bindings: [],
    record: true
  });
  assert.equal(evaluated.truth, 'true');
  assert.equal(calls[2].url, 'https://example.test/api2.0/logic-ir/evaluate');
  assert.deepEqual(JSON.parse(calls[2].options.body), { ir: { kind: 'Predicate' }, bindings: [], record: true });

  await client.evaluate_logic_ir({ proposition_revision_uuid: 'prop-1' });
  assert.deepEqual(JSON.parse(calls[3].options.body), { propositionRevisionUuid: 'prop-1' });

  const explained = await client.explainDerivation('d-1');
  assert.equal(explained.rule.name, 'modus_ponens');
  assert.equal(calls[4].url, 'https://example.test/api2.0/logic-ir/derivations/d-1');
  assert.equal(calls[4].options.method, 'GET');

  const listed = await client.list_derivations({ conclusion_uuid: 'p3' });
  assert.equal(listed.length, 1);
  assert.ok(calls[5].url.startsWith('https://example.test/api2.0/logic-ir/derivations?'));
  assert.ok(calls[5].url.includes('conclusion=p3'));

  assert.throws(() => client.explainDerivation(''), /derivationUuid is required/);
  assert.throws(() => client.listDerivations({}), /conclusionUuid is required/);
});

test('connect validates release manifest channel', async () => {
  const fetchMock = async (url) => {
    if (url.endsWith('/api/release')) {
      return makeJsonResponse({
        channel: 'dev',
        release: 'v0.2.8-dev',
        surfaces: { clientContract: [{ method: 'GET', path: '/health' }] }
      });
    }
    return makeJsonResponse({ status: 'ok' });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });
  const manifest = await client.connect({ expected_channel: 'dev', expected_release: 'v0.2.8-dev' });
  assert.equal(manifest.channel, 'dev');
});

test('suggest_concept_objects adds suggestions alias from candidates', async () => {
  const fetchMock = async () => makeJsonResponse({ ok: true, candidates: [{ uuid: 'c1' }] });
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });
  const result = await client.suggest_concept_objects({ text: 'bike' });
  assert.deepEqual(result.suggestions, [{ uuid: 'c1' }]);
});

test('resolve_object adds objectUuid alias', async () => {
  const fetchMock = async () => makeJsonResponse({ ok: true, selectedObjectUuid: 'obj-9' });
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });
  const result = await client.resolve_object({ object_lineage_key: 'line-1' });
  assert.equal(result.objectUuid, 'obj-9');
});

test('resolve_tag delegates to resolve_topic_tag', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ topics: [] });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });
  await client.resolve_tag({ phrase: '#[test]' });
  assert.equal(calls[0].url, 'https://example.test/api2.0/topics/resolve-tag');
});

test('list_objects requests /api/objects with category+limit and unwraps objects', async () => {
  const calls = [];
  const fetchMock = async (url, options) => { calls.push({ url, options }); return makeJsonResponse({ objects: [{ uuid: 'o1', title: 'Acme', category: 'Organization' }] }); };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });
  const objs = await client.list_objects({ category: 'Organization', limit: 50 });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].options.method, 'GET');
  assert.match(calls[0].url, /\/api\/objects/);
  assert.ok(calls[0].url.includes('category=Organization'), 'category in query');
  assert.ok(calls[0].url.includes('limit=50'), 'limit in query');
  assert.equal(objs[0].title, 'Acme');
});

test('defaultOwnerUserId sends X-KSG-Owner and ownerUserId on list/search', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    if (String(url).includes('/concepts/search')) return makeJsonResponse({ results: [] });
    return makeJsonResponse({ objects: [] });
  };
  const ClientClass = await loadClientClass(); // pragma: allowlist secret
  const client = new ClientClass({
    baseUrl: 'https://example.test',
    fetchImpl: fetchMock,
    defaultOwnerUserId: 'alice',
  });
  await client.list_objects({ limit: 10 });
  assert.equal(calls[0].options.headers['x-ksg-owner'], 'alice');
  assert.ok(calls[0].url.includes('ownerUserId=alice'));
  await client.search_concepts('login', { top_k: 5 });
  assert.equal(calls[1].options.headers['x-ksg-owner'], 'alice');
  const body = JSON.parse(calls[1].options.body);
  assert.equal(body.ownerUserId, 'alice');
});

test('list_object_categories requests /api/object-categories and unwraps categories', async () => {
  const calls = [];
  const fetchMock = async (url, options) => { calls.push({ url, options }); return makeJsonResponse({ categories: [{ uuid: 'c1', name: 'Organization', objectCount: 3 }] }); };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });
  const cats = await client.list_object_categories();
  assert.equal(calls[0].options.method, 'GET');
  assert.match(calls[0].url, /\/api\/object-categories/);
  assert.equal(cats[0].name, 'Organization');
  assert.equal(cats[0].objectCount, 3);
});

test('resolveBaseUrl prefers explicit option, then env, then localhost', async () => {
  const mod = await import('./client.js');
  const saved = { api: process.env.KSG_API_URL, pub: process.env.KSG_PUBLIC_API_URL };
  try {
    delete process.env.KSG_API_URL;
    delete process.env.KSG_PUBLIC_API_URL;
    assert.equal(mod.resolveBaseUrl('https://explicit.test'), 'https://explicit.test');
    assert.equal(mod.resolveBaseUrl(), mod.LOCAL_API_BASE_URL);

    process.env.KSG_PUBLIC_API_URL = 'https://from-public-env.test';
    assert.equal(mod.resolveBaseUrl(), 'https://from-public-env.test');

    process.env.KSG_API_URL = 'https://from-env.test';
    assert.equal(mod.resolveBaseUrl(), 'https://from-env.test');
    assert.equal(mod.resolveBaseUrl('https://explicit.test'), 'https://explicit.test');
  } finally {
    if (saved.api === undefined) delete process.env.KSG_API_URL;
    else process.env.KSG_API_URL = saved.api;
    if (saved.pub === undefined) delete process.env.KSG_PUBLIC_API_URL;
    else process.env.KSG_PUBLIC_API_URL = saved.pub;
  }
});

test('publicApi() targets the canonical hosted API host', async () => {
  const mod = await import('./client.js');
  const client = mod.KnowShowGoClient.publicApi({ fetchImpl: async () => makeJsonResponse({}) });
  assert.equal(client.baseUrl, 'https://api.knowshowgo.com');
  assert.equal(mod.PUBLIC_API_BASE_URL, 'https://api.knowshowgo.com');
});

test('client uses KSG_API_URL when no baseUrl is passed', async () => {
  const saved = process.env.KSG_API_URL;
  process.env.KSG_API_URL = 'https://env-host.test/';
  try {
    const { KnowShowGoClient } = await import('./client.js');
    const client = new KnowShowGoClient({ fetchImpl: async () => makeJsonResponse({}) });
    assert.equal(client.baseUrl, 'https://env-host.test');
  } finally {
    if (saved === undefined) delete process.env.KSG_API_URL;
    else process.env.KSG_API_URL = saved;
  }
});

test('connect adopts the advertised public base URL when asked', async () => {
  const calls = [];
  const fetchMock = async (url) => {
    calls.push(String(url));
    if (String(url).endsWith('/api/release')) {
      return makeJsonResponse({
        channel: 'dev',
        release: 'v0.2.8-dev',
        api: {
          publicBaseUrl: 'https://api.knowshowgo.com',
          prefixes: { stable: '/api', current: '/api2.0' }
        },
        surfaces: { clientContract: [{ method: 'GET', path: '/health' }] }
      });
    }
    return makeJsonResponse({ status: 'ok' });
  };
  const { KnowShowGoClient } = await import('./client.js');
  const client = new KnowShowGoClient({ baseUrl: 'http://127.0.0.1:3000', fetchImpl: fetchMock });

  await client.connect({ adopt_advertised_base_url: true });
  assert.equal(client.baseUrl, 'https://api.knowshowgo.com');
  assert.deepEqual(client.apiPrefixes, { stable: '/api', current: '/api2.0' });

  await client.health_check();
  assert.equal(calls.at(-1), 'https://api.knowshowgo.com/health');
});

test('connect leaves baseUrl alone by default', async () => {
  const fetchMock = async (url) =>
    String(url).endsWith('/api/release')
      ? makeJsonResponse({
          channel: 'dev',
          release: 'v0.2.8-dev',
          api: { publicBaseUrl: 'https://api.knowshowgo.com' },
          surfaces: { clientContract: [] }
        })
      : makeJsonResponse({ status: 'ok' });
  const { KnowShowGoClient } = await import('./client.js');
  const client = new KnowShowGoClient({ baseUrl: 'http://127.0.0.1:3000', fetchImpl: fetchMock });
  await client.connect();
  assert.equal(client.baseUrl, 'http://127.0.0.1:3000');
});

test('seed_social_layer posts to /api2.0/seed/social-layer by default', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ ok: true, report: { categories: [] } });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });
  await client.seed_social_layer();
  assert.equal(calls[0].url, 'https://example.test/api2.0/seed/social-layer');
  await client.seed_social_layer({ api_prefix: '/api' });
  assert.equal(calls[1].url, 'https://example.test/api/seed/social-layer');
});

test('seed_action_concepts posts to /api2.0/seed/action-concepts; dry_run sends dryRun only when asked; a refusal throws 409 with the report', async () => {
  const calls = [];
  let refuse = false;
  const fetchMock = async (url, options) => {
    calls.push({ url, options, body: JSON.parse(options.body) });
    if (refuse) {
      return makeJsonResponse({ ok: false, error: '2 active prototypes are named "Action"', code: 'ACT001', report: { refused: { code: 'ACT001' } } }, 409);
    }
    return makeJsonResponse({ ok: true, report: { dryRun: Boolean(JSON.parse(options.body).dryRun), writes: 0 } });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });
  await client.seed_action_concepts();
  assert.equal(calls[0].url, 'https://example.test/api2.0/seed/action-concepts');
  assert.equal(calls[0].options.method, 'POST');
  assert.deepEqual(calls[0].body, {});
  const dry = await client.seed_action_concepts({ dry_run: true });
  assert.deepEqual(calls[1].body, { dryRun: true });
  assert.equal(dry.report.dryRun, true);
  await client.seed_action_concepts({ dryRun: true, api_prefix: '/api' });
  assert.equal(calls[2].url, 'https://example.test/api/seed/action-concepts');
  assert.deepEqual(calls[2].body, { dryRun: true });
  // Only the literal true is a dry run.
  await client.seed_action_concepts({ dry_run: 'yes' });
  assert.deepEqual(calls[3].body, {});
  refuse = true;
  await assert.rejects(() => client.seed_action_concepts({ dry_run: true }), (err) => {
    assert.equal(err.status, 409);
    assert.equal(err.body.report.refused.code, 'ACT001');
    return true;
  });
});

test('seed_logic_ir_primitives posts to /api2.0/seed/logic-ir-primitives by default', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ ok: true, report: { categories: [] } });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });
  await client.seed_logic_ir_primitives();
  assert.equal(calls[0].url, 'https://example.test/api2.0/seed/logic-ir-primitives');
});

test('logic_ir_prototypes reads the seeded prototypes by name and never writes', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, method: options?.method });
    return makeJsonResponse({
      categories: [
        { uuid: 'u-concept', name: 'Concept', categoryLineageKey: 'category:logic-ir:concept', version: 3 },
        { uuid: 'u-proposition', name: 'Proposition', categoryLineageKey: 'category:logic-ir:proposition', version: 1 },
        { uuid: 'u-argument', name: 'Argument', categoryLineageKey: 'category:logic-ir:argument', version: 1 }
      ]
    });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });
  const protos = await client.logic_ir_prototypes();

  assert.deepEqual(protos, { Concept: 'u-concept', Proposition: 'u-proposition', Argument: 'u-argument' });
  assert.equal(calls.length, 1, 'one read');
  assert.equal(calls[0].url, 'https://example.test/api/object-categories');
  assert.equal(calls[0].method, 'GET', 'reading prototypes must not seed');
});

test('logic_ir_prototypes keys off the lineage key, so a caller category named Concept is not mistaken for the primitive', async () => {
  const fetchMock = async () =>
    makeJsonResponse({
      categories: [
        { uuid: 'u-primitive', name: 'Concept', categoryLineageKey: 'category:logic-ir:concept', version: 1 },
        { uuid: 'u-mine', name: 'Concept', categoryLineageKey: 'category:my-app:concept', version: 1 },
        { uuid: 'u-other', name: 'Invoice', categoryLineageKey: 'category:my-app:invoice', version: 1 }
      ]
    });
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });
  assert.deepEqual(await client.logic_ir_prototypes(), { Concept: 'u-primitive' });
});

test('logic_ir_prototypes names a prototype from its lineage key when the row carries no name, and is empty before seeding', async () => {
  const KnowShowGoClient = await loadClientClass();

  const unnamed = new KnowShowGoClient({
    baseUrl: 'https://example.test',
    fetchImpl: async () =>
      makeJsonResponse({ categories: [{ uuid: 'u-1', name: null, categoryLineageKey: 'category:logic-ir:derivation' }] })
  });
  assert.deepEqual(await unnamed.logic_ir_prototypes(), { Derivation: 'u-1' });

  const empty = new KnowShowGoClient({
    baseUrl: 'https://example.test',
    fetchImpl: async () => makeJsonResponse({ categories: [] })
  });
  assert.deepEqual(await empty.logic_ir_prototypes(), {}, 'nothing seeded yet is empty, not an error');
});

test('logicIrPrototypes is the camelCase alias of logic_ir_prototypes', async () => {
  const fetchMock = async () =>
    makeJsonResponse({ categories: [{ uuid: 'u-c', name: 'Claim', categoryLineageKey: 'category:logic-ir:claim' }] });
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });
  assert.deepEqual(await client.logicIrPrototypes(), await client.logic_ir_prototypes());
});

test('seed_procedure_run_primitives posts to /api2.0/seed/procedure-run-primitives by default', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ ok: true, report: { categories: [] } });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });
  await client.seed_procedure_run_primitives();
  assert.equal(calls[0].url, 'https://example.test/api2.0/seed/procedure-run-primitives');
  await client.seed_procedure_run_primitives({ api_prefix: '/api' });
  assert.equal(calls[1].url, 'https://example.test/api/seed/procedure-run-primitives');
});

test('get_object can request lazy prototypeMatches', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ ok: true, object: { uuid: 'obj-1' }, prototypeMatches: [] });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });
  await client.get_object('obj-1', {
    match_prototypes: true,
    prototype_revision_uuids: ['proto-a', 'proto-b']
  });
  assert.match(calls[0].url, /matchPrototypes=true/);
  assert.match(calls[0].url, /prototypeRevisionUuids=proto-a%2Cproto-b/);
});

test('get_object can request lazy Logic IR inference', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ ok: true, object: { uuid: 'arg-1' }, inference: { decision: 'valid' } });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });
  await client.get_object('arg-1', { infer: true });
  assert.match(calls[0].url, /infer=true/);
});

test('search_knowledge posts to /api2.0/knowledge/search with owner headers', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({
      ok: true,
      query: 'Acme',
      count: 1,
      results: [{ kind: 'object', title: 'Acme Offer', score: 1, uuid: 'd1' }],
    });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({
    baseUrl: 'https://example.test',
    fetchImpl: fetchMock,
    defaultOwnerUserId: 'slack:U1',
  });
  const out = await client.search_knowledge({ query: 'Acme', top_k: 5 });
  assert.equal(out.count, 1);
  assert.equal(out.results[0].title, 'Acme Offer');
  assert.match(calls[0].url, /\/api2\.0\/knowledge\/search/);
  assert.match(calls[0].url, /ownerUserId=slack%3AU1/);
  assert.equal(calls[0].options.method, 'POST');
  const headers = calls[0].options.headers || {};
  assert.ok(
    headers['X-KSG-Owner'] === 'slack:U1' || headers['x-ksg-owner'] === 'slack:U1',
  );
});

test('search_knowledge without where sends the same body as before and returns the same shape', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ ok: true, query: 'Acme', count: 0, results: [] });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });
  const out = await client.search_knowledge({ query: 'Acme', top_k: 5 });
  assert.deepEqual(JSON.parse(calls[0].options.body), {
    query: 'Acme', topK: 5, similarityThreshold: 0.55, categories: null, includeConcepts: true, includeObjects: true,
  });
  assert.deepEqual(Object.keys(out).sort(), ['count', 'ok', 'query', 'results']);
});

test('search_knowledge with where sends the typed constraints and keeps unknown apart from results (CM1)', async () => {
  const calls = [];
  const where = {
    type: 'Requirement',
    all: [{ predicate: 'portal', op: 'eq', value: 'Contoso Supplier Portal' }, { predicate: 'status', op: 'eq', value: 'current' }],
    not: [{ predicate: 'form_code', op: 'starts_with', value: 'W-8' }],
  };
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({
      ok: true,
      query: null,
      count: 1,
      results: [{ kind: 'concept', uuid: 'r1', title: 'Contoso tax form (2026)', source: 'where', score: 0.8, match: { truth: 'true', by: 'structure', matched: [], failed: [], unknown: [] } }],
      unknown: [{ kind: 'concept', uuid: 'r2', title: 'Contoso tax form (draft)', source: 'where', score: 0.4, match: { truth: 'unknown', by: 'structure' } }],
      where: { revision: 'knowledge-where@0.1.0', outcome: 'matched', truthValues: ['true', 'false', 'unknown'], candidates: { considered: 3, matched: 1, unknown: 1, failed: 1, bound: 200, complete: true } },
    });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock, defaultOwnerUserId: 'slack:U1' });
  const out = await client.search_knowledge({ where, top_k: 3 });
  const body = JSON.parse(calls[0].options.body);
  assert.deepEqual(body.where, where);
  assert.equal(body.topK, 3);
  assert.equal('query' in body, false, 'no query is sent when none is given');
  assert.equal('semanticFallback' in body, false);
  assert.equal(out.results.length, 1);
  assert.equal(out.unknown.length, 1);
  assert.equal(out.unknown[0].match.truth, 'unknown');
  assert.equal(out.where.outcome, 'matched');
  assert.equal(out.query, null);
  assert.match(calls[0].url, /\/api2\.0\/knowledge\/search/);

  await client.search_knowledge({ query: 'tax form', where, semantic_fallback: true, max_candidates: 50, explain: false });
  const second = JSON.parse(calls[1].options.body);
  assert.equal(second.query, 'tax form');
  assert.equal(second.semanticFallback, true);
  assert.equal(second.maxCandidates, 50);
  assert.equal(second.explain, false);
});

test('search_knowledge with where answers unknown as an empty list when the server sends none', async () => {
  const fetchMock = async () => makeJsonResponse({ ok: true, query: null, count: 0, results: [], where: { outcome: 'none' } });
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });
  const out = await client.search_knowledge({ where: { type: 'Requirement' } });
  assert.deepEqual(out.unknown, []);
  assert.equal(out.where.outcome, 'none');
});

test('get_entity_properties hits /api2.0 and EntityProxy exposes winner + claims', async () => {
  const calls = [];
  const payload = {
    ok: true,
    uuid: 'person:Ada',
    properties: {
      middle_name: {
        value: 'Augusta',
        confidence: 0.9,
        contested: true,
        claimCount: 2,
        claims: [
          { value: 'Augusta', rank: 1, winner: true, source: 'resume' },
          { value: 'A.', rank: 2, winner: false, source: 'chat' },
        ],
      },
    },
    policy: { version: 'v0.2.1' },
  };
  const typesPayload = {
    ok: true,
    uuid: 'person:Ada',
    types: [{ uuid: 'proto-person', name: 'Person', score: 0.91, rank: 1, source: 'match' }],
  };
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    if (String(url).includes('/types')) return makeJsonResponse(typesPayload);
    return makeJsonResponse(payload);
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });

  const raw = await client.get_entity_properties('person:Ada', { predicate: 'middle_name' });
  assert.equal(raw.properties.middle_name.value, 'Augusta');
  assert.match(calls[0].url, /\/api2\.0\/entities\/person%3AAda\/properties/);
  assert.match(calls[0].url, /predicate=middle_name/);
  assert.equal(calls[0].options.method, 'GET');

  const entity = await client.get_entity_snapshot('person:Ada');
  assert.equal(entity.middleName, 'Augusta');
  assert.equal(entity.middle_name, 'Augusta');
  assert.equal(entity.claims.middleName[0].source, 'resume');
  assert.equal(entity.prop('middle_name').contested, true);
  assert.equal(entity.getType()[0].name, 'Person');
  assert.ok(calls.some((c) => /\/types/.test(c.url)));

  await client.get_entity_properties('person:Ada', { entityApiPrefix: '/api' });
  assert.ok(calls.some((c) => /\/api\/entities\/person%3AAda\/properties/.test(c.url)));
});

test('get_entity_types hits /api2.0 with persist flag', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({
      ok: true,
      uuid: 'c1',
      types: [{ name: 'Person', score: 0.9 }],
      persisted: [{ name: 'Person', score: 0.9 }],
    });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });
  const out = await client.get_entity_types('c1', { top_k: 3, persist: true });
  assert.equal(out.types[0].name, 'Person');
  assert.match(calls[0].url, /\/api2\.0\/entities\/c1\/types/);
  assert.match(calls[0].url, /topK=3/);
  assert.match(calls[0].url, /persist=true/);
});

// ===== API tokens (hard identity) =====
// The server has verified bearer auth; until now the SDK could only send the
// soft X-KSG-Owner header, so callers had no way to use it.

test('create_api_token posts to the token endpoint and returns the raw token once', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ ok: true, token: 'ksg_abc123', record: { jti: 'j1' } }, 201);
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });
  const out = await client.create_api_token({ owner_user_id: 'alice', label: 'laptop', ttl_days: 30 });

  assert.equal(out.token, 'ksg_abc123');
  assert.match(calls[0].url, /\/api2\.0\/auth\/tokens/);
  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.ownerUserId, 'alice');
  assert.equal(body.label, 'laptop');
  assert.equal(body.ttlDays, 30);
});

test('an auth token is sent as a bearer header on every request', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ ok: true, objects: [] });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({
    baseUrl: 'https://example.test',
    fetchImpl: fetchMock,
    authToken: 'ksg_live'
  });
  await client.list_objects({});
  assert.equal(calls[0].options.headers.authorization, 'Bearer ksg_live');
});

test('no token means no Authorization header at all', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ ok: true, objects: [] });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });
  await client.list_objects({});
  assert.equal(calls[0].options.headers.authorization, undefined);
});

test('set_auth_token swaps the token on a live client', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ ok: true, objects: [] });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock, authToken: 'old' });
  client.set_auth_token('new');
  await client.list_objects({});
  assert.equal(calls[0].options.headers.authorization, 'Bearer new');
});

test('a per-call token overrides the client default', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ ok: true, tokens: [] });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock, authToken: 'default' });
  await client._request('GET', '/api2.0/auth/tokens', { auth_token: 'override' });
  assert.equal(calls[0].options.headers.authorization, 'Bearer override');
});

test('token endpoints honour the /api fallback prefix', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ ok: true, tokens: [{ jti: 'j1' }] });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({
    baseUrl: 'https://example.test',
    fetchImpl: fetchMock,
    prototypeApiPrefix: '/api'
  });
  const tokens = await client.list_api_tokens({ owner_user_id: 'alice' });
  assert.equal(tokens[0].jti, 'j1');
  assert.match(calls[0].url, /\/api\/auth\/tokens/);
  assert.doesNotMatch(calls[0].url, /api2\.0/);
});

test('revoke_api_token targets the jti', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ ok: true, record: { jti: 'j1', revoked: true } });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });
  const out = await client.revoke_api_token('j1', { owner_user_id: 'alice' });
  assert.equal(out.record.revoked, true);
  assert.match(calls[0].url, /\/api2\.0\/auth\/tokens\/j1\/revoke/);
});

test('the admin secret rides along as X-KSG-Admin so the first token can be minted', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ ok: true, token: 'ksg_x', record: { jti: 'j1' } }, 201);
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({
    baseUrl: 'https://example.test',
    fetchImpl: fetchMock,
    adminSecret: 's3cret'
  });
  await client.create_api_token({ owner_user_id: 'alice' });
  assert.equal(calls[0].options.headers['x-ksg-admin'], 's3cret');
});

test('no admin secret means no X-KSG-Admin header', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ ok: true, tokens: [] });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });
  await client.list_api_tokens({});
  assert.equal(calls[0].options.headers['x-ksg-admin'], undefined);
});


// ----- P0 transport hardening (connect / route match / tokenProvider) -----

test('matchesRoute matches :param templates segment-wise', async () => {
  const { matchesRoute } = await loadClientModule();
  assert.equal(matchesRoute('/api/objects/:uuid', '/api/objects/4ee7abcd'), true);
  assert.equal(matchesRoute('/api/objects/:uuid', '/api/objects/4ee7abcd/extra'), false);
  assert.equal(matchesRoute('/api/objects/:uuid', '/api/concepts/4ee7abcd'), false);
  assert.equal(matchesRoute('/health', '/health'), true);
});

test('connect without expectations accepts whatever the server advertises', async () => {
  const fetchMock = async (url) => {
    if (String(url).endsWith('/api/release')) {
      return makeJsonResponse({ channel: 'release', release: 'v0.2.8', surfaces: {} });
    }
    return makeJsonResponse({ status: 'ok' });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });
  const manifest = await client.connect();
  assert.equal(manifest.channel, 'release');
  assert.equal(manifest.release, 'v0.2.8');
});

test('connect still fails fast when the caller asserts a mismatch', async () => {
  const fetchMock = async () =>
    makeJsonResponse({ channel: 'release', release: 'v0.2.8', surfaces: {} });
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });
  await assert.rejects(
    () => client.connect({ expected_channel: 'dev' }),
    /expected channel dev, got release/,
  );
});

test('contract enforcement accepts concrete paths against :uuid templates', async () => {
  const fetchMock = async (url) => {
    if (String(url).endsWith('/api/release')) {
      return makeJsonResponse({
        channel: 'dev',
        release: 'v0.2.9-dev',
        surfaces: {
          clientContract: [
            { method: 'GET', path: '/api/objects/:uuid' },
          ],
        },
      });
    }
    return makeJsonResponse({ ok: true, uuid: 'x' });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });
  await client.connect({ enforce_contract: true });
  const obj = await client.get_object('4ee7abcd-0000-0000-0000-000000000001');
  assert.equal(obj.ok, true);
});

test('accessToken alias and tokenProvider supply Authorization', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ ok: true, objects: [] });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({
    baseUrl: 'https://example.test',
    fetchImpl: fetchMock,
    accessToken: 'from-alias',
  });
  await client.list_objects({});
  assert.equal(calls[0].options.headers.authorization, 'Bearer from-alias');

  calls.length = 0;
  let n = 0;
  const rotating = new KnowShowGoClient({
    baseUrl: 'https://example.test',
    fetchImpl: fetchMock,
    tokenProvider: async () => `tok-${++n}`,
  });
  await rotating.list_objects({});
  await rotating.list_objects({});
  assert.equal(calls[0].options.headers.authorization, 'Bearer tok-1');
  assert.equal(calls[1].options.headers.authorization, 'Bearer tok-2');
});

test('bearer token skips ownerUserId in the query string', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ ok: true, objects: [] });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({
    baseUrl: 'https://example.test',
    fetchImpl: fetchMock,
    defaultOwnerUserId: 'alice',
    authToken: 'ksg_live',
  });
  await client.list_objects({});
  assert.equal(calls[0].options.headers.authorization, 'Bearer ksg_live');
  assert.equal(calls[0].options.headers['x-ksg-owner'], 'alice');
  assert.ok(
    !String(calls[0].url).includes('ownerUserId='),
    'identity should not leak into the query when bearer is set',
  );
});

test('ready() awaits auto_connect before ordinary requests', async () => {
  const order = [];
  const fetchMock = async (url) => {
    order.push(String(url));
    if (String(url).endsWith('/api/release')) {
      await new Promise((r) => setTimeout(r, 20));
      return makeJsonResponse({ channel: 'dev', release: 'v0.2.9-dev', surfaces: {} });
    }
    return makeJsonResponse({ ok: true, objects: [] });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({
    baseUrl: 'https://example.test',
    fetchImpl: fetchMock,
    auto_connect: true,
  });
  await client.list_objects({});
  assert.ok(order[0].endsWith('/api/release'), 'release handshake should complete before list');
});

test('search_concepts + query_graph + get_associations paths (Todd vault walk)', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    if (String(url).includes('/concepts/search')) {
      return makeJsonResponse({
        results: [{ uuid: 'pay-todd', score: 0.91, name: 'todd-visa', cardholder_name: 'Todd Kovach' }],
      });
    }
    if (String(url).includes('/api/query')) {
      return makeJsonResponse({
        hits: [{ uuid: 'person-todd', score: 0.88 }],
        subgraph: {
          nodes: [{ uuid: 'person-todd' }, { uuid: 'pay-todd' }],
          edges: [{ rel: 'owns_payment', from: 'person-todd', to: 'pay-todd' }],
        },
      });
    }
    if (String(url).includes('/api/associations/')) {
      return makeJsonResponse({
        associations: [
          { rel: 'has_payment_field', to: 'field-pan' },
          { rel: 'has_payment_field', to: 'field-name' },
        ],
      });
    }
    return makeJsonResponse({});
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({
    baseUrl: 'https://example.test',
    fetchImpl: fetchMock,
    defaultOwnerUserId: 'vault-owner',
  });

  const search = await client.search_concepts('credit card info with name todd', { top_k: 5 });
  assert.equal(calls[0].options.method, 'POST');
  assert.match(calls[0].url, /\/api\/concepts\/search/);
  assert.equal(calls[0].options.headers['x-ksg-owner'], 'vault-owner');
  const searchBody = JSON.parse(calls[0].options.body);
  assert.match(String(searchBody.query || ''), /todd/i);
  assert.equal(search[0].uuid, 'pay-todd');

  const graph = await client.query_graph({
    search: { text: 'Todd Kovach cardholder', topK: 5 },
    traverse: { edgeTypes: ['owns_payment', 'has_payment_field'], depth: 2 },
  });
  assert.match(calls[1].url, /\/api\/query/);
  assert.equal(graph.subgraph.edges[0].rel, 'owns_payment');

  const assoc = await client.get_associations('pay-todd', { direction: 'outgoing' });
  assert.match(calls[2].url, /\/api\/associations\/pay-todd/);
  assert.ok(calls[2].url.includes('direction=outgoing'));
  assert.equal(assoc.length, 2);
  assert.equal(assoc[0].rel, 'has_payment_field');
});

test('verify_answer posts the claims to /api2.0/verify/answer and returns the verdict', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({
      ok: true,
      verdict: 'disputed',
      groundedFraction: 0,
      claims: [{ subject: 'Australia', predicate: 'capital', object: 'Sydney', status: 'competing', competing: ['Canberra'], evidence: [] }],
    });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });

  const out = await client.verify_answer({
    text: 'The capital of Australia is Sydney.',
    claims: [{ subject: 'Australia', predicate: 'capital', object: 'Sydney' }],
    owner_user_id: 'u1',
  });
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /\/api2\.0\/verify\/answer(\?|$)/);
  const body = JSON.parse(calls[0].options.body);
  assert.deepEqual(body.claims, [{ subject: 'Australia', predicate: 'capital', object: 'Sydney' }]);
  assert.equal(body.text, 'The capital of Australia is Sydney.');
  assert.equal(body.ownerUserId, 'u1');
  assert.equal('record' in body, false);
  assert.equal(out.verdict, 'disputed');
  assert.deepEqual(out.claims[0].competing, ['Canberra']);
  assert.throws(() => client.verify_answer({ text: 'no claims' }), /claims\[\]/);
});

test('ground posts a claim or a term to /api2.0/ground and returns the grounding', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({
      ok: true,
      ground: { subject: { status: 'ambiguous', candidates: [{ uuid: 'a' }, { uuid: 'b' }] }, predicate: { canonical: 'is_a' }, evaluable: false },
    });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });

  const out = await client.ground({ claim: { subject: 'Hermione', predicate: 'is a', object: 'dog' }, owner_user_id: 'u1' });
  assert.match(calls[0].url, /\/api2\.0\/ground(\?|$)/);
  const body = JSON.parse(calls[0].options.body);
  assert.deepEqual(body.claim, { subject: 'Hermione', predicate: 'is a', object: 'dog' });
  assert.equal(body.ownerUserId, 'u1');
  assert.equal(out.ground.subject.status, 'ambiguous');
  assert.equal(out.ground.subject.candidates.length, 2);

  await client.ground({ term: 'dog', role: 'class', mentions: ['x'] });
  const body2 = JSON.parse(calls[1].options.body);
  assert.deepEqual(body2, { term: 'dog', role: 'class', mentions: ['x'], ownerUserId: null });
  assert.throws(() => client.ground({}), /claim .* or term/);
});

test('ground({ utterance }) posts the text alone and returns frames; role action passes through', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, body: JSON.parse(options.body) });
    return makeJsonResponse({
      ok: true,
      revision: 'action-reader@0.1.0',
      writes: 0,
      frames: [{ kind: 'command', action: { term: 'order', status: 'resolved', uuid: 'a-order' }, roles: { patient: { term: 'pizza', status: 'undefined' } }, unassigned: [], values: [], pattern: { ok: true, triples: [] } }],
      unread: [],
    });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });

  const out = await client.ground({ utterance: "order a pizza from Domino's", owner_user_id: 'u1' });
  assert.match(calls[0].url, /\/api2\.0\/ground(\?|$)/);
  assert.deepEqual(calls[0].body, { utterance: "order a pizza from Domino's", ownerUserId: 'u1' });
  assert.equal(out.frames[0].kind, 'command');
  assert.equal(out.frames[0].roles.patient.status, 'undefined');
  assert.equal(out.writes, 0);

  // An utterance is read on its own, and must be text.
  assert.throws(() => client.ground({ utterance: '' }), /non-empty string/);
  assert.throws(() => client.ground({ utterance: 42 }), /non-empty string/);
  assert.throws(() => client.ground({ utterance: 'pay', term: 'pay' }), /on its own/);
  assert.throws(() => client.ground({ utterance: 'pay', method: 'centroid' }), /on its own/);
  assert.equal(calls.length, 1);

  // ACT2: role action is sent as given; the term body is unchanged.
  await client.ground({ term: 'ordered', role: 'action' });
  assert.deepEqual(calls[1].body, { term: 'ordered', role: 'action', ownerUserId: null });
});

test('semantic_remember / recall / ask hit /api2.0/semantic/*', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ ok: true, memoryId: 'm1', state: 'supported', hits: [] });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });

  await client.semantic_remember({ text: 'Paul owns Spot.', owner_user_id: 'u1' });
  await client.semantic_recall({ query: 'Spot', owner_user_id: 'u1', top_k: 5 });
  await client.semantic_ask({ subject: 'Paul', predicate: 'owns', object: 'Spot', owner_user_id: 'u1' });

  assert.equal(calls.length, 3);
  assert.match(calls[0].url, /\/api2\.0\/semantic\/remember/);
  assert.match(calls[1].url, /\/api2\.0\/semantic\/recall/);
  assert.match(calls[2].url, /\/api2\.0\/semantic\/ask/);
  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.text, 'Paul owns Spot.');
  assert.equal(body.ownerUserId, 'u1');
});

// --- create_node_with_document privacy forwarding -------------------------
// This wrapper had no privacy parameter, so every episodic turn written
// through it became a public, anonymously readable node. 2,650 such rows were
// counted on production 2026-08-24.

test('create_node_with_document sends nothing privacy-related by default', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ uuid: 'n1' });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });
  const uuid = await client.create_node_with_document({ label: 'Berlin', tags: ['place'] });
  assert.equal(uuid, 'n1');
  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.label, 'Berlin');
  assert.equal(body.private, undefined);
  assert.equal(body.securityClass, undefined);
  assert.equal(body.ownerUserId, undefined);
});

test('create_node_with_document forwards private: true', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ uuid: 'n2' });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({
    baseUrl: 'https://example.test',
    fetchImpl: fetchMock,
    defaultOwnerUserId: 'slack:U1'
  });
  await client.create_node_with_document({
    label: 'dataset.choose {"name":"wells-fargo-blackwool"}',
    private: true,
    metadata: { episodic: true }
  });
  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.private, true);
  // The owner rides the soft identity header the client already sends, so the
  // caller does not have to repeat it on every write.
  assert.equal(calls[0].options.headers['x-ksg-owner'], 'slack:U1');
});

test('create_node_with_document accepts securityClass and an explicit owner', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ uuid: 'n3' });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });
  await client.create_node_with_document({
    label: 'x',
    securityClass: 'private',
    ownerUserId: 'lehel',
    agentSessionId: 'slack:U9'
  });
  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.securityClass, 'private');
  assert.equal(body.private, true, 'securityClass:private implies private:true for older servers');
  assert.equal(body.ownerUserId, 'lehel');
  assert.equal(body.agentSessionId, 'slack:U9');
});

test('search_concepts passes scope, props and kind through to the server body, and omits them when unset', async () => {
  // Server 0.2.29: `scope: "owner"` scopes the database scan to the caller's
  // own nodes and `props` is exact equality (a card's last four, a holder) —
  // the two narrowings that took a vault recall from a 30,000-node scan to the
  // owner's few hundred. Unset, the body is what 0.2.28 sent.
  const calls = [];
  const fetchMock = async (url, options) => { calls.push({ url, options }); return makeJsonResponse({ results: [] }); };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock, defaultOwnerUserId: 'alice' });

  await client.search_concepts('travel card', { top_k: 5, scope: 'owner', props: { last4: '1005' }, kind: 'topic' });
  const scoped = JSON.parse(calls[0].options.body);
  assert.equal(scoped.scope, 'owner');
  assert.deepEqual(scoped.props, { last4: '1005' });
  assert.equal(scoped.kind, 'topic');
  assert.equal(scoped.ownerUserId, 'alice');

  await client.search_concepts('travel card', { top_k: 5 });
  const plain = JSON.parse(calls[1].options.body);
  assert.equal('scope' in plain, false);
  assert.equal('props' in plain, false);
  assert.equal('kind' in plain, false);
});

test('WHY1: explain_claim reads one claim with why=true and returns it (null when absent)', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse(calls.length === 1
      ? { assertions: [{ uuid: 'c1', why: { status: { state: 'contested' } } }] }
      : { assertions: [] });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });
  const claim = await client.explain_claim('c1');
  assert.equal(claim.why.status.state, 'contested');
  assert.equal(calls[0].options.method, 'GET');
  assert.match(calls[0].url, /\/api2\.0\/assertions\?/);
  assert.match(calls[0].url, /uuid=c1/);
  assert.match(calls[0].url, /why=true/);
  assert.equal(await client.explain_claim('missing'), null);
});

test('WHY1: get_assertions passes uuid, why and contested', async () => {
  const calls = [];
  const fetchMock = async (url) => { calls.push(url); return makeJsonResponse({ assertions: [] }); };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });
  await client.get_assertions({ subject: 's1', predicate: 'birth_date', why: true });
  assert.match(calls[0], /subject=s1/);
  assert.match(calls[0], /why=true/);
  await client.get_assertions({ uuid: 'c1' });
  assert.match(calls[1], /uuid=c1/);
  assert.doesNotMatch(calls[1], /why=/);
});

test('KSG-2: list_contradictions reads the inbox with visibility and limit and returns the whole answer', async () => {
  const calls = [];
  const fetchMock = async (url) => {
    calls.push(url);
    return makeJsonResponse({ assertions: [], contradictions: [{ id: 'c1', sides: [{ uuid: 'a' }, { uuid: 'b' }] }], total: 1, truncated: false });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });
  const box = await client.list_contradictions({ visibility: 'private', limit: 10 });
  assert.equal(box.total, 1);
  assert.equal(box.contradictions[0].sides.length, 2);
  assert.match(calls[0], /\/api2\.0\/assertions\?/);
  assert.match(calls[0], /contested=true/);
  assert.match(calls[0], /visibility=private/);
  assert.match(calls[0], /limit=10/);
});

// ===== PK1: knowledge packs (server after 0.2.59) =====

const PACK_HEAD = { name: 'contoso-supplier-onboarding', version: '1.0.0', license: 'CC-BY-4.0' };

test('PK1: export_pack posts the header and the selection, and leaves includePrivate out by default', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return makeJsonResponse({ ok: true, pack: { format: 'ksg-pack/1', ...PACK_HEAD }, summary: { counts: { prototypes: 1, procedures: 1, facts: 2 }, private: 0, redactions: 0, digest: 'sha256:abc' } });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });
  const out = await client.export_pack({
    ...PACK_HEAD,
    description: 'Supplier onboarding, sample data',
    source: { publisher: 'Contoso (example)' },
    prototypes: ['SupplierPortal'],
    procedures: ['p1'],
    facts: ['f1', 'f2']
  });
  assert.equal(out.pack.format, 'ksg-pack/1');
  assert.equal(out.summary.counts.facts, 2);
  assert.equal(calls[0].options.method, 'POST');
  assert.match(calls[0].url, /\/api2\.0\/packs\/export$/);
  const body = JSON.parse(calls[0].options.body);
  assert.deepEqual(body, {
    ...PACK_HEAD,
    description: 'Supplier onboarding, sample data',
    source: { publisher: 'Contoso (example)' },
    select: { prototypes: ['SupplierPortal'], procedures: ['p1'], facts: ['f1', 'f2'] }
  });
  assert.equal('includePrivate' in body, false);
});

test('PK1: export_pack sends includePrivate only for an explicit include_private: true', async () => {
  const bodies = [];
  const fetchMock = async (url, options) => { bodies.push(JSON.parse(options.body)); return makeJsonResponse({ ok: true, pack: {}, summary: {} }); };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });
  await client.export_pack({ ...PACK_HEAD, select: { procedures: ['p1'] }, include_private: true });
  assert.equal(bodies[0].includePrivate, true);
  assert.deepEqual(bodies[0].select, { procedures: ['p1'] });
  // Truthy is not an opt-in; only the literal true is.
  for (const value of [false, undefined, null, 'true', 1, 'yes']) {
    await client.export_pack({ ...PACK_HEAD, select: { procedures: ['p1'] }, include_private: value });
    assert.equal('includePrivate' in bodies[bodies.length - 1], false, `include_private: ${String(value)}`);
  }
});

test('PK1: export_pack refuses a missing name, version, license or selection before any request', async () => {
  let called = 0;
  const fetchMock = async () => { called += 1; return makeJsonResponse({}); };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });
  const ok = { ...PACK_HEAD, procedures: ['p1'] };
  for (const [patch, pattern] of [
    [{ name: '' }, /name/],
    [{ version: undefined }, /version/],
    [{ license: null }, /license/],
    [{ procedures: [] }, /at least one/]
  ]) {
    assert.throws(() => client.export_pack({ ...ok, ...patch }), pattern);
  }
  assert.equal(called, 0);
});

test('PK1: install_pack posts the pack, takes a pack as JSON text, and marks a dry run', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, body: JSON.parse(options.body), method: options.method });
    return makeJsonResponse({ ok: true, dryRun: calls.length === 2, counts: { procedures: { created: 1 } } });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });
  const pack = { format: 'ksg-pack/1', ...PACK_HEAD, source: {}, contents: { procedures: [], facts: [], prototypes: [] } };

  const done = await client.install_pack(pack);
  assert.equal(done.counts.procedures.created, 1);
  assert.equal(calls[0].method, 'POST');
  assert.match(calls[0].url, /\/api2\.0\/packs\/install$/);
  assert.deepEqual(calls[0].body, { pack });

  const plan = await client.install_pack(JSON.stringify(pack), { dry_run: true });
  assert.equal(plan.dryRun, true);
  assert.deepEqual(calls[1].body, { pack, dryRun: true });

  assert.throws(() => client.install_pack(null), /pack/);
  assert.throws(() => client.install_pack('not json'), /pack/);
  assert.throws(() => client.install_pack([pack]), /pack/);
  assert.equal(calls.length, 2);
});

test('procedure create, import and generalize pass visibility through only when given (KSG 0.2.64)', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, body: JSON.parse(options.body) });
    return makeJsonResponse({ ok: true, procedure_uuid: 'proc-1' });
  };
  const KnowShowGoClient = await loadClientClass();
  const client = new KnowShowGoClient({ baseUrl: 'https://example.test', fetchImpl: fetchMock });

  await client.create_procedure({ title: 'Commons', visibility: 'public' });
  await client.import_procedure_json({ procedure: { title: 'Commons' }, visibility: 'public' });
  await client.generalize_procedure('proc-1', { title: 'Commons', visibility: 'private' });
  await client.create_procedure({ title: 'Mine' });
  await client.import_procedure_json({ procedure: { title: 'Mine' } });
  await client.generalize_procedure('proc-1', { title: 'Mine' });

  assert.deepEqual(calls.map((c) => c.body.visibility), ['public', 'public', 'private', undefined, undefined, undefined]);
  for (const c of calls.slice(3)) assert.equal(Object.hasOwn(c.body, 'visibility'), false);
});
