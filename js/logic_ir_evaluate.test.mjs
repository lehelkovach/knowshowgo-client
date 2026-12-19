// LOGIC-IR-CLIENT1: `evaluate(formula, { entailment, asOf })` — "does what is
// stored about this owner answer this question?" through POST
// /api2.0/logic-ir/evaluate with `entailment` (knowshowgo GROUND-Q1).
// Mocked transport; reply shapes copied from knowshowgo
// src/logic_ir/ground.js (evaluateGround) and the route's 400 messages in
// src/server/rest-api.js. Fake data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('./client.js', import.meta.url), 'utf8');
const mod = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
const { KnowShowGoClient, KsgEvaluateError } = mod;

function jsonResponse(payload, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (n) => (n.toLowerCase() === 'content-type' ? 'application/json' : null) },
    json: async () => payload,
    text: async () => JSON.stringify(payload)
  };
}

function recordingClient(reply, opts = {}) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, method: init.method, headers: init.headers, body: init.body ? JSON.parse(init.body) : undefined });
    const out = reply();
    return Array.isArray(out) ? jsonResponse(out[0], out[1]) : jsonResponse(out);
  };
  return { client: new KnowShowGoClient({ baseUrl: 'https://ksg.example.test', fetchImpl, ...opts }), calls };
}

const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const atom = { kind: 'Predicate', predicate: { kind: 'ConceptRef', uuid: U(1) }, args: [{ kind: 'EntityRef', uuid: U(2) }, { kind: 'EntityRef', uuid: U(3) }] };
const because = { claims: [U(9)], steps: [{ within: [U(4), U(5)] }, { within: [U(5), U(3)] }] };
const yes = {
  decision: 'evaluated', truth: 'true', diagnostics: [],
  atoms: [{ path: '$', truth: 'true', because }], claimsConsulted: [U(9)],
  engineRevision: 'logic-ir-ground@x', entailment: { revision: 'entail@x', asOf: 2026 }
};

test('evaluate posts the formula with entailment and asOf, and answers yes with the claims and steps it rests on', async () => {
  const { client, calls } = recordingClient(() => yes, { defaultOwnerUserId: 'owner-a-example' });
  const out = await client.evaluate(atom, { asOf: 2026 });
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].url.split('?')[0], 'https://ksg.example.test/api2.0/logic-ir/evaluate');
  assert.deepEqual(calls[0].body.ir, { logicIrVersion: '0.1.0', ...atom });
  assert.deepEqual(calls[0].body.entailment, { asOf: 2026 });
  assert.equal(calls[0].headers['x-ksg-owner'], 'owner-a-example');
  assert.equal(out.answer, 'yes');
  assert.equal(out.truth, 'true');
  assert.deepEqual(out.bindings, []);
  assert.deepEqual(out.derivation.claims, [U(9)]);
  assert.deepEqual(out.derivation.atoms[0].because, because);
  assert.deepEqual(out.derivation.entailment, { revision: 'entail@x', asOf: 2026 });
  assert.deepEqual(out.result, yes);
});

test('entailment defaults on; `true`, an object with scales, and `false` (the plain KG1 reading) are sent as given', async () => {
  const { client, calls } = recordingClient(() => yes);
  await client.evaluate(atom);
  assert.equal(calls[0].body.entailment, true);
  await client.evaluate(atom, { entailment: { scales: { skill: ['basic', 'expert'] } }, asOf: 2025 });
  assert.deepEqual(calls[1].body.entailment, { scales: { skill: ['basic', 'expert'] }, asOf: 2025 });
  await client.evaluate(atom, { entailment: false, bindings: [{ x: U(2) }], domainLimit: 20 });
  assert.equal('entailment' in calls[2].body, false);
  assert.deepEqual(calls[2].body.bindings, [{ x: U(2) }]);
  assert.equal(calls[2].body.domainLimit, 20);
  // A formula that names its version keeps it; record is never sent (the route refuses it with entailment).
  await client.evaluate({ logicIrVersion: '0.0.1', ...atom }, { record: true });
  assert.equal(calls[3].body.ir.logicIrVersion, '0.0.1');
  assert.equal('record' in calls[3].body, false);
});

test('no, unknown, and a "which x?" question answered by its witnesses', async () => {
  let reply = { ...yes, truth: 'false' };
  const { client } = recordingClient(() => reply);
  assert.equal((await client.evaluate(atom)).answer, 'no');
  reply = { decision: 'evaluated', truth: 'unknown', atoms: [], claimsConsulted: [], diagnostics: [], entailment: { revision: 'entail@x', asOf: 2026 } };
  const unknown = await client.evaluate(atom);
  assert.deepEqual([unknown.answer, unknown.bindings, unknown.derivation.claims], ['unknown', [], []]);
  reply = { ...yes, variables: ['x'], answers: [{ x: U(5) }, { x: U(3) }] };
  const which = await client.evaluate({ ...atom, args: [atom.args[0], { kind: 'Variable', name: 'x' }] });
  assert.deepEqual(which.bindings, [{ x: U(5) }, { x: U(3) }]);
  assert.deepEqual(which.variables, ['x']);
});

test('a refused construct is an answer (unknown, refused, with diagnostics), not an exception', async () => {
  const refused = { decision: 'unsupported', truth: 'unknown', atoms: [], claimsConsulted: [], diagnostics: [{ code: 'G001', message: 'ForAll without a domain' }] };
  const { client } = recordingClient(() => refused);
  const out = await client.evaluate({ kind: 'ForAll', variable: { kind: 'Variable', name: 'x' }, body: atom });
  assert.deepEqual([out.answer, out.refused, out.diagnostics[0].code], ['unknown', true, 'G001']);
  assert.equal((await recordingClient(() => yes).client.evaluate(atom)).refused, false);
});

test('a 400 becomes a typed KsgEvaluateError with a code per refusal', async () => {
  const cases = [
    ['entailment is true or { asOf: integer year, scales: { name: [levels, low to high] } }', 'KSG_EVALUATE_BAD_ENTAILMENT'],
    ['record is not available with entailment yet: an entailment answer rests on steps (part_of, is_a, broader) a Derivation does not record', 'KSG_EVALUATE_RECORD_REFUSED'],
    ['ir or propositionRevisionUuid is required', 'KSG_EVALUATE_IR_REQUIRED'],
    ['Unknown node kind: Banana', 'KSG_EVALUATE_BAD_REQUEST']
  ];
  for (const [error, code] of cases) {
    const { client } = recordingClient(() => [{ error }, 400]);
    await assert.rejects(client.evaluate(atom, { asOf: 2026 }), (err) => {
      assert.ok(err instanceof KsgEvaluateError, `${code}: KsgEvaluateError`);
      assert.ok(err instanceof Error);
      assert.equal(err.status, 400);
      assert.equal(err.code, code);
      assert.equal(err.message, error);
      assert.deepEqual(err.body, { error });
      return true;
    });
  }
});

test('other failures keep their shape (a 403 is the route\'s, not an evaluate error); a missing formula fails before any call', async () => {
  const { client, calls } = recordingClient(() => [{ error: 'token owner mismatch' }, 403]);
  await assert.rejects(client.evaluate(atom), (err) => !(err instanceof KsgEvaluateError) && err.status === 403);
  await assert.rejects(client.evaluate(null), (err) => err instanceof KsgEvaluateError && err.code === 'KSG_EVALUATE_IR_REQUIRED' && err.status === null);
  assert.equal(calls.length, 1);
});

test('evaluateLogicIr passes entailment through unchanged (raw route shape)', async () => {
  const { client, calls } = recordingClient(() => yes);
  const raw = await client.evaluateLogicIr({ ir: atom, entailment: { asOf: 2026 } });
  assert.deepEqual(calls[0].body.entailment, { asOf: 2026 });
  assert.deepEqual(raw, yes);
  await client.evaluate_logic_ir({ ir: atom, entailment: true });
  assert.equal(calls[1].body.entailment, true);
  await client.evaluateLogicIr({ ir: atom });
  assert.equal('entailment' in calls[2].body, false);
});
