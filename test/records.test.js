import assert from 'node:assert/strict';
import { test } from 'node:test';
import { outcomeOf } from '../src/outcomes.js';
import { runRecord } from '../src/records.js';
import { apiJob, apiRun, at } from './helpers.js';

const record = (run, jobs = [apiJob()]) => runRecord({ repo: 'o/r', run: apiRun(run), jobs, defaultBranch: 'main', keepStepMs: 10_000 });

test('only success counts as passed', () => {
  assert.equal(outcomeOf('success'), 'passed');
  for (const c of ['failure', 'timed_out', 'cancelled', 'skipped', 'neutral', 'stale', 'action_required', 'startup_failure', null, 'something new']) assert.notEqual(outcomeOf(c), 'passed', String(c));
});

test('a pull request from a branch called main is not the default branch', () => {
  assert.equal(record({}).onDefault, true);
  assert.equal(record({ event: 'pull_request' }).onDefault, false);
  assert.equal(record({ event: 'pull_request_target' }).onDefault, false);
  assert.equal(record({ branch: 'other' }).onDefault, false);
});

test('macOS and Windows minutes are weighted by price', () => {
  const r = record({}, [apiJob(), apiJob({ labels: ['macos-15'] }), apiJob({ labels: ['windows-latest'] })]);
  assert.equal(r.runnerMs, 3 * 60_000);
  assert.equal(r.weightedMs, 13 * 60_000);
});

test('carried-over jobs keep their conclusions without adding runner time to a rerun', () => {
  const start = at(5), output = { ...apiRun({ attempt: 2 }), run_started_at: start };
  const carried = { ...apiJob({ id: 2, name: 'lint', labels: ['macos-latest'] }), run_attempt: 2, created_at: start };
  const rerun = apiJob({ id: 3, name: 'test', start, end: at(5, 0, 1) });
  const r = runRecord({ repo: 'o/r', run: output, jobs: [rerun, carried], defaultBranch: 'main', keepStepMs: 10_000 });
  assert.deepEqual(r.jobs.map(j => [j.name, j.outcome]), [['test', 'passed'], ['lint', 'passed']]);
  assert.deepEqual([r.runnerMs, r.weightedMs, r.endedAt], [60_000, 60_000, at(5, 0, 1)]);
});

test('short steps that passed are left out and counted; failures are always kept', () => {
  const step = (name, conclusion, seconds) => ({ name, conclusion, started_at: at(1), completed_at: new Date(Date.parse(at(1)) + seconds * 1000).toISOString() });
  const [job] = record({}, [apiJob({ steps: [step('quick', 'success', 1), step('slow', 'success', 10), step('broke', 'failure', 1), step('never', 'skipped', 0)] })]).jobs;
  assert.deepEqual(job.steps.map(s => [s.name, s.outcome]), [['slow', 'passed'], ['broke', 'failed']]);
  assert.equal(job.stepsLeftOut, 2);
});

test('a run ends with its last job, whatever GitHub later does to updated_at', () => {
  const r = record({ end: at(150) }, [apiJob({ end: at(1, 0, 3) }), apiJob({ end: at(1, 0, 2) }), apiJob({ conclusion: 'skipped', end: at(9) })]);
  assert.equal(r.endedAt, at(1, 0, 3));
  assert.equal(r.ms, 180_000);
  assert.equal(record({}, []).ms, null);
  assert.equal(r.jobs[0].stepsLeftOut, null, 'no steps from GitHub is unknown, not zero');
});
