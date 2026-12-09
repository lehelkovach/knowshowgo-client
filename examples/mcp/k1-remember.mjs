// K1: an agent stores a fact; a NEW connection reads it back with its source and date.
import { TAG, token, connect, call, show } from './lib.mjs';

const subject = `Example Widget ${TAG}`;
const a = token();

const writer = await connect(a, 'agent-one');
const stored = await call(writer, 'remember', {
  text: `${subject} is stored in Bin 7.`,
  claims: [{ subject, predicate: 'stored_in', object: 'Bin 7' }],
  agent: 'agent-one'
});
show('stored', { ok: stored.ok, memoryId: stored.memoryId });
await writer.close();

const reader = await connect(a, 'agent-two'); // a fresh session
const answer = await call(reader, 'ask', { subject, predicate: 'stored_in' });
const { provenance } = answer.supporting[0].props;
show('read back', { state: answer.state, object: answer.object, statedBy: provenance.statedBy, statedAt: provenance.statedAt, sourceMemoryId: provenance.sourceMemoryId });
await reader.close();
