import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyze } from '../src/analyze.js';
import { findMisses } from '../src/misses.js';
import { runRecord } from '../src/records.js';
import { report } from '../src/report.js';
import { apiJob, apiRun, at, policy, run } from './helpers.js';

/** A run of one job, from its steps: name, conclusion, seconds. */
const stepsRun = (day, conclusion, steps, options = {}) => runRecord({
  repo: 'o/r', defaultBranch: 'main', keepStepMs: 10_000, run: apiRun({ id: day, conclusion, start: at(day), commit: `c${day}`, ...options }),
  jobs: [apiJob({ name: 'ios', conclusion, start: at(day), end: at(day, 0, 5), steps: steps.map(([name, c, s]) => ({ name, conclusion: c, started_at: at(day), completed_at: new Date(Date.parse(at(day)) + s * 1000).toISOString() })) })]
});
const broke = (day, seconds = 2, options) => stepsRun(day, 'failure', [['filter', 'success', 1], ['npm ci', 'success', 30], ['test', 'failure', seconds], ['report', 'skipped', 0]], options);
const filtered = (day, options) => stepsRun(day, 'success', [['filter', 'success', 1], ['npm ci', 'skipped', 0], ['test', 'skipped', 0], ['report', 'success', 1]], options);
const worked = (day, options) => stepsRun(day, 'success', [['filter', 'success', 1], ['npm ci', 'success', 30], ['test', 'success', 2], ['report', 'success', 1]], options);
const look = runs => analyze(runs, { policy, now: Date.parse(at(30)) });

test('a record names what a job skipped, and nothing when GitHub no longer knows', () => {
  assert.deepEqual(filtered(1).jobs[0].skipped, ['npm ci', 'test']);
  assert.deepEqual(worked(1).jobs[0].skipped, []);
  assert.deepEqual(broke(1).jobs[0].skipped, ['report']);
  assert.ok(!('skipped' in run(1, { x: 'success' }).jobs[0]));
});

test('a job stays red while its passes skip the work that failed, and the page says so', () => {
  const a = look([broke(20), filtered(21), filtered(22)]);
  assert.deepEqual(a.red[0].jobs.map(j => [j.name, j.streak, j.since, j.step, j.avoided]), [['ios', 1, at(20), 'test', 2]]);
  assert.match(report([{ repo: 'o/r', a }], { policy, now: Date.parse(at(30)) }), /at "test"\. Since then it passed 2 times without doing that work, which doesn't count/);
  assert.equal(look([broke(20), filtered(21), broke(22)]).red[0].streak, 2);
  assert.ok(a.redShare > 0.5, 'and the time since then was red');
  assert.deepEqual(look([broke(20), filtered(21), worked(22), filtered(23)]).red, []);
});

test('a step that only says another one failed is skipped by every good run', () => {
  const steps = c => [['scan', 'success', 60], ['upload', c === 'failure' ? 'success' : 'skipped', 1], ['fail if the scan failed', c === 'failure' ? 'failure' : 'skipped', 0]];
  assert.deepEqual(look([stepsRun(20, 'failure', steps('failure')), stepsRun(21, 'success', steps('success'))]).red, []);
});

test('a run that left out a broken job does not turn its workflow green', () => {
  assert.equal(look([run(20, { a: 'success', deploy: 'failure' }), run(21, { a: 'success', deploy: 'skipped' })]).red[0].jobs[0].name, 'deploy');
  assert.deepEqual(look([run(20, { a: 'success', deploy: 'failure' }), run(21, { a: 'success', deploy: 'success' }), run(22, { a: 'success', deploy: 'skipped' })]).red, []);
  assert.deepEqual(look([run(20, { a: 'success', gone: 'failure' }), run(21, { a: 'success' })]).red, [], 'a job that no longer exists');
  assert.deepEqual(look([run(20, { a: 'success', may: 'failure' }, { conclusion: 'success' }), run(21, { a: 'failure' }), run(22, { a: 'success', may: 'skipped' })]).red, [], 'a job that is allowed to fail');
});

test('a pass that skipped the work is neither a last good commit nor a flake', () => {
  assert.deepEqual(findMisses('o/r', [filtered(1), broke(2, 60)]), []);
  assert.equal(findMisses('o/r', [worked(1), filtered(2), broke(3)])[0].passedAt, 'c1');
  assert.equal(findMisses('o/r', [worked(1), broke(2), filtered(2, { attempt: 2 })]).length, 1, 'skipping the work on the same commit does not make it a flake');
  assert.deepEqual(look([broke(20), filtered(20, { attempt: 2 })]).unstable.jobs, []);
  assert.equal(look([broke(20), worked(20, { attempt: 2 })]).unstable.jobs.length, 1);
});
