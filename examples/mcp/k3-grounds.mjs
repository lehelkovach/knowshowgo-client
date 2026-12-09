// K3: answer on grounds. The answer names the stored claims it rests on; a claim
// nothing stored supports is not passed as true.
import { TAG, token, connect, call, show } from './lib.mjs';

const subject = `Example Widget ${TAG}`;
const a = token();

const agent = await connect(a, 'agent-one');
await call(agent, 'remember', { text: `${subject} is stored in Bin 9.`, claims: [{ subject, predicate: 'stored_in', object: 'Bin 9' }], agent: 'agent-one' });

const answer = await call(agent, 'ask', { subject, predicate: 'stored_in' });
show('grounds', answer.supporting.map((c) => ({ object: c.props.object, statedBy: c.props.provenance.statedBy, sourceMemoryId: c.props.provenance.sourceMemoryId })));

// Check a drafted answer claim by claim. `answer.subject` is the subject's uuid,
// so the check is about this widget and no other with a similar name.
const verdict = await call(agent, 'verify_answer', {
  claims: [
    { subject: answer.subject, predicate: 'stored_in', object: 'Bin 9' },
    { subject: answer.subject, predicate: 'stored_in', object: 'Bin 3' },
    { subject: answer.subject, predicate: 'painted', object: 'red' }
  ]
});
show('verdict', verdict.verdict);
show('per claim', verdict.claims.map((c) => ({ predicate: c.predicate, object: c.object, status: c.status })));
await agent.close();
