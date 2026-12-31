/** Renders the one-page report as Markdown, which GitHub shows without any hosting. */
import { byCause, onePerCause, together } from './causes.js';
import { median } from './median.js';
import { passed } from './outcomes.js';
import { plural } from './plural.js';
import { openResponses } from './quiet.js';
import { proposals, responsePolicy } from './respond.js';
import { DAY } from './time.js';

/** Names come from other repositories, so nothing in them may act as markup. */
export const text = (s, length = 160) => String(s).replace(/[\r\n]+/g, ' ').slice(0, length).replace(/[\\`*_{}[\]<>|#~]/g, c => `&#${c.charCodeAt(0)};`);
export function duration(ms) {
  if (ms == null) return 'none';
  if (ms < 60_000) return `${Math.round(ms / 100) / 10} s`;
  if (ms < 3_600_000) return `${Math.round(ms / 6000) / 10} min`;
  if (ms < 3 * DAY) return `${Math.round(ms / 360_000) / 10} h`;
  return `${Math.round(ms / DAY)} days`;
}
const day = iso => iso.slice(0, 10);
const dateTime = iso => iso.slice(0, 16).replace('T', ' ');
const percent = x => (x == null ? 'none' : `${Math.round(x * 100)}%`);
const inARow = (n, word) => (n === 1 ? `1 ${word}` : `${n} ${word}s in a row`);
const hours = ms => (ms < 3_600_000 ? duration(ms) : `${Math.round(ms / 3_600_000)} h`);
const table = (head, rows) => [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...rows.map(r => `| ${r.join(' | ')} |`), ''];

/** The step a job fails at. When it failed elsewhere before, that was another problem, so the two get a date each. */
const where = ({ step, stepSince, before }) => (!step ? '' : !before.length ? `, at "${text(step)}"`
  : `, now at "${text(step)}" since ${day(stepSince)}, and before that at ${before.length === 1 ? `"${text(before[0])}"` : `${before.length} other steps`}`);

/** What is red in use comes first, and then the same for quiet repositories. */
function red(repos) {
  const [inUse, apart] = [redIn(repos.filter(({ a }) => !a.quiet)), redIn(repos.filter(({ a }) => a.quiet))];
  return [...(inUse.length ? inUse : ['Nothing is red.', '']), ...(apart.length ? ['**In quiet repositories:**', '', ...apart] : [])];
}

function redIn(repos) {
  const all = repos.flatMap(({ repo, a }) => a.red.map(r => ({ repo, ...r })));
  return all.sort((a, b) => (a.since < b.since ? -1 : 1)).flatMap(r => [
    `**${text(r.repo)}: ${text(r.workflow)}** has failed ${inARow(r.streak, 'run')} since ${day(r.since)}${r.neverPassed ? ', and has never passed in the recorded history' : ''}. It last ran on ${day(r.last)}.`, '',
    ...byCause(r.jobs).slice(0, 8).map(jobs => (jobs.length > 1 ? `- ${groupOf(jobs)}` : redJob(jobs[0]))),
    ...(byCause(r.jobs).length > 8 ? [`- and ${byCause(r.jobs).length - 8} more`] : []), ''
  ]);
}

function groupOf(jobs) {
  const { what, since, who } = together(jobs);
  return `**${text(what)}**, since ${day(since)}: ${text(who)}`;
}
const redJob = j => `- ${text(j.name)}: ${j.always ? '**always red**, ' : ''}${inARow(j.streak, 'failure')} since ${day(j.since)}${where(j)}${j.avoided ? `. Since then it passed ${plural(j.avoided, 'time')} without doing that work, which doesn't count` : ''}${j.reports ? '. It has failed only after another job had, so it isn\'t a problem of its own' : ''}`;

const FEW = 'too few runs';
function changes(repos, days) {
  const items = repos.flatMap(({ repo, a }) => a.trends.flatMap(t => t.items.map(i => ({ repo, workflow: t.workflow, ...i }))));
  if (!items.length) return ['No runs in the period.', ''];
  const row = i => {
    const show = i.name === 'pass rate' ? percent : duration, moved = i.verdict === 'better' || i.verdict === 'worse';
    return [text(i.repo), text(i.workflow), i.name, i.runs[0] ? show(i.before) : 'no runs', i.runs[1] ? show(i.after) : 'no runs', moved ? `**${i.verdict}**` : i.verdict];
  };
  const said = items.filter(i => i.verdict !== FEW), few = new Set(items.filter(i => i.verdict === FEW).map(i => `${text(i.repo)}: ${text(i.workflow)}`));
  return [
    ...(said.length ? table(['Repo', 'Workflow', 'Measure', `Previous ${days} days`, `Last ${days} days`, 'Change'], said.map(row)) : ['Nothing has enough runs to compare.', '']),
    ...(few.size ? [`Too few runs to compare: ${[...few].join('; ')}.`, ''] : [])
  ];
}

function tried(repos) {
  const signed = x => (x == null ? 'unknown' : `${x > 0 ? '+' : ''}${Math.round(x * 1000) / 10}%`);
  const rows = repos.flatMap(({ repo, a }) => a.experiments.map(e => [
    text(repo), `\`${e.tried.slice(0, 8)}\` ${text(e.subject)}`, text(e.measure), signed(e.expected), signed(e.change), duration(median(e.before)), duration(median(e.after)), text(e.verdict), e.decision ? `**${text(e.decision.to)}**: ${text(e.decision.why)}` : 'not decided']));
  if (!rows.length) return ['No change has been tried.', ''];
  return [...table(['Repo', 'Change', 'Measure', 'Expected', 'Measured', 'Before', 'After', 'Trial', 'Outcome'], rows), 'Both versions took turns on one machine. Only a change that is better, and checks no less, is kept.', ''];
}

function judged(repos) {
  const rows = repos.filter(({ a }) => a.verdicts.length).map(({ repo, a }) => {
    const n = d => a.verdicts.filter(v => v.decision === d).length, over = to => a.verdicts.filter(v => v.overturned?.to === to).length;
    return [text(repo), a.verdicts.length, n('pass'), n('block'), n('owner'), n('incomplete'), over('pass'), over('block')];
  });
  if (!rows.length) return ['No change has been judged.', ''];
  const flagged = repos.flatMap(({ repo, a }) => a.verdicts.filter(v => v.decision === 'block' || v.decision === 'owner').map(v => ({ repo, ...v }))).slice(-5).reverse();
  // Older verdicts have no concerns. The newest are the ones someone can still act on.
  const concerns = repos.flatMap(({ repo, a }) => a.verdicts.flatMap(v => (v.concerns ?? []).map(c => ({ repo, commit: v.commit, ...c })))), shown = concerns.slice(-5).reverse();
  return [
    ...table(['Repo', 'Commits judged', 'Passed', 'Would block', 'Needs the owner', 'Purpose not judged', 'Wrongly blocked', 'Wrongly passed'], rows),
    'The judge only reports. "Purpose not judged" means no AI reviewer was set up, so only the rules looked at the change. The last two columns count verdicts someone overturned.', '',
    ...flagged.map(v => `- ${text(v.repo)} \`${v.commit.slice(0, 8)}\` ${text(v.subject)}: ${text(v.why)}${v.overturned ? ` (overturned: ${text(v.overturned.why)})` : ''}`), ...(flagged.length ? [''] : []),
    ...(shown.length ? [`**Concerns, which don't block** (${shown.length} of ${concerns.length}):`, '', ...shown.map(c => `- ${text(c.repo)} \`${c.commit.slice(0, 8)}\` ${text(c.why)}`), ''] : [])
  ];
}

function todo(repos, responses, options) {
  const open = repos.flatMap(({ repo, a }) => onePerCause(openResponses(a, options).act, a.red).map(r => ({ repo, ...r })));
  const closed = repos.flatMap(({ a }) => a.responses.filter(r => r.closedAt));
  const lines = [...Map.groupBy(open.sort((x, y) => (x.action === y.action ? (x.at < y.at ? -1 : 1) : x.action === 'now' ? -1 : 1)), r => `${r.repo}\n${r.finding}`).values()].flatMap(g => [
    `- ${g[0].action === 'now' ? '**Now:** ' : ''}${text(g[0].repo)}, ${text(g[0].finding)}. ${responses[g[0].finding].do}:`,
    ...g.slice(0, 5).map(r => `  - ${text(r.subject)} (${text(r.detail)})`), ...(g.length > 5 ? [`  - and ${g.length - 5} more`] : [])
  ]);
  const apart = repos.filter(({ a }) => a.quiet).map(({ repo, a }) => {
    const n = openResponses(a, options).wait.length;
    return `**${text(repo)} is quiet.** Its last new commit was on ${day(a.quiet.since)}, so ${n ? `${plural(n, 'finding')} wait${n === 1 ? 's' : ''} until someone works on it again` : 'nothing here waits for anyone'}.${a.quiet.runs ? ` ${plural(a.quiet.runs, 'run')} since then took ${hours(a.quiet.runnerMs)} of runner time.` : ''}`;
  });
  return [...(lines.length ? lines : ['Nothing.']), '', ...apart.flatMap(line => [line, '']), ...(closed.length ? [`${plural(closed.length, 'finding')} resolved so far, in ${duration(median(closed.map(r => r.ms)))} at the median.`, ''] : [])];
}

/** One line for the whole page. */
function overview(all) {
  const repos = all.filter(({ a }) => !a.quiet), apart = all.length - repos.length;
  const sum = f => repos.reduce((n, { a }) => n + f(a), 0), verdicts = repos.flatMap(({ a }) => a.trends.flatMap(t => t.items.map(i => i.verdict)));
  const count = v => verdicts.filter(x => x === v).length;
  return [`**${sum(a => a.red.length)} of ${plural(sum(a => a.workflows), 'workflow')} red.** ${plural(count('better'), 'measure')} better, ${count('worse')} worse, ${count('same')} the same, ${count(FEW)} with too few runs to say.${apart ? ` Not counting ${apart === 1 ? 'one quiet repository' : `${apart} quiet repositories`}.` : ''}`, ''];
}

function notWorking(repos, policy, now) {
  const suggested = repos.filter(({ a }) => !a.quiet).flatMap(({ repo, a }) => proposals(a.responses, { policy, now }).map(p => `- ${text(repo)}: ${text(p)}`));
  return suggested.length ? ['Responses that are not working:', '', ...suggested, ''] : [];
}

const numbers = repos => [
  ...table(['Repo', 'Recent runs', 'Median time to first failure', 'Median time to a full answer', 'Time spent red', 'Runner time', 'Weighted for price'],
    repos.map(({ repo, a }) => [text(repo), a.recentRuns, duration(a.firstFailureMs), duration(a.trustedMs), percent(a.redShare), hours(a.runnerMs), hours(a.weightedMs)])),
  'Time to a full answer runs from a push to `main` until the last workflow finishes its first attempt. Time spent red is for the repo\'s worst workflow. Weighting uses GitHub\'s price ratios; standard runners are free for public repos.', ''
];

function tests(repos) {
  const results = ({ repo, a: { tests: t } }) => [text(repo),
    Object.entries(t.latest).map(([k, n]) => `${n} ${k}`).join(', ') || 'no test results uploaded',
    t.recorded ? t.unstable.map(u => text(u.test)).join('<br>') || 'none recently' : 'unknown',
    t.slowest.map(x => `${text(x.test)} (${duration(x.ms)})`).join('<br>') || 'unknown'];
  const quality = ({ repo, a: { probe, selection: s } }) => [text(repo),
    probe ? `${probe.independent} of ${probe.probed}` : 'unknown', !probe ? 'all' : probe.scope === 'selected' ? 'unknown' : plural(probe.left, 'file'),
    s.runs ? percent(s.left) : 'not used', s.runs ? plural(s.checked, 'full run') : 'not used', s.checked ? plural(s.missed, 'time') : 'unknown'];
  return [
    ...table(['Repo', 'Latest run', 'Changed result on one commit, recently', 'Slowest'], repos.map(results)),
    ...table(['Repo', 'Independent tests', 'Not yet probed', 'Test files left out by selection', 'Selection checked', 'Selection missed'], repos.map(quality))
  ];
}

function missed(repos, days, now) {
  const row = ({ repo, a }) => {
    const seen = a.misses.filter(m => m.foundBy === 'default branch'), recent = seen.filter(m => Date.parse(m.at) >= now - days * DAY), times = seen.map(m => m.unnoticedMs);
    return [text(repo), recent.length, seen.length, duration(median(times)), seen.length ? duration(Math.max(...times)) : 'none', seen.filter(m => m.answer).length];
  };
  return [...table(['Repo', 'Recent', 'Ever recorded', 'Median time unnoticed, at least', 'Longest', 'Answered'], repos.map(row)),
    'Counted once per commit after which a job stopped passing. The time starts when CI first saw the commit.', ''];
}

function unstable(repos) {
  const rows = repos.flatMap(({ repo, a }) => a.unstable.jobs.map(j => [text(repo), text(j.workflow), text(j.name), `${j.failed} of ${j.runs}`, j.commits]));
  if (!rows.length) return [`None, out of ${repos.reduce((n, { a }) => n + a.unstable.repeated, 0)} times a job ran more than once on a commit.`, ''];
  return [...table(['Repo', 'Workflow', 'Job', 'Failed', 'Commits'], rows), 'Either the job is flaky, or it depends on something outside the repo.', ''];
}

function repeated(repos) {
  const rows = repos.flatMap(({ repo, a }) => a.repeats.map(r => [text(repo), text(r.workflow), `\`${r.commit.slice(0, 8)}\``, r.runs, hours(r.runnerMs), `${day(r.first)} to ${day(r.last)}`]));
  return rows.length ? table(['Repo', 'Workflow', 'Commit', 'Runs', 'Runner time after the first', 'When'], rows) : ['None.', ''];
}

function aiUse(repos) {
  const rows = repos.flatMap(({ a }) => a.costs).map(c => [day(c.at), text(c.purpose), text(c.model), c.tokens.toLocaleString('en-US'), c.usd == null ? 'unknown' : `$${c.usd.toFixed(2)}`]);
  return rows.length ? table(['When', 'For', 'Model', 'Tokens', 'Price'], rows) : ['None recorded.', ''];
}

// Collect is scheduled every six hours. Allow an entire interval for a delayed run.
const COLLECTION_OVERDUE_MS = DAY / 2;

function collectionStatus(repos, now) {
  const rows = repos.map(({ repo, a: { collection: c, lastCompleteAt, completeSince, pendingAttempts } }) => {
    if (!c) return [text(repo), '**Not collected**', 'None', 'None', 'None', 'Unknown'];
    const paused = Date.parse(c.retryAt) > now;
    const overdue = passed(c) && now - Date.parse(lastCompleteAt) >= COLLECTION_OVERDUE_MS;
    const left = Math.max(c.left ?? 0, pendingAttempts.length);
    let status = 'Caught up';
    if (paused) status = `**Paused** until ${dateTime(c.retryAt)} UTC`;
    else if (left || c.scan) status = '**Falling behind**';
    else if (!passed(c)) status = c.retryAt ? '**Awaiting retry**' : '**Incomplete**';
    else if (overdue) status = '**Overdue**';
    const lowerBound = c.scan || c.requests === 0 || pendingAttempts.length || c.problems.some(p => /^At least \d+ runs left/.test(p));
    const waiting = left ? `${lowerBound ? 'At least ' : ''}${left}` : passed(c) && !overdue && !paused ? '0' : 'Unknown';
    return [text(repo), status, dateTime(c.at), lastCompleteAt ? dateTime(lastCompleteAt) : 'None',
      completeSince ? dateTime(completeSince) : 'None', `${waiting}${c.scan ? ' (history scan in progress)' : ''}`];
  });
  return [...table(['Repository', 'Status', 'Latest attempt (UTC)', 'Last full scan through (UTC)', 'First full scan from (UTC)', 'Pending runs'], rows),
    'A scan is overdue after 12 hours. Runs before the first full scan may be missing. Known gaps are listed below.', ''];
}

function runReference(repo, run, attempt) {
  const label = text(`run ${run}${attempt ? `, attempt ${attempt}` : ''}`);
  if (!/^\d+$/.test(run) || (attempt && !/^\d+$/.test(attempt))) return label;
  return `[${label}](https://github.com/${repo}/actions/runs/${run}${attempt ? `/attempts/${attempt}` : ''})`;
}

function expandable(items, name) {
  if (items.length <= 5) return items;
  const more = items.slice(5);
  return [...items.slice(0, 5), '', '<details>', `<summary>Show ${plural(more.length, `more ${name}`)}</summary>`, '', ...more, '', '</details>', ''];
}

function gaps(repos) {
  const found = repos.flatMap(({ repo, a }) => {
    const boundary = !a.collection ? [`- ${a.first ? 'Never collected. Only imported history is available.' : 'No collection recorded.'}`] : [];
    const saved = new Set(a.artifactGaps.map(g => g.message));
    const current = (a.collection?.problems ?? []).filter(p => !saved.has(p)).map(p => `- ${text(p, Infinity)}`);
    const attempts = a.pendingAttempts.map(key => {
      const [, , , run, attempt] = key.split('/');
      return `- ${runReference(repo, run, attempt)} still needs collection`;
    });
    const artifacts = a.artifactGaps.toReversed().map(({ run, attempt, message }) =>
      `- ${runReference(repo, run, attempt)} — ${text(message.replace(/^results of run \d+: /, ''), Infinity)}`);
    const items = [...boundary, ...expandable(current, 'collection problem'), ...expandable(attempts, 'pending attempt'), ...expandable(artifacts, 'result gap')];
    return items.length ? [`**${text(repo)}**`, '', ...items, ''] : [];
  });
  return [...(found.length ? found : ['No specific missing evidence recorded.']), ''];
}

/** @param {{repo: string, a: object}[]} repos analyses @param {object} policy @param {number} now */
export function report(repos, { policy, now, responses = responsePolicy() }) {
  const days = policy.trendDays;
  const sections = {
    'Collection status': collectionStatus(repos, now),
    'Gaps in the evidence': gaps(repos),
    'What to do': [...todo(repos, responses, { policy, now }), ...notWorking(repos, policy, now)],
    'What is red': red(repos),
    'What is getting better or worse': changes(repos, days),
    'What was tried, and whether it helped': tried(repos),
    'The numbers': numbers(repos),
    'Tests': tests(repos),
    'Problems that reached the default branch': missed(repos, days, now),
    'The judge': judged(repos),
    'Jobs that both passed and failed on the same commit, recently': unstable(repos),
    'Runs that repeated a known answer': repeated(repos),
    'AI use': aiUse(repos)
  };
  return [
    '# CI report', '', `Report generated ${dateTime(new Date(now).toISOString())} UTC. "Recent" means the last ${days} days.`, '',
    ...overview(repos), ...Object.entries(sections).flatMap(([title, lines]) => [`## ${title}`, '', ...lines])
  ].join('\n');
}
