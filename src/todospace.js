/**
 * What cici finds, as tasks at a todospace instance (https://github.com/curtcox/todospace). A finding is one task while it is
 * open. cici finishes the task when it no longer finds the problem. A missed problem is a question, and its answer comes back.
 */
import { execFile } from 'node:child_process';
import { onePerCause } from './causes.js';
import { openResponses } from './quiet.js';

/** The answers a missed problem can have, as `cici answer` takes them. Each is also how the answer is kept. */
const CHOICES = { check: 'A check was added', whyNot: 'No check is worth adding' };
/** States in which nobody will answer any more. */
const OVER = new Set(['done', 'cancelled', 'failed']);
/** The most tasks todospace takes in one call, and the longest title and answer. */
const AT_ONCE = 100, TITLE = 200, ANSWER = 2000;
const cut = (text, longest) => [...text.replace(/\s+/g, ' ').trim()].slice(0, longest).join('');

/** What the dba command says to send with one request. Its proof is good for no other. */
const signed = profile => (method, url) => new Promise((resolve, reject) => {
  execFile('dba', [...(profile ? ['--profile', profile] : []), 'headers', method, url], (error, stdout, stderr) => {
    if (error) return reject(new Error(error.code === 'ENOENT' ? 'There is no dba command to sign in to todospace with' : `dba did not sign the call to todospace: ${cut(stderr, 300)}`));
    resolve(Object.fromEntries(stdout.split('\n').filter(l => l.includes(': ')).map(l => [l.slice(0, l.indexOf(': ')).toLowerCase(), l.slice(l.indexOf(': ') + 2).trim()])));
  });
});

/** Calls an instance, in one organization. `TODOSPACE_AS` is a name in a local one, where nobody signs in. */
export function todospace({ url, env = process.env, fetch = globalThis.fetch }) {
  const organization = env.TODOSPACE_ORG;
  if (!organization) throw new Error('Which organization at todospace? Set TODOSPACE_ORG');
  const sign = env.TODOSPACE_AS ? async () => ({ authorization: `LocalDev ${env.TODOSPACE_AS}` }) : signed(env.TODOSPACE_DBA);
  return async function call(method, path, body) {
    const to = `${url}/v1/organizations/${organization}/${path}`;
    const response = await fetch(to, { method, headers: { ...(await sign(method, to)), ...(body && { 'content-type': 'application/json' }) }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(30_000) });
    const answer = await response.json().catch(() => null);
    if (!response.ok) throw Object.assign(new Error(`todospace answered ${response.status}${answer?.error?.message ? `: ${cut(answer.error.message, 300)}` : ''}`), { reason: answer?.error?.reason, state: answer?.error?.state });
    return answer;
  };
}

/** A finding as a task. What tells it from others is the response's key, so reporting it twice makes one task. */
export function taskFor(r, { repo, queue, needs = [], responses, misses, report }) {
  const miss = r.finding === 'missed' ? misses.find(m => m.subject === r.subject && !m.answer) : null, { do: what, why } = responses[r.finding];
  const at = miss?.failedAt ? `\nhttps://github.com/${repo}/commit/${miss.failedAt} broke ${miss.jobs.join(', ')}, which passed at ${miss.passedAt.slice(0, 8)}.` : '';
  return {
    title: cut(`${r.finding}: ${r.subject}`, TITLE),
    body: `${cut(r.detail, ANSWER)}.${at}\n${what}. ${why}.\nFound by cici in ${repo}${report ? `: ${report}` : ''}. ${miss ? 'cici keeps the answer: say which check, or why none.' : 'cici finishes this task once it no longer finds the problem.'}`,
    queue, needs, tags: ['cici'], ...(r.action === 'now' && { importance: 4 }), ...(miss && { asks: { choices: Object.values(CHOICES) } }),
    external: { source: `https://github.com/${repo}`, id: r.key }
  };
}

/** The answer that whoever did a task gave, as `cici answer` keeps one. Any answer but "no check" names a check. */
export function answerFrom(attempts) {
  const done = attempts.find(a => a.outcome === 'done'), result = done?.result;
  if (!result) return null;
  const said = cut(result.text ?? done.notes ?? '', ANSWER) || result.choice, kind = result.choice === CHOICES.whyNot ? 'whyNot' : 'check';
  return { [kind]: said, at: done.ended_at };
}

const finishedAlready = error => error.reason === 'finished';

/**
 * Brings a repository's tasks in step with its findings. Returns the records that changed, also when a call failed: what was
 * reported before that is known then, and the next time goes on from there.
 * @returns {Promise<{records: object[], lines: string[], problems: string[]}>}
 */
export async function tell({ repo, records, analysis, settings, responses, policy, now, call, dryRun = false }) {
  const all = records.filter(r => r.kind === 'response'), misses = records.filter(r => r.kind === 'miss'), at = new Date(now).toISOString();
  const changed = new Map(), lines = [], problems = [], keep = r => changed.set(r.key, r), would = dryRun ? 'would be ' : '';
  const attempt = async (what, work) => { try { await work(); } catch (error) { problems.push(`${repo}: ${what}: ${error.message}`); } };

  for (const r of all.filter(r => r.told && !r.told.finishedAt)) {
    const miss = r.finding === 'missed' ? misses.find(m => m.subject === r.subject) : null;
    // A question stays open until someone answers it, even when the report no longer lists it.
    if (miss && !miss.answer) await attempt(r.subject, async () => {
      const { state } = await call('GET', `tasks/${r.told.task}`);
      if (!OVER.has(state)) return;
      const answer = state === 'done' ? answerFrom((await call('GET', `tasks/${r.told.task}/attempts?limit=20`)).attempts) : null;
      lines.push(`${repo}: ${would}${answer ? 'answered' : 'closed without an answer'}: ${r.subject}`);
      if (answer) keep({ ...miss, answer });
      keep({ ...r, told: { ...r.told, finishedAt: at } });
    });
    else if (r.closedAt) await attempt(r.subject, async () => {
      const result = miss && { choice: miss.answer.check ? CHOICES.check : CHOICES.whyNot, text: miss.answer.check ?? miss.answer.whyNot };
      if (!dryRun) await call('POST', `tasks/${r.told.task}/done`, { notes: miss ? 'Answered in cici.' : 'cici no longer finds this.', ...(result && { result }) }).catch(error => { if (!finishedAlready(error)) throw error; });
      lines.push(`${repo}: ${would}finished: ${r.finding}: ${r.subject}`);
      keep({ ...r, told: { ...r.told, finishedAt: at } });
    });
  }

  // Jobs that fail for one cause are one task. When the jobs change but one of them was reported, that task is still theirs.
  const fresh = onePerCause(openResponses(analysis, { policy, now }).act, analysis.red).filter(r => !(r.group ?? [r]).some(one => one.told));
  for (let i = 0; i < fresh.length; i += AT_ONCE) await attempt('reporting', async () => {
    const some = fresh.slice(i, i + AT_ONCE), tasks = some.map(r => taskFor(r, { repo, responses, misses, report: settings.report, ...settings.repos[repo] }));
    const { created } = dryRun ? { created: [] } : await call('POST', 'tasks', { tasks });
    some.forEach((r, n) => {
      lines.push(`${repo}: ${would}reported: ${tasks[n].title}`);
      const own = all.find(one => one.key === r.key);
      if (created[n]) keep({ ...own, told: { task: created[n].id, at, finishedAt: null } });
    });
  });
  return { records: dryRun ? [] : [...changed.values()], lines, problems };
}
