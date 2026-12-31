import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyze, redMs } from '../src/analyze.js';
import { policyValues } from '../src/policy.js';
import { costRecord } from '../src/records.js';
import { report, text } from '../src/report.js';
import { fromTestRun } from '../src/uploads.js';
import { at, policy, run } from './helpers.js';

const look = (records, now = at(30)) => analyze(records, { policy, now: Date.parse(now) });

test('red means the newest real answer failed; a cancelled run neither breaks nor extends the streak', () => {
  const a = look([run(1, { x: 'success' }), run(2, { x: 'failure' }), run(3, { x: 'cancelled' }, { conclusion: 'cancelled' }), run(4, { x: 'failure' })]);
  assert.equal(a.red[0].streak, 2);
  assert.equal(a.red[0].since, at(2));
  assert.equal(a.red[0].neverPassed, false);
  assert.deepEqual(look([run(1, { x: 'failure' }), run(2, { x: 'success' })]).red, []);
});

test('a late retry of an older workflow run cannot change current red status', () => {
  const older = run(20, { x: 'success' }), broken = run(21, { x: 'failure' });
  const retry = (r, outcome) => ({ ...run(25, { x: outcome }, { id: r.run, commit: r.commit, attempt: 2 }), createdAt: r.createdAt });
  const baseline = look([older, broken]);
  const afterOldPass = look([older, broken, retry(older, 'success')]);
  assert.deepEqual(afterOldPass.red, baseline.red);
  assert.equal(afterOldPass.redShare, baseline.redShare);
  assert.deepEqual(look([older, run(21, { x: 'success' }), retry(older, 'failure')]).red, []);
  assert.deepEqual(look([older, broken, retry(broken, 'success')]).red, []);
});

test('an always-red job is told apart from the one that broke today', () => {
  const [red] = look([run(1, { old: 'failure', fresh: 'success' }), run(2, { old: 'failure', fresh: 'success' }), run(3, { old: 'failure', fresh: 'failure' })]).red;
  assert.deepEqual(red.jobs.map(j => [j.name, j.streak, j.always]), [['old', 3, true], ['fresh', 1, false]]);
});

test('time spent red counts only the part inside the window', () => {
  const runs = [run(1, { x: 'failure' }), run(3, { x: 'success' }), run(5, { x: 'failure' })];
  const end = d => Date.parse(at(d)) + 60_000;
  assert.equal(redMs(runs, Date.parse(at(1)), end(6)), 3 * 86_400_000);
  assert.equal(redMs(runs, end(2), end(4)), 86_400_000);
});

test('time spent red uses completion times and ignores superseded answers', () => {
  const from = Date.parse(at(1)), end = Date.parse(at(5));
  const older = run(1, { x: 'failure' }, { end: at(4) });
  assert.equal(redMs([older, run(2, { x: 'success' })], from, end), 0, 'an old failure arrives after the newer pass');
  assert.equal(redMs([older, run(2, { x: 'failure' }, { end: at(3) })], from, end), 2 * 86_400_000, 'the newer failure arrives first');
  assert.equal(redMs([run(1, { x: 'failure' }, { end: at(2) }), run(3, { x: 'success' }, { end: at(4) })], from, end), 2 * 86_400_000, 'the old answer counts until a newer one arrives');
});

test('time to a full answer measures the original push workflows before any reruns', () => {
  const ci = run(20, { x: 'success' });
  const deploy = run(20, { x: 'success' }, { id: 2, name: 'Deploy', start: at(20, 0, 2) });
  const retry = { ...run(25, { x: 'success' }, { id: ci.run, commit: ci.commit, attempt: 2 }), createdAt: ci.createdAt };
  assert.equal(look([ci, deploy, retry]).trustedMs, 180_000);
});

test('a job that passes and fails on one commit is unstable; a retry does not hide it', () => {
  const a = look([run(20, { x: 'failure' }, { id: 1 }), run(20, { x: 'success' }, { id: 1, attempt: 2 }), run(21, { x: 'success' })]);
  assert.deepEqual(a.unstable, { jobs: [{ workflow: 'CI', name: 'x', commits: 1, failed: 1, runs: 2 }], repeated: 1 });
});

test('older recorded retries do not count carried-over jobs as new work', () => {
  const first = run(20, { test: 'failure', lint: 'success' });
  const retry = run(25, { test: 'success' }, { id: first.run, commit: first.commit, attempt: 2 });
  retry.jobs.push({ ...first.jobs[1], id: 4 });
  retry.runnerMs += first.jobs[1].ms;
  retry.weightedMs += first.jobs[1].ms;
  const a = look([first, retry]);
  assert.deepEqual([a.runnerMs, a.weightedMs, a.unstable.repeated], [180_000, 180_000, 1]);
  assert.deepEqual(a.unstable.jobs.map(j => j.name), ['test']);
});

test('latest test results use only the latest attempt and still show flakes in the history', () => {
  const upload = (day, attempt, job, outcome, ms) => fromTestRun(run(day, { x: 'success' }, { id: 1, attempt, commit: 'c1' }), job, {
    selection: {}, results: [{ suite: 'unit', test: 't', outcome, ms }]
  });
  const first = upload(19, 1, 'cici-results-linux', 'failed', 3000);
  const second = [...upload(20, 2, 'cici-results-linux', 'passed', 1000), ...upload(20, 2, 'cici-results-macos', 'passed', 2000)];
  const a = look([...first, ...second]);
  assert.deepEqual(a.tests, {
    recorded: 3, latest: { passed: 2 }, unstable: [{ test: 't', commits: 1, last: at(19) }], slowest: [{ test: 't', ms: 2000 }, { test: 't', ms: 1000 }]
  });
  assert.deepEqual(look(first.map(({ attempt, ...r }) => r)).tests.latest, { failed: 1 }, 'older records can omit the attempt');
});

test('a late rerun of old code does not replace newer test results', () => {
  const first = run(19, { x: 'failure' }), newest = run(20, { x: 'success' });
  const retry = { ...run(25, { x: 'success' }, { id: first.run, commit: first.commit, attempt: 2 }), createdAt: first.createdAt };
  const upload = (r, results) => [r, ...fromTestRun(r, 'cici-results', { selection: {}, results })];
  const olderTest = { suite: 'unit', test: 'old', outcome: 'failed', ms: 100 };
  const records = [...upload(first, [olderTest]), ...upload(newest, [{ suite: 'unit', test: 'current', outcome: 'passed', ms: 20 }]),
    ...upload(retry, [{ ...olderTest, outcome: 'passed' }])];
  const a = look(records);
  assert.deepEqual(a.tests, {
    recorded: 3, latest: { passed: 1 }, unstable: [{ test: 'old', commits: 1, last: at(19) }], slowest: [{ test: 'current', ms: 20 }]
  });
});

test('trends need enough runs, and say which way is better', () => {
  const week = (from, minutes, n = 5) => Array.from({ length: n }, (_, i) => run(from + i, { x: 'success' }, { end: new Date(Date.parse(at(from + i)) + minutes * 60_000).toISOString() }));
  const verdict = records => look(records).trends[0].items[0].verdict;
  assert.equal(verdict([...week(3, 10), ...week(17, 5)]), 'better');
  assert.equal(verdict([...week(3, 5), ...week(17, 10)]), 'worse');
  assert.equal(verdict([...week(3, 100), ...week(17, 105)]), 'same');
  assert.equal(verdict([...week(3, 10), ...week(17, 5, 4)]), 'too few runs');
});

test('repeats of one commit are counted without the first run', () => {
  const a = look(Array.from({ length: 5 }, (_, i) => run(10 + i, { x: 'failure' }, { commit: 'same' })));
  assert.deepEqual(a.repeats.map(r => [r.runs, r.runnerMs]), [[5, 4 * 60_000]]);
});

test('later evidence does not leak into a report about an earlier date', () => {
  assert.equal(look([run(1, { x: 'success' }), run(9, { x: 'failure' })], at(5)).red.length, 0);
});

test('a historical report sees a run and its uploads only after that attempt finished', () => {
  const first = run(1, { x: 'success' }, { id: 1 }), retry = run(2, { x: 'failure' }, { id: 1, attempt: 2, end: at(4) });
  const upload = (r, outcome) => fromTestRun(r, 'cici-results', { selection: {}, results: [{ suite: 'unit', test: 't', outcome }] });
  const records = [first, ...upload(first, 'passed'), retry, ...upload(retry, 'failed')];
  const early = look(records, at(3));
  assert.deepEqual([early.recentRuns, early.red.length, early.tests.latest], [1, 0, { passed: 1 }]);
  const later = look(records, at(4));
  assert.deepEqual([later.recentRuns, later.red.length, later.tests.latest], [2, 1, { failed: 1 }]);
});

test('a historical report shows responses and decisions as of the requested date', () => {
  const records = [
    { kind: 'response', at: at(1), closedAt: at(3), ms: 2 * 86_400_000 },
    { kind: 'miss', at: at(1), answer: { at: at(3), check: 'unit' } },
    { kind: 'experiment', at: at(1), tried: 'c', decision: { at: at(3), to: 'kept' } },
    { kind: 'verdict', at: at(1), commit: 'c', decision: 'block', overturned: { at: at(3), to: 'pass' } }
  ];
  const asOf = day => {
    const a = look(records, at(day));
    return [a.responses[0].closedAt, a.responses[0].ms, a.misses[0].answer, a.experiments[0].decision, a.verdicts[0].overturned];
  };
  assert.deepEqual(asOf(2), [null, null, null, null, null]);
  assert.deepEqual(asOf(3), [at(3), records[0].ms, records[1].answer, records[2].decision, records[3].overturned]);
});

test('the page says what is unknown, and markup in names is inert', () => {
  const a = look([run(20, { '<img src=x> [a](b) | c': 'failure' })]);
  const page = report([{ repo: 'o/r', a }], { policy, now: Date.parse(at(30)) });
  assert.ok(!page.includes('<img') && !page.includes('[a](b)'));
  assert.match(page, /\*\*Not collected\*\*/);
  assert.match(page, /no test results uploaded/);
  assert.match(page, /What was tried, and whether it helped\n\nNo change has been tried\./);
  assert.equal(text('a\nb'), 'a b');
});

test('collection status distinguishes pauses, backlogs, fresh and stale evidence', () => {
  const now = Date.parse(at(30, 12)), good = { kind: 'collection', at: at(30, 10), since: at(1), outcome: 'passed', left: 0, problems: [] };
  const late = { ...good, at: at(30, 11), outcome: 'error', left: 7, problems: ['7 runs left for the next collection'] };
  const paused = { ...late, at: at(30, 11, 30), retryAt: at(30, 12, 30), requests: 0 };
  const scanning = { ...late, left: 0, scan: { from: at(20), until: at(21), through: at(30) } };
  const overdue = { ...good, coveredAt: at(29) };
  const entries = [
    ['o/paused', [good, late, paused]], ['o/behind', [good, late]], ['o/scanning', [scanning]],
    ['o/caught-up', [good]], ['o/overdue', [overdue]], ['o/never', []],
    ['o/expired', [{ ...paused, left: 0, retryAt: at(30, 11, 45) }]]
  ];
  const page = report(entries.map(([repo, records]) => ({ repo, a: analyze(records, { policy, now }) })), { policy, now });
  assert.match(page, /Report generated 2026-01-30 12:00 UTC/);
  assert.match(page, /\| o\/paused \| \*\*Paused\*\* until 2026-01-30 12:30 UTC \| 2026-01-30 11:30 \| 2026-01-30 10:00 \| 2026-01-01 00:00 \| At least 7 \|/);
  assert.match(page, /\| o\/behind \| \*\*Falling behind\*\* \| .* \| 7 \|/);
  assert.match(page, /\| o\/scanning \| \*\*Falling behind\*\* \| .* \| Unknown \(history scan in progress\) \|/);
  assert.match(page, /\| o\/caught-up \| Caught up \| .* \| 0 \|/);
  assert.match(page, /\| o\/overdue \| \*\*Overdue\*\* \| 2026-01-30 10:00 \| 2026-01-29 00:00 \| 2026-01-01 00:00 \| Unknown \|/);
  assert.match(page, /\| o\/never \| \*\*Not collected\*\* \|/);
  assert.match(page, /\| o\/expired \| \*\*Awaiting retry\*\* \|/);
});

test('a recovered collection still shows unresolved attempts and older result gaps', () => {
  const recovered = run(10, { x: 'success' }, { id: 900 });
  const first = { ...run(11, { x: 'success' }, { id: 100 }), artifactGaps: ['results of run 100: report expired'] };
  const retry = { ...run(12, { x: 'success' }, { id: 100, attempt: 2 }), artifactGaps: first.artifactGaps };
  const warning = {
    kind: 'collection', at: at(20), since: at(1), outcome: 'error',
    problems: ['results of run 88: an older artifact expired', '627: temporary error'],
    retry: ['run/o/r/627/2', recovered.key]
  };
  const caughtUp = { kind: 'collection', at: at(30, 10), since: at(1), outcome: 'passed', left: 0, problems: [] };
  const records = [recovered, first, retry, ...Array.from({ length: 5 }, (_, i) => ({
    ...run(13 + i, { x: 'success' }, { id: i + 200 }), artifactGaps: [`results of run ${i + 200}: report expired`]
  })), warning, caughtUp];
  const now = Date.parse(at(30, 12)), page = report([{ repo: 'o/r', a: analyze(records, { policy, now }) }], { policy, now });
  assert.match(page, /\| o\/r \| \*\*Falling behind\*\* \| .* \| At least 1 \|/);
  assert.match(page, /actions\/runs\/627\/attempts\/2\) still needs collection/);
  assert.doesNotMatch(page, /actions\/runs\/900/);
  assert.match(page, /actions\/runs\/88\).*an older artifact expired/);
  assert.match(page, /actions\/runs\/100\/attempts\/1/);
  assert.match(page, /actions\/runs\/100\/attempts\/2/);
  assert.match(page, /<summary>Show 3 more result gaps<\/summary>/);
  assert.doesNotMatch(page, /627: temporary error/);
});

test('imported history is not called complete, and AI use with an unknown price says so', () => {
  const collection = { kind: 'collection', at: at(29), since: at(15), outcome: 'passed', problems: [] };
  const cost = costRecord({ repo: 'o/r', at: at(28), purpose: 'judge', model: 'm', tokens: 12345 });
  const page = report([{ repo: 'o/r', a: look([run(1, { x: 'success' }), cost, collection]) }], { policy, now: Date.parse(at(30)) });
  assert.match(page, /\| o\/r \| \*\*Overdue\*\* \| .* \| 2026-01-15 00:00 \| Unknown \|/);
  assert.match(page, /judge \| m \| 12,345 \| unknown/);
  assert.throws(() => costRecord({ repo: 'o/r', at: at(1), purpose: 'x', model: 'm', tokens: NaN }), /whole tokens/);
});

test('the initial coverage boundary is visible even when there is no imported history', () => {
  const c = { kind: 'collection', at: at(30, 11), since: at(15), outcome: 'passed', left: 0, problems: [] };
  const now = Date.parse(at(30, 12));
  const page = report([{ repo: 'o/r', a: analyze([run(18, { x: 'success' }), c], { policy, now }) }], { policy, now });
  assert.match(page, /\| o\/r \| Caught up \| 2026-01-30 11:00 \| 2026-01-30 11:00 \| 2026-01-15 00:00 \| 0 \|/);
  assert.match(page, /runs before the first full scan may be missing/i);
});

test('answered problems use the same set of misses as the other report counts', () => {
  const misses = [
    { foundBy: 'default branch', at: at(20), unnoticedMs: 60_000, answer: null },
    { foundBy: 'full run after selection', at: at(21), answer: { check: 'unit' } }
  ];
  const a = { ...look([]), misses };
  const page = report([{ repo: 'o/r', a }], { policy, now: Date.parse(at(22)) });
  assert.match(page, /\| o\/r \| 1 \| 1 \| 1 min \| 1 min \| 0 \|/);
});

test('a misspelled or unexplained policy is refused', () => {
  assert.throws(() => policyValues({ trendDay: { value: 1, why: 'x' } }), /unknown policy/);
  assert.throws(() => policyValues({ trendDays: { value: 1 } }), /needs a "why"/);
  assert.throws(() => policyValues({ trendDays: { value: '1', why: 'x' } }), /needs a number/);
  assert.equal(policyValues({ trendDays: { value: 7, why: 'x' } }).trendDays, 7);
});

test('the newest concerns are listed as text, and older verdicts without any still work', () => {
  const verdict = (day, concerns) => ({ kind: 'verdict', key: `verdict/${day}`, repo: 'o/r', commit: `c${day}`.padEnd(12, '0'), at: at(day), decision: 'pass', why: '', subject: 's', ...(concerns && { concerns }) });
  const page = report([{ repo: 'o/r', a: look([verdict(1), verdict(2, [{ by: 'whole', why: 'a.test.js: <b>No key</b> is tried.' }])]) }], { policy, now: Date.parse(at(30)) });
  assert.match(page, /Concerns, which don't block\*\* \(1 of 1\)/);
  assert.match(page, /`c2000000` a\.test\.js: &#60;b&#62;No key/);
});
