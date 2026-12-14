// FLOCK-LISTS1 + FLOCK-CARD1 (knowshowgo, unreleased): the typed topic list methods.
//
// Mocked transport: each test pins the request the method sends, as the server
// reads it (knowshowgo src/server/user-topic-lists.js, graph-search.js and the
// routes in rest-api.js "FLOCK-LISTS1"). Fake data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('./client.js', import.meta.url), 'utf8');
const { KnowShowGoClient } = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);

const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

function recording(reply = { ok: true }) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url: new URL(url), method: init.method, body: init.body ? JSON.parse(init.body) : undefined });
    return {
      ok: true,
      status: 200,
      headers: { get: (n) => (n.toLowerCase() === 'content-type' ? 'application/json' : null) },
      json: async () => reply,
      text: async () => JSON.stringify(reply)
    };
  };
  const client = new KnowShowGoClient({ baseUrl: 'https://ksg.example.test', fetchImpl, owner_user_id: 'avery' });
  const last = () => calls[calls.length - 1];
  return { client, calls, last };
}

test('put_topic_list_entry sends a topic uuid or a phrase, and only what was given', async () => {
  const reply = { ok: true, created: true, entry: { entryUuid: U(2), topicUuid: U(1), listTypeKey: 'interest' } };
  const { client, last } = recording(reply);
  assert.deepEqual(await client.put_topic_list_entry('interest', { topic_uuid: U(1) }), reply);
  assert.equal(last().method, 'PUT');
  assert.equal(last().url.pathname, '/api2.0/me/topic-lists/interest/entries');
  assert.deepEqual(last().body, { topicUuid: U(1) });

  await client.put_topic_list_entry('have', {
    topic: 'hand planes', visibility: 'private', title: 'Vintage', notes: 'Two', weight: 2,
    user_profile_uuid: U(3), app_id: 'barter', context: { a: 1 }
  });
  assert.deepEqual(last().body, {
    topic: 'hand planes', visibility: 'private', title: 'Vintage', notes: 'Two', weight: 2,
    userProfileUuid: U(3), appId: 'barter', contextJson: { a: 1 }
  });

  await client.put_topic_list_entry('interest', { topic: 'slam poetry', proposed: true, provenance: { source: 'agent:example', claimUuid: U(9) } });
  assert.deepEqual(last().body, { topic: 'slam poetry', proposed: true, provenance: { source: 'agent:example', claimUuid: U(9) } });

  assert.throws(() => client.put_topic_list_entry('', { topic: 'x' }), /list_type_key is required/);
  assert.throws(() => client.put_topic_list_entry('interest', {}), /topic_uuid or topic is required/);
});

test('list, accept and remove name the list and the entry in the path', async () => {
  const { client, last } = recording();
  await client.list_topic_lists();
  assert.equal(`${last().method} ${last().url.pathname}`, 'GET /api2.0/me/topic-lists');

  await client.list_topic_list_entries('can_do', { status: 'proposed' });
  assert.equal(`${last().method} ${last().url.pathname}`, 'GET /api2.0/me/topic-lists/can_do/entries');
  assert.equal(last().url.searchParams.get('status'), 'proposed');
  await client.list_topic_list_entries('can_do');
  assert.equal(last().url.searchParams.has('status'), false);

  await client.accept_topic_list_entry('interest', U(4));
  assert.equal(`${last().method} ${last().url.pathname}`, `POST /api2.0/me/topic-lists/interest/entries/${U(4)}/accept`);
  assert.deepEqual(last().body, {});
  await client.accept_topic_list_entry('interest', U(4), { visibility: 'private' });
  assert.deepEqual(last().body, { visibility: 'private' });

  await client.remove_topic_list_entry('have', U(5), { reason: 'sold' });
  assert.equal(`${last().method} ${last().url.pathname}`, `POST /api2.0/me/topic-lists/have/entries/${U(5)}/remove`);
  assert.deepEqual(last().body, { reason: 'sold' });

  assert.throws(() => client.accept_topic_list_entry('interest', ''), /entry_uuid are required/);
  assert.throws(() => client.remove_topic_list_entry('', U(5)), /entry_uuid are required/);
});

test('list types, search and the card', async () => {
  const { client, last } = recording();
  await client.list_topic_list_types();
  assert.equal(`${last().method} ${last().url.pathname}`, 'GET /api2.0/topic-list-types');

  await client.create_topic_list_type({ list_type_key: 'learning', label: 'Learning', app_hint: 'any', visibility: 'private' });
  assert.equal(`${last().method} ${last().url.pathname}`, 'POST /api2.0/topic-list-types');
  assert.deepEqual(last().body, { listTypeKey: 'learning', label: 'Learning', appHint: 'any', visibility: 'private' });
  assert.throws(() => client.create_topic_list_type({}), /list_type_key is required/);

  await client.search_graph({ topic_uuids: [U(1), U(2)], mode: 'all', types: ['user'], list_type_keys: ['have'], limit: 5 });
  assert.equal(`${last().method} ${last().url.pathname}`, 'POST /api2.0/search/graph');
  assert.deepEqual(last().body, { topicUuids: [U(1), U(2)], mode: 'all', types: ['user'], listTypeKeys: ['have'], limit: 5 });
  await client.search_graph({ query: 'woodworking' });
  assert.deepEqual(last().body, { query: 'woodworking' });
  assert.throws(() => client.search_graph({}), /query or topic_uuids is required/);

  await client.get_profile_topic_lists(U(6));
  assert.equal(`${last().method} ${last().url.pathname}`, `GET /api2.0/profiles/${U(6)}/topic-lists`);
  assert.throws(() => client.get_profile_topic_lists(''), /user_profile_uuid is required/);
});

test('get_my_profile reads and put_my_profile makes or edits the caller\'s own profile', async () => {
  const reply = { ok: true, created: true, profile: { userProfileUuid: U(9), displayName: 'Avery', biography: null, username: null } };
  const { client, last } = recording(reply);
  assert.deepEqual(await client.get_my_profile(), reply);
  assert.equal(`${last().method} ${last().url.pathname}`, 'GET /api2.0/me/profile');

  await client.put_my_profile({ display_name: 'Avery', biography: 'Tide pools' });
  assert.equal(`${last().method} ${last().url.pathname}`, 'PUT /api2.0/me/profile');
  assert.deepEqual(last().body, { displayName: 'Avery', biography: 'Tide pools' });
  await client.put_my_profile({ biography: 'Only the bio changes' });
  assert.deepEqual(last().body, { biography: 'Only the bio changes' });
});
