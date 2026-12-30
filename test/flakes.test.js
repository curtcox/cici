import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyze } from '../src/analyze.js';
import { settled } from '../src/flakes.js';
import { findMisses } from '../src/misses.js';
import { currentFindings } from '../src/respond.js';
import { fromTestRun } from '../src/uploads.js';
import { at, policy, run } from './helpers.js';

/** A run whose failed jobs broke at a step of so many seconds, and what cici uploaded from it: test names and outcomes, after 60 s. */
function tested(day, jobs, uploads, { seconds = 61, finished = true, more = {} } = {}) {
  const r = run(day, jobs);
  for (const j of r.jobs) if (j.outcome === 'failed') j.steps = [{ name: 'Run it', outcome: 'failed', ms: seconds * 1000 }];
  return [r, ...uploads.flatMap((outcomes, i) => fromTestRun(r, `cici-results-${i}`, {
    results: Object.entries(outcomes).map(([name, outcome]) => ({ suite: 'u/v', test: name, outcome, ...more[name] })), selection: { selected: [], left: 0, missed: [] }, finished, ms: 60_000 }))];
}
const found = records => currentFindings(analyze(records, { policy, now: Date.parse(at(9)) }), { policy, now: Date.parse(at(9)) }).map(f => f.id);
const outcome = records => settled(records)[0].jobs.map(j => j.outcome);

test('a job that failed only for a flaky test is no red job and no missed problem, and the test is work', () => {
  const records = [run(1, { t: 'success' }), ...tested(2, { t: 'failure', other: 'success' }, [{ a: 'flaky', b: 'passed' }])];
  assert.deepEqual(found(records), ['flaky/a']);
  assert.deepEqual(findMisses('o/r', settled(records)), []);
  assert.deepEqual(settled(records).map(r => [r.outcome, ...r.jobs.map(j => j.outcome)]), [['passed', 'passed'], ['flaky', 'flaky', 'passed']]);
});

test('a test that stayed broken keeps the job red, unless it is quarantined', () => {
  assert.deepEqual(found(tested(2, { t: 'failure' }, [{ a: 'flaky', b: 'failed' }])), ['red/CI: t', 'flaky/a']);
  assert.deepEqual(outcome(tested(2, { t: 'failure' }, [{ a: 'flaky', b: 'failed' }], { more: { b: { quarantined: '^b' } } })), ['flaky']);
  assert.deepEqual(outcome(tested(2, { t: 'failure' }, [{ a: 'flaky' }], { more: { a: { quarantined: '^a' } } })), ['failed']);
});

test('a job stays failed when a flaky test may not be the reason', () => {
  assert.deepEqual(outcome(tested(2, { lint: 'failure', t: 'success' }, [{ a: 'flaky' }], { seconds: 20 })), ['failed', 'passed'], 'it broke sooner than the tests took');
  assert.deepEqual(outcome(tested(2, { t: 'failure', plain: 'failure' }, [{ a: 'flaky' }])), ['failed', 'failed'], 'two jobs, one upload');
  assert.deepEqual(outcome(tested(2, { t: 'failure', u: 'failure' }, [{ a: 'flaky' }, { b: 'failed' }])), ['failed', 'failed'], 'one of the two really broke');
  assert.deepEqual(outcome(tested(2, { t: 'failure', u: 'failure' }, [{ a: 'flaky' }, { b: 'flaky' }])), ['flaky', 'flaky']);
  assert.deepEqual(outcome(tested(2, { t: 'failure' }, [{ a: 'flaky' }], { finished: false })), ['failed'], 'the tests were stopped');
  assert.deepEqual(outcome([run(2, { t: 'failure' })]), ['failed'], 'nothing was uploaded');
});

test('each failed job needs its own matching flaky upload and one known failing step', () => {
  const records = tested(2, { a: 'failure', b: 'failure' }, [{ x: 'flaky' }, { y: 'flaky' }]);
  const [r] = records, [, long] = records.filter(e => e.kind === 'selection');
  long.ms = 90_000;
  assert.deepEqual(outcome(records), ['failed', 'failed'], 'both jobs fit the short upload, but neither fits the long one');
  r.jobs[0].steps[0].ms = 90_000;
  assert.deepEqual(outcome(records), ['flaky', 'flaky']);
  r.jobs[0].steps.push({ name: 'Run another check', outcome: 'failed', ms: 100 });
  assert.deepEqual(outcome(records), ['failed', 'failed'], 'there is another failed step');
  r.jobs[0].steps.pop();
  r.jobs[0].steps[0].ms = null;
  long.ms = null;
  assert.deepEqual(outcome(records), ['failed', 'failed'], 'unknown durations cannot match');
});

test('a broken job stays red through a flaky run, until it passes', () => {
  const broken = run(1, { t: 'failure' }), flaky = tested(2, { t: 'failure' }, [{ a: 'flaky' }]);
  assert.ok(found([broken, ...flaky]).includes('red/CI: t'));
  assert.ok(!found([broken, ...flaky, run(3, { t: 'success' })]).includes('red/CI: t'));
});
