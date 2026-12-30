import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyze } from '../src/analyze.js';
import { runRecord } from '../src/records.js';
import { report } from '../src/report.js';
import { currentFindings } from '../src/respond.js';
import { failingStep } from '../src/steps.js';
import { apiJob, apiRun, at, policy } from './helpers.js';

/** A failed job on some day, from its slow steps and the one it failed at, as older records have it. */
const job = (day, passes, fails, skipped) => ({
  at: at(day), outcome: 'failed', steps: [...passes.map(name => ({ name, outcome: 'passed' })), ...(fails ? [{ name: fails, outcome: 'failed' }] : [])], ...(skipped && { skipped })
});
const look = (...jobs) => { const { step, stepSince, before } = failingStep(jobs); return [step, stepSince, before]; };

test('a job that fails at a later step than before has a new problem, with a date of its own', () => {
  assert.deepEqual(look(job(1, [], 'install'), job(2, ['install'], 'sdk'), job(3, ['install', 'sdk'], 'handbook'), job(4, ['install', 'sdk'], 'handbook')), ['handbook', at(3), ['install', 'sdk']]);
  assert.deepEqual(look(job(1, ['install'], 'test'), job(2, ['install'], 'test')), ['test', at(1), []]);
});

test('a job that stopped before the step says nothing about it, and one that failed after it shows that it passed', () => {
  assert.deepEqual(look(job(1, ['install'], 'test'), job(2, [], 'install'), job(3, ['install'], 'test')), ['test', at(1), []]);
  assert.deepEqual(look(job(1, ['install', 'build'], 'verify'), job(2, ['install'], 'lint'), job(3, ['install', 'build'], 'verify')), ['verify', at(1), []], 'lint came before build, so before verify');
  assert.deepEqual(look(job(1, [], 'install'), job(2, ['install'], 'test'), job(3, [], 'install')), ['install', at(3), ['install', 'test']]);
  assert.deepEqual(look(job(1, ['install'], 'test'), job(2, ['install', 'test'], 'upload'), job(3, ['install'], 'test')), ['test', at(3), ['test', 'upload']]);
});

test('a step that is only sometimes slow says nothing about how far a job got', () => {
  assert.deepEqual(look(job(1, ['checkout', 'install'], 'test'), job(2, ['install'], 'upload'), job(3, ['install'], 'test')), ['test', at(3), ['test', 'upload']]);
});

test('what a job skipped settles it, also when every step is quick', () => {
  assert.deepEqual(look(job(1, [], 'test'), job(2, [], 'lint', ['test']), job(3, [], 'test')), ['test', at(1), []]);
  assert.deepEqual(look(job(1, [], 'test'), job(2, [], 'upload', []), job(3, [], 'test')), ['test', at(3), ['test', 'upload']]);
});

test('a job without steps says nothing, and a new version of an action is the same step', () => {
  assert.deepEqual(look(job(1, [], 'test'), job(2, []), job(3, [], 'test')), ['test', at(1), []]);
  assert.deepEqual(look(job(1, [], 'test'), job(2, [])), [null, null, []]);
  assert.deepEqual(look(job(1, [], 'Run a/b@v1'), job(2, [], 'Run a/b@v2')), ['Run a/b@v2', at(1), []]);
  assert.deepEqual(look(job(1, [], 'Run mail x@y'), job(2, [], 'Run mail x@z')), ['Run mail x@z', at(2), ['Run mail x@y']]);
});

test('the page and the work to do give both dates only when the step changed', () => {
  const failing = (day, ...steps) => runRecord({
    repo: 'o/r', defaultBranch: 'main', keepStepMs: 10_000, run: apiRun({ id: day, conclusion: 'failure', start: at(day), commit: `c${day}` }),
    jobs: [apiJob({ name: 'ci', conclusion: 'failure', start: at(day), end: at(day, 0, 5), steps: steps.map(([name, conclusion]) => ({ name, conclusion, started_at: at(day), completed_at: at(day, 0, 1) })) })]
  });
  const see = (...runs) => { const now = Date.parse(at(9)), a = analyze(runs, { policy, now }); return [report([{ repo: 'o/r', a }], { policy, now }), currentFindings(a, { policy, now }).find(f => f.finding.endsWith('red')).detail]; };
  const lint = day => failing(day, ['lint', 'failure'], ['build', 'skipped'], ['test', 'skipped']), broken = day => failing(day, ['lint', 'success'], ['build', 'success'], ['test', 'failure']);
  const [page, detail] = see(lint(1), broken(5));
  assert.match(page, /- ci: 2 failures in a row since 2026-01-01, now at "test" since 2026-01-05, and before that at "lint"\n/);
  assert.equal(detail, 'failing since 2026-01-01, now at "test" since 2026-01-05');
  assert.match(see(lint(1), failing(3, ['lint', 'success'], ['build', 'failure'], ['test', 'skipped']), broken(5))[0], /and before that at 2 other steps\n/);
  const [same, steady] = see(broken(1), lint(2), broken(5));
  assert.match(same, /- ci: \*\*always red\*\*, 3 failures in a row since 2026-01-01, at "test"\n/);
  assert.equal(steady, 'failing since 2026-01-01, at "test"');
});
