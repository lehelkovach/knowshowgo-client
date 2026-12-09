// K5: private stays private. A second account cannot read the first account's
// private fact, and a revoked token stops working.
import { MCP_URL, TAG, token, connect, call, show } from './lib.mjs';

const subject = `Example Widget ${TAG}`;
const a = token('KSG_API_TOKEN');
const b = token('KSG_API_TOKEN_B');
const api = MCP_URL.replace(/\/mcp$/, '');

const alice = await connect(a, 'account-a');
await call(alice, 'remember', { text: `${subject} is stored in Bin 7.`, claims: [{ subject, predicate: 'stored_in', object: 'Bin 7' }], agent: 'account-a' });
show('account A asks', (await call(alice, 'ask', { subject, predicate: 'stored_in' })).state);
await alice.close();

const bob = await connect(b, 'account-b');
show('account B asks', (await call(bob, 'ask', { subject, predicate: 'stored_in' })).state);
await bob.close();

// A short-lived token for account A, revoked at once (the same as revoking one
// on the developer docs page).
const mint = await fetch(`${api}/api2.0/auth/tokens`, {
  method: 'POST',
  headers: { 'content-type': 'application/json', Authorization: `Bearer ${a}` },
  body: JSON.stringify({ label: `example ${TAG}`, ttlDays: 1 })
});
const { token: temporary, record } = await mint.json();
show('minted', { status: mint.status, tokenHint: record?.tokenHint });
const revoke = await fetch(`${api}/api2.0/auth/tokens/${record.jti}/revoke`, { method: 'POST', headers: { Authorization: `Bearer ${a}` } });
show('revoked', revoke.status);

try {
  await connect(temporary, 'revoked');
  show('revoked token', 'still works (unexpected)');
} catch (error) {
  show('revoked token', error?.code === 401 ? 'refused (401)' : `refused: ${error?.message}`);
}
