// K4: save the steps of a finished task; a new agent finds and reuses them; the run is recorded.
import { TAG, token, connect, call, show } from './lib.mjs';

const goal = `renew a library book on library.example (${TAG})`;
const a = token();

const first = await connect(a, 'agent-one');
const saved = await call(first, 'save_procedure', {
  goal,
  site: 'https://library.example/account',
  steps: [
    { title: 'Open the account page', tool: 'web.open', payload: { url: 'https://library.example/account' } },
    { title: 'Sign in', tool: 'web.fill', payload: { username: '{{username}}', password: '{{password}}' } },
    { title: 'Press Renew on the book', tool: 'web.click', payload: { text: 'Renew' } }
  ],
  inputs: ['username', 'password']
});
const procedureUuid = saved.procedure_uuid;
show('saved', { procedureUuid, steps: saved.dagJson.steps.length });
await first.close();

const second = await connect(a, 'agent-two'); // a different agent, later
const trusted = await call(second, 'search_procedures', { query: goal });
show('trusted hits', trusted.results?.length ?? trusted.hits?.length ?? 0);
const found = await call(second, 'search_procedures', { query: goal, include: 'drafts' });
const hits = found.results ?? found.hits ?? [];
const hit = hits.find((h) => h.uuid === procedureUuid);
show('found with drafts', { uuid: hit?.uuid, trusted: hit?.trusted, steps: (typeof hit?.props?.dagJson === 'string' ? JSON.parse(hit.props.dagJson) : hit?.props?.dagJson)?.steps?.length });

const run = await call(second, 'record_procedure_run', { procedure_uuid: procedureUuid, ok: true, verified_by: 'page' });
show('run recorded', { ok: run.ok, status: run.status ?? run.procedure?.status });
const evaluation = await call(second, 'procedure_evaluation', { id: procedureUuid });
show('evaluation', { runs: evaluation.procedure.runs, verifiedSuccesses: evaluation.procedure.verifiedSuccesses, state: evaluation.versions[0].state });
await second.close();
