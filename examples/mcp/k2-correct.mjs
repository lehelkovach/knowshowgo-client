// K2: correct the fact; the new value is current and the old one is kept as history.
import { TAG, token, connect, call, show } from './lib.mjs';

const subject = `Example Widget ${TAG}`;
const a = token();

const agent = await connect(a, 'agent-one');
await call(agent, 'remember', { text: `${subject} is stored in Bin 7.`, claims: [{ subject, predicate: 'stored_in', object: 'Bin 7' }], agent: 'agent-one' });
await call(agent, 'correct', { text: `Actually, ${subject} moved to Bin 9.`, claims: [{ subject, predicate: 'stored_in', object: 'Bin 9' }], agent: 'agent-one' });
await agent.close();

const reader = await connect(a, 'agent-two');
const now = await call(reader, 'ask', { subject, predicate: 'stored_in' });
show('current', { state: now.state, object: now.object });
show('history', now.history.map((h) => ({ object: h.object, supersededByObject: h.supersededByObject })));
const old = await call(reader, 'ask', { subject, predicate: 'stored_in', object: 'Bin 7' });
show('old value', { state: old.state, reason: old.reason, supersededBy: old.supersededBy.map((s) => s.object) });
await reader.close();
