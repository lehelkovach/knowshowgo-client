// FLOCK-EVENTS1 (knowshowgo, unreleased): the meeting registry methods and the
// validity parameters (`valid_from`, `valid_to`, `as_of`, `during`).
//
// Mocked transport: each test pins the request a method sends, as the server reads
// it (knowshowgo src/server/meeting-registry.js and the routes in rest-api.js
// "FLOCK-EVENTS1"). Fake data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('./client.js', import.meta.url), 'utf8');
const { KnowShowGoClient } = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);

function recording(reply = { ok: true }, contentType = 'application/json') {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url: new URL(url), method: init.method, body: init.body ? JSON.parse(init.body) : undefined });
    const text = typeof reply === 'string' ? reply : JSON.stringify(reply);
    return {
      ok: true,
      status: 200,
      headers: { get: (n) => (n.toLowerCase() === 'content-type' ? contentType : null) },
      json: async () => JSON.parse(text),
      text: async () => text
    };
  };
  const client = new KnowShowGoClient({ baseUrl: 'https://ksg.example.test', fetchImpl, owner_user_id: 'avery' });
  const last = () => calls[calls.length - 1];
  return { client, calls, last };
}

const ROW = { name: 'Monday Serenity', day: 1, time: '19:00', city: 'Springfield' };

test('import_meetings posts a bare array, or { meetings, source } when a source is named', async () => {
  const reply = { ok: true, created: 1, existing: 0, updated: 0, rejected: [] };
  const { client, last } = recording(reply);
  assert.deepEqual(await client.import_meetings([ROW]), reply);
  assert.equal(last().method, 'POST');
  assert.equal(last().url.pathname, '/api2.0/meetings/import');
  assert.deepEqual(last().body, [ROW], 'a bare array, with no owner or session folded in');
  await client.import_meetings([ROW], { source: 'feed:example' });
  assert.deepEqual(last().body, { meetings: [ROW], source: 'feed:example' });
  assert.throws(() => client.import_meetings({ not: 'an array' }), /array/);
});

test('search_meetings sends only what was given, in the names the server reads', async () => {
  const { client, last } = recording({ ok: true, meetings: [] });
  await client.search_meetings();
  assert.equal(last().method, 'GET');
  assert.equal(last().url.pathname, '/api2.0/meetings');
  assert.deepEqual([...last().url.searchParams.keys()].filter((k) => k !== 'ownerUserId'), [], 'no filters, none sent');

  await client.search_meetings({
    day: 1, time_from: '18:00', time_to: '21:00', city: 'Springfield', region: 'IL', postal_code: '62701',
    type: 'O', q: 'serenity', lat: 39.8, lng: -89.65, radius_km: 10, as_of: new Date('2026-12-15T10:00:00Z'),
    during: { from: '2026-12-15', to: null }, limit: 20, offset: 40
  });
  const q = Object.fromEntries(last().url.searchParams);
  delete q.ownerUserId;
  assert.deepEqual(q, {
    day: '1', timeFrom: '18:00', timeTo: '21:00', city: 'Springfield', region: 'IL', postalCode: '62701',
    type: 'O', q: 'serenity', lat: '39.8', lng: '-89.65', radiusKm: '10', asOf: '2026-12-15T10:00:00.000Z',
    during: '2026-12-15/', limit: '20', offset: '40'
  });
});

test('get_meeting reads json, an iCalendar string, or a schema.org object', async () => {
  const uuid = '00000000-0000-4000-8000-000000000001';
  const json = recording({ ok: true, meeting: { uuid, name: 'Monday Serenity' } });
  assert.equal((await json.client.get_meeting(uuid)).meeting.name, 'Monday Serenity');
  assert.equal(json.last().url.pathname, `/api2.0/meetings/${uuid}`);
  assert.equal(json.last().url.searchParams.get('format'), null, 'json is the default and asks for nothing');

  const ics = recording('BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n', 'text/calendar; charset=utf-8');
  assert.equal(await ics.client.get_meeting(uuid, { format: 'ics' }), 'BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n');
  assert.equal(ics.last().url.searchParams.get('format'), 'ics');

  // application/ld+json is not application/json to the transport; the method parses it.
  const ld = recording({ '@context': 'https://schema.org', '@type': 'Event', name: 'Monday Serenity' }, 'application/ld+json; charset=utf-8');
  assert.deepEqual(await ld.client.get_meeting(uuid, { format: 'jsonld' }), { '@context': 'https://schema.org', '@type': 'Event', name: 'Monday Serenity' });

  await assert.rejects(() => json.client.get_meeting(''), /uuid/);
  await assert.rejects(() => json.client.get_meeting(uuid, { format: 'pdf' }), /format/);
});

test('validity: valid_from / valid_to on a claim, as_of / during on a read, nothing changes when omitted', async () => {
  const { client, last } = recording({ ok: true, assertions: [], snapshot: {} });
  await client.create_assertion({ subject: 'a', predicate: 'b', obj: 'c' });
  assert.equal('validFrom' in last().body, false);
  assert.equal('validTo' in last().body, false);
  await client.create_assertion({ subject: 'a', predicate: 'b', obj: 'c', valid_from: new Date('2026-12-01T00:00:00Z'), valid_to: '2027-01-01' });
  assert.equal(last().body.validFrom, '2026-12-01T00:00:00.000Z');
  assert.equal(last().body.validTo, '2027-01-01');

  await client.get_assertions({ subject: 'a' });
  assert.equal(last().url.searchParams.has('asOf'), false);
  assert.equal(last().url.searchParams.has('during'), false);
  await client.get_assertions({ subject: 'a', as_of: '2026-12-15T09:00:00Z', during: '2026-12-01/2026-12-31' });
  assert.equal(last().url.searchParams.get('asOf'), '2026-12-15T09:00:00Z');
  assert.equal(last().url.searchParams.get('during'), '2026-12-01/2026-12-31');

  await client.get_snapshot('e1');
  assert.equal(last().url.searchParams.has('asOf'), false);
  await client.get_snapshot('e1', { as_of: '2026-12-15T09:00:00Z' });
  assert.equal(last().url.pathname, '/api/entities/e1/snapshot');
  assert.equal(last().url.searchParams.get('asOf'), '2026-12-15T09:00:00Z');
});
