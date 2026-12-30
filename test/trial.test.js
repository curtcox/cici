import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { analyze } from '../src/analyze.js';
import { compare, describeTrial, lost, tryChange, verdict } from '../src/trial.js';
import { fromTrial } from '../src/uploads.js';
import { repository, tests } from './fixture.js';
import { at, policy, run } from './helpers.js';

const pairs = (...changes) => changes.map(c => [1000, 1000 * c]);

test('a gain counts only when the pairs agree more than luck would', () => {
  const steady = compare(pairs(0.8, 0.82, 0.79, 0.81, 0.8, 0.78));
  assert.ok(Math.abs(steady.change + 0.2) < 0.01);
  assert.equal(steady.luck, 2 / 64, 'only all pairs one way, or all the other');
  const noisy = compare(pairs(0.6, 1.3, 0.7, 1.4, 0.8, 1.1));
  assert.ok(noisy.luck > 0.3, String(noisy.luck));
  assert.equal(compare(pairs(1, 1, 1, 1, 1, 1)).luck, 1);
  const sure = { missing: [], failing: [], luck: 0.01 };
  assert.deepEqual([-0.2, -0.02, 0.2].map(change => verdict({ ...sure, change }, 0.05)), ['better', 'too small', 'worse']);
  assert.equal(verdict({ ...sure, change: -0.5, luck: 0.05 }, 0.05), 'no difference seen');
});

test('a faster suite that checks less is not better, and a moved test is not lost', () => {
  const results = (...list) => list.map(([file, name, outcome = 'passed']) => ({ file, test: `${file} > ${name}`, outcome }));
  const before = [results(['a', 'one'], ['a', 'two'], ['b', 'one'], ['b', 'old', 'failed'])];
  assert.deepEqual(lost(before, [results(['a', 'one'], ['c', 'two'], ['c', 'one'], ['b', 'old', 'failed'])]), { missing: [], failing: [] });
  assert.deepEqual(lost(before, [results(['a', 'one'], ['a', 'two', 'skipped'])]), { missing: ['one', 'two'], failing: [] }, 'one of two with the same name, and a skipped one');
  assert.deepEqual(lost(before, [results(['a', 'one'], ['a', 'two'], ['b', 'one']), results(['a', 'one'], ['a', 'two', 'flaky'], ['b', 'one'])]), { missing: [], failing: ['two'] }, 'failing once is enough');
  assert.equal(verdict({ missing: ['one'], failing: [], change: -0.9, luck: 0 }, 0.05), 'checks less');
});

test('a change is tried against the one before it, and leaves nothing behind', async t => {
  const waits = ms => ({ 'a.test.js': tests({ waits: '' }, `// ${ms} ms`) });
  const repo = repository(t, waits(400));
  repo.put({ ...waits(300), 'b.test.js': tests({ more: '' }) });
  const commit = repo.commit('Wait less');
  repo.put({ 'a.test.js': 'broken, and not part of it' });
  // Reads each version's time from its own files instead of waiting for it, so the suite stays quick and no slow machine can fail this.
  const turns = [], timed = async ({ config: { root, suites } }) => {
    const ms = Number(readFileSync(join(root, 'a.test.js'), 'utf8').match(/(\d+) ms/)[1]);
    turns.push(ms);
    return { ms, failed: [], results: suites[0].files.map(file => ({ file, test: `${file} > t`, outcome: 'passed' })) };
  };
  const go = options => tryChange({ root: repo.root, test: timed, expected: -50, why: 'It waits for nothing', policy, pairs: 6, ...options });
  await assert.rejects(go({ expected: undefined }), /What should it gain/);
  await assert.rejects(go({ expected: 10 }), /What should it gain/);
  await assert.rejects(go({ why: '' }), /What should it gain/);
  await assert.rejects(go({ pairs: 5 }), /from 6 to 16/);
  const trial = await go();
  assert.deepEqual([trial.verdict, trial.commit, trial.missing, trial.failing, trial.before.length, trial.after.length], ['better', commit, [], [], 6, 6], describeTrial(trial));
  assert.deepEqual(turns, [300, 400, 400, 300, 300, 400, 400, 300, 300, 400, 400, 300, 300, 400], 'they take turns at being first');
  assert.match(describeTrial(trial), /^BETTER {2}\w{8} Wait less\n {2}time of all tests: -25\.0%, expected -50\.0%/);
  assert.equal(repo.git('worktree', 'list').split('\n').length, 1);
  assert.equal(repo.git('status', '--porcelain'), 'M a.test.js');

  const [record] = fromTrial(run(1, {}), 'cici-results', trial);
  assert.deepEqual([record.tried, record.verdict, record.expected, record.decision], [commit, 'better', -0.5, null]);
});

test('an uploaded trial is untrusted: only its known parts get through, and a pull request\'s not at all', () => {
  const data = { commit: 'a'.repeat(40), base: 'b'.repeat(40), verdict: 'better', change: 'huge', before: [1, 'x'], missing: 'none', decision: { to: 'kept' }, extra: 1 };
  const [record] = fromTrial(run(1, {}), 'c', data);
  assert.deepEqual([record.change, record.before, record.missing, record.decision, record.extra], [null, [1, null], [], null, undefined]);
  for (const bad of [{ verdict: 'great' }, { commit: '--all' }, { base: undefined }]) assert.throws(() => fromTrial(run(1, {}), 'c', { ...data, ...bad }), /not a cici trial/);
  const tried = event => analyze(fromTrial(run(1, {}, { event }), 'c', data), { policy, now: Date.parse(at(2)) }).experiments.length;
  assert.deepEqual([tried('push'), tried('pull_request')], [1, 0]);
});
