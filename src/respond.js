/**
 * What to do about each kind of finding. Like every policy these are guesses: cici.json can change them, and the
 * report says when a response is not working.
 */
import { plural } from './plural.js';
import { makeRecord } from './records.js';
import { DAY } from './time.js';

const RESPONSES = {
  'red': { action: 'now', do: 'Fix it before other work', why: 'Everything built on a broken main is harder to trust', wrongIf: 'Fixes at once are often undone or hurried' },
  'always-red': { action: 'now', do: 'Fix it, or remove it and say why', why: 'A check that always fails hides every new failure behind it', wrongIf: 'These recover without anyone acting' },
  'missed': { action: 'now', do: 'Find a cheaper check that would have caught it, and add it or say why not', why: 'What got through once gets through again', wrongIf: 'The checks added this way never fail' },
  'flaky': { action: 'task', do: 'Remove the cause. Running it again is not a repair', why: 'It teaches everyone to ignore failures, but blocks nobody today', wrongIf: 'Real failures were taken for this flake' },
  'order-dependent': { action: 'task', do: 'Give the test its own state', why: 'It stops tests being run by themselves, in parallel or in a better order', wrongIf: 'These are never what makes selection or speed worse' },
  'collides': { action: 'task', do: 'Give the test its own files, ports and names', why: 'It fails when tests run at the same time', wrongIf: 'Running tests at the same time stops being useful' },
  'slow': { action: 'task', do: 'Make it faster without checking less', why: 'Every run after this pays for it', wrongIf: 'It is rarely selected, so it costs almost nothing' },
  'repeats': { action: 'task', do: 'Skip it when nothing changed, and check outside inputs separately', why: 'It costs time and tells nothing', wrongIf: 'Repeats find real changes from outside' },
  'worse': { action: 'task', do: 'Find what changed, in the normal order of work', why: 'Slow drift is real but not urgent', wrongIf: 'Drift left alone keeps getting worse' }
};

export function responsePolicy(overrides = {}) {
  const all = structuredClone(RESPONSES);
  for (const [name, o] of Object.entries(overrides)) {
    if (!Object.hasOwn(all, name)) throw new Error(`cici.json: unknown response "${name}"`);
    if (!['now', 'task', 'none'].includes(o?.action) || !o.why) throw new Error(`cici.json: response "${name}" needs an "action" (now, task or none) and a "why"`);
    Object.assign(all[name], o);
  }
  return all;
}

/** Everything wrong now, each with a name that stays the same from day to day. */
export function currentFindings(a, { policy, now }) {
  const found = new Map(), recent = new Date(now - policy.missDays * DAY).toISOString();
  const add = (finding, subject, detail) => found.has(`${finding}/${subject}`) || found.set(`${finding}/${subject}`, { id: `${finding}/${subject}`, finding, subject, detail });
  for (const w of a.red) for (const j of w.jobs) add(j.always ? 'always-red' : 'red', `${w.workflow}: ${j.name}`, `failing since ${j.since.slice(0, 10)}${j.step ? `, ${j.before.length ? 'now ' : ''}at "${j.step}"${j.before.length ? ` since ${j.stepSince.slice(0, 10)}` : ''}` : ''}`);
  for (const f of a.testFindings) add(f.finding, f.test, `${f.detail}${f.state?.length ? `; perhaps through ${f.state.join(', ')}` : ''}`);
  for (const j of a.unstable.jobs) add('flaky', `${j.workflow}: ${j.name}`, `failed ${j.failed} of ${j.runs} runs on the same commit`);
  for (const t of a.tests.unstable) add('flaky', t.test, `failed on ${plural(t.commits, 'commit')} where it also passed, last on ${t.last.slice(0, 10)}`);
  for (const r of a.repeats.filter(r => r.current)) add('repeats', r.workflow, `${r.runs} runs of ${r.commit.slice(0, 8)}`);
  for (const t of a.trends) for (const i of t.items) if (i.verdict === 'worse') add('worse', `${t.workflow}: ${i.name}`, 'worse than the period before');
  for (const m of a.misses.filter(m => !m.answer && m.at >= recent)) add('missed', m.subject, m.detail);
  return [...found.values()];
}

/** New and changed response records: opened when a finding appears, closed when it is gone or its response is switched off. */
export function respond({ repo, records, findings, responses, now }) {
  const at = new Date(now).toISOString(), open = new Map(records.filter(r => r.kind === 'response' && !r.closedAt).map(r => [r.id, r]));
  const wanted = findings.filter(f => responses[f.finding].action !== 'none'), ids = new Set(wanted.map(f => f.id)), out = [];
  for (const f of wanted) {
    const known = open.get(f.id), { action } = responses[f.finding];
    if (known) { if (known.detail !== f.detail || known.action !== action) out.push({ ...known, detail: f.detail, action }); }
    else out.push(makeRecord('response', { repo, at, id: `${f.id}/${at}` }, { ...f, action, closedAt: null, ms: null }));
  }
  for (const [id, r] of open) if (!ids.has(id)) out.push({ ...r, closedAt: at, ms: now - Date.parse(r.at) });
  return out;
}

/** Responses that have had long enough to work and did not. */
export function proposals(records, { policy, now }) {
  const late = policy.responseDays * DAY;
  return [...Map.groupBy(records.filter(r => r.kind === 'response'), r => r.finding)].flatMap(([finding, list]) => {
    const stuck = list.filter(r => !r.closedAt && now - Date.parse(r.at) > late);
    if (!stuck.length || stuck.length * 2 < list.length) return [];
    const action = stuck[0].action;
    return [`"${finding}": ${stuck.length} of ${list.length} still open after ${policy.responseDays} days. ${action === 'task' ? 'Treat it as work to do now, or accept it and set the action to none.' : 'Doing it now is not happening. Choose: remove the check, or make time for it.'}`];
  });
}
