/** Renders the one-page report as Markdown, which GitHub shows without any hosting. */
import { median } from './analyze.js';
import { proposals, responsePolicy } from './respond.js';
import { DAY } from './time.js';

/** Names come from other repositories, so nothing in them may act as markup. */
export const text = s => String(s).replace(/[\r\n]+/g, ' ').slice(0, 160).replace(/[\\`*_{}[\]<>|#~]/g, c => `&#${c.charCodeAt(0)};`);
export function duration(ms) {
  if (ms == null) return 'none';
  if (ms < 60_000) return `${Math.round(ms / 100) / 10} s`;
  if (ms < 3_600_000) return `${Math.round(ms / 6000) / 10} min`;
  if (ms < 3 * DAY) return `${Math.round(ms / 360_000) / 10} h`;
  return `${Math.round(ms / DAY)} days`;
}
const day = iso => iso.slice(0, 10);
const percent = x => (x == null ? 'none' : `${Math.round(x * 100)}%`);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const inARow = (n, word) => (n === 1 ? `1 ${word}` : `${n} ${word}s in a row`);
const hours = ms => (ms < 3_600_000 ? duration(ms) : `${Math.round(ms / 3_600_000)} h`);
const table = (head, rows) => [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...rows.map(r => `| ${r.join(' | ')} |`), ''];

function red(repos) {
  const all = repos.flatMap(({ repo, a }) => a.red.map(r => ({ repo, ...r })));
  if (!all.length) return ['Nothing is red.', ''];
  return all.sort((a, b) => (a.since < b.since ? -1 : 1)).flatMap(r => [
    `**${text(r.repo)}: ${text(r.workflow)}** has failed ${inARow(r.streak, 'run')} since ${day(r.since)}${r.neverPassed ? ', and has never passed in the recorded history' : ''}. It last ran on ${day(r.last)}.`, '',
    ...r.jobs.slice(0, 8).map(j => `- ${text(j.name)}: ${j.always ? '**always red**, ' : ''}${inARow(j.streak, 'failure')} since ${day(j.since)}${j.step ? `, at "${text(j.step)}"` : ''}`),
    ...(r.jobs.length > 8 ? [`- and ${r.jobs.length - 8} more`] : []), ''
  ]);
}

function changes(repos, days) {
  const rows = repos.flatMap(({ repo, a }) => a.trends.flatMap(t => t.items.map(i => {
    const show = i.name === 'pass rate' ? percent : duration;
    return [text(repo), text(t.workflow), i.name, i.runs[0] ? show(i.before) : 'no runs', i.runs[1] ? show(i.after) : 'no runs', i.verdict === 'better' || i.verdict === 'worse' ? `**${i.verdict}**` : i.verdict];
  })));
  const said = rows.filter(r => r[5] !== 'too few runs'), few = [...new Set(rows.filter(r => r[5] === 'too few runs').map(r => `${r[0]}: ${r[1]}`))];
  return rows.length ? [...(said.length ? table(['Repo', 'Workflow', 'Measure', `Previous ${days} days`, `Last ${days} days`, 'Change'], said) : ['Nothing has enough runs to compare.', '']), ...(few.length ? [`Too few runs to compare: ${few.join('; ')}.`, ''] : [])] : ['No runs in the period.', ''];
}

const NOT_YET = [['What cici changed, and whether it helped', 'stage 5']];

function judged(repos) {
  const rows = repos.filter(({ a }) => a.verdicts.length).map(({ repo, a }) => {
    const n = d => a.verdicts.filter(v => v.decision === d).length, over = to => a.verdicts.filter(v => v.overturned?.to === to).length;
    return [text(repo), a.verdicts.length, n('pass'), n('block'), n('owner'), n('incomplete'), over('pass'), over('block')];
  });
  if (!rows.length) return ['No change has been judged.', ''];
  const flagged = repos.flatMap(({ repo, a }) => a.verdicts.filter(v => v.decision === 'block' || v.decision === 'owner').map(v => ({ repo, ...v }))).slice(-5).reverse();
  return [
    ...table(['Repo', 'Commits judged', 'Passed', 'Would block', 'Needs the owner', 'Purpose not judged', 'Wrongly blocked', 'Wrongly passed'], rows),
    'The judge only reports. "Purpose not judged" means no AI reviewer was set up, so only the rules looked at the change. The last two columns count verdicts someone overturned.', '',
    ...flagged.map(v => `- ${text(v.repo)} \`${v.commit.slice(0, 8)}\` ${text(v.subject)}: ${text(v.why)}${v.overturned ? ` (overturned: ${text(v.overturned.why)})` : ''}`), ...(flagged.length ? [''] : [])
  ];
}

function todo(repos, responses) {
  const open = repos.flatMap(({ repo, a }) => a.responses.filter(r => !r.closedAt).map(r => ({ repo, ...r })));
  const closed = repos.flatMap(({ a }) => a.responses.filter(r => r.closedAt));
  const lines = [...Map.groupBy(open.sort((x, y) => (x.action === y.action ? (x.at < y.at ? -1 : 1) : x.action === 'now' ? -1 : 1)), r => `${r.repo}\n${r.finding}`).values()].flatMap(g => [
    `- ${g[0].action === 'now' ? '**Now:** ' : ''}${text(g[0].repo)}, ${text(g[0].finding)}. ${responses[g[0].finding].do}:`,
    ...g.slice(0, 5).map(r => `  - ${text(r.subject)} (${text(r.detail)})`), ...(g.length > 5 ? [`  - and ${g.length - 5} more`] : [])
  ]);
  return [...(lines.length ? lines : ['Nothing.']), '', ...(closed.length ? [`${plural(closed.length, 'finding')} resolved so far, in ${duration(median(closed.map(r => r.ms)))} at the median.`, ''] : [])];
}
const missedRow = (repo, a, now, days) => {
  const seen = a.misses.filter(m => m.foundBy === 'default branch'), recent = seen.filter(m => Date.parse(m.at) >= now - days * DAY);
  return [text(repo), recent.length, seen.length, duration(median(seen.map(m => m.unnoticedMs))), seen.length ? duration(Math.max(...seen.map(m => m.unnoticedMs))) : 'none', a.misses.filter(m => m.answer).length];
};

/** @param {{repo: string, a: object}[]} repos analyses @param {object} policy @param {number} now */
export function report(repos, { policy, now, responses = responsePolicy() }) {
  const days = policy.trendDays;
  const unstable = repos.flatMap(({ repo, a }) => a.unstable.jobs.map(j => [text(repo), text(j.workflow), text(j.name), `${j.failed} of ${j.runs}`, j.commits]));
  const repeated = repos.flatMap(({ repo, a }) => a.repeats.map(r => [text(repo), text(r.workflow), `\`${r.commit.slice(0, 8)}\``, r.runs, hours(r.runnerMs), `${day(r.first)} to ${day(r.last)}`]));
  const gaps = repos.flatMap(({ repo, a }) => !a.collection ? [`- ${text(repo)}: never collected; imported history only`] : [
    ...(a.completeSince ? (a.first < a.completeSince ? [`- ${text(repo)}: complete since ${day(a.completeSince)}. Older history was imported and may lack runs`] : []) : [`- ${text(repo)}: no collection has finished without problems yet`]),
    ...a.collection.problems.map(p => `- ${text(repo)}: ${text(p)}`)
  ]);
  const suggested = repos.flatMap(({ repo, a }) => proposals(a.responses, { policy, now }).map(p => `- ${text(repo)}: ${text(p)}`));
  const costs = repos.flatMap(({ a }) => a.costs);
  const redCount = repos.reduce((n, { a }) => n + a.red.length, 0), workflows = repos.reduce((n, { a }) => n + a.workflows, 0);
  const verdicts = repos.flatMap(({ a }) => a.trends.flatMap(t => t.items.map(i => i.verdict)));
  const count = v => verdicts.filter(x => x === v).length;
  return [
    '# CI report', '', `Evidence up to ${new Date(now).toISOString().slice(0, 16).replace('T', ' ')} UTC. "Recent" means the last ${days} days.`, '',
    `**${redCount} of ${plural(workflows, 'workflow')} red.** ${plural(count('better'), 'measure')} better, ${count('worse')} worse, ${count('same')} the same, ${count('too few runs')} with too few runs to say.`, '',
    '## What to do', '', ...todo(repos, responses),
    ...(suggested.length ? ['Responses that are not working:', '', ...suggested, ''] : []),
    '## What is red', '', ...red(repos),
    '## What is getting better or worse', '', ...changes(repos, days),
    '## The numbers', '',
    ...table(['Repo', 'Recent runs', 'Median time to first failure', 'Median time to a full answer', 'Time spent red', 'Runner time', 'Weighted for price'],
      repos.map(({ repo, a }) => [text(repo), a.recentRuns, duration(a.firstFailureMs), duration(a.trustedMs), percent(a.redShare), hours(a.runnerMs), hours(a.weightedMs)])),
    'Time to a full answer runs from a push to `main` until its last workflow finishes. Time spent red is for the repo\'s worst workflow. Weighting uses GitHub\'s price ratios; standard runners are free for public repos.', '',
    '## Tests', '',
    ...table(['Repo', 'Latest run', 'Changed result on one commit', 'Slowest'], repos.map(({ repo, a }) => [text(repo),
      Object.entries(a.tests.latest).map(([k, n]) => `${n} ${k}`).join(', ') || 'no test results uploaded', a.tests.recorded ? a.tests.unstable.map(text).join('<br>') || 'none seen' : 'unknown',
      a.tests.slowest.map(t => `${text(t.test)} (${duration(t.ms)})`).join('<br>') || 'unknown'])),
    ...table(['Repo', 'Independent tests', 'Not yet probed', 'Test files left out by selection', 'Selection checked', 'Selection missed'], repos.map(({ repo, a }) => [text(repo),
      a.probe ? `${a.probe.independent} of ${a.probe.probed}` : 'unknown', a.probe ? plural(a.probe.left, 'file') : 'all',
      a.selection.runs ? percent(a.selection.left) : 'not used', a.selection.runs ? plural(a.selection.checked, 'full run') : 'not used', a.selection.checked ? plural(a.selection.missed, 'time') : 'unknown'])),
    '## Problems that reached the default branch', '',
    ...table(['Repo', 'Recent', 'Ever recorded', 'Median time unnoticed, at least', 'Longest', 'Answered'], repos.map(({ repo, a }) => missedRow(repo, a, now, days))),
    'Counted once per commit after which a job stopped passing. The time starts when CI first saw the commit.', '',
    '## The judge', '', ...judged(repos),
    '## Jobs that both passed and failed on the same commit, recently', '',
    ...(unstable.length ? [...table(['Repo', 'Workflow', 'Job', 'Failed', 'Commits'], unstable), 'Either the job is flaky, or it depends on something outside the repo.', ''] : [
      `None, out of ${repos.reduce((n, { a }) => n + a.unstable.repeated, 0)} times a job ran more than once on a commit.`, '']),
    '## Runs that repeated a known answer', '',
    ...(repeated.length ? table(['Repo', 'Workflow', 'Commit', 'Runs', 'Runner time after the first', 'When'], repeated) : ['None.', '']),
    '## Not measured yet', '', ...NOT_YET.map(([what, when]) => `- ${what}: ${when}`), '',
    '## AI use', '', ...(costs.length ? table(['When', 'For', 'Model', 'Tokens', 'Price'], costs.map(c => [day(c.at), text(c.purpose), text(c.model), c.tokens.toLocaleString('en-US'), c.usd == null ? 'unknown' : `$${c.usd.toFixed(2)}`])) : ['None recorded.', '']),
    '## Gaps in the evidence', '', ...(gaps.length ? gaps : ['None known.']), ''
  ].join('\n');
}
