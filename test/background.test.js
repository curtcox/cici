import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { backgroundStatus, startBackground } from '../src/background.js';
import { bisect } from '../src/bisect.js';
import { runTests } from '../src/run.js';
import { outcomes, repository, source, tests } from './fixture.js';

const go = (repo, options = {}, extra) => runTests({ config: repo.config(extra), state: repo.state(), ...options });

test('a background run tests the snapshot, not later edits, and leaves nothing behind', async t => {
  const repo = repository(t, source);
  repo.put({ 'src/a.js': 'export const a = 1; // snapshot' });
  repo.config();
  startBackground(repo.root, { base: 'HEAD', scope: 'full' });
  assert.equal(backgroundStatus(repo.root).state, 'running');
  repo.put({ 'src/a.js': 'export const a = 2; // edited after' });
  let status;
  for (let i = 0; i < 150 && (status = backgroundStatus(repo.root)).state === 'running'; i++) await new Promise(r => setTimeout(r, 100));
  assert.equal(status.state, 'finished', status.message);
  assert.equal(status.same, false);
  assert.match(status.message, /earlier version of these files[^]*2 passed/);
  assert.equal(repo.git('worktree', 'list').split('\n').length, 1);
  repo.put({ 'src/a.js': 'export const a = 1; // snapshot' });
  assert.deepEqual(outcomes(await go(repo, { scope: 'full' })), { 'a.test.js > a': 'reused', 'b.test.js > b': 'reused' }, 'its results are there for the next run');
});

test('a newer background run replaces the older one', async t => {
  const repo = repository(t, { 'slow.test.js': `import { test } from 'node:test'; test('s', () => new Promise(r => setTimeout(r, 20000)));` });
  startBackground(repo.root, { base: 'HEAD', scope: 'full' });
  repo.put({ 'slow.test.js': tests({ quick: '' }) });
  startBackground(repo.root, { base: 'HEAD', scope: 'full' });
  let status;
  for (let i = 0; i < 150 && (status = backgroundStatus(repo.root)).state === 'running'; i++) await new Promise(r => setTimeout(r, 100));
  assert.equal(status.state, 'finished', status.message);
  assert.equal(status.same, true);
  for (let i = 0; i < 50 && repo.git('worktree', 'list').includes('\n'); i++) await new Promise(r => setTimeout(r, 100));
  assert.ok(!repo.git('worktree', 'list').includes('\n'), 'the old run cleaned up');
});

test('bisect finds the commit that broke a test written later', async t => {
  const repo = repository(t, { 'src/a.js': 'export const a = 1;' });
  const good = repo.commit('good');
  repo.commit('unrelated');
  repo.put({ 'src/a.js': 'export const a = 2;' });
  const culprit = repo.commit('the culprit');
  for (let i = 0; i < 3; i++) repo.commit(`later ${i}`);
  repo.put({ 'a.test.js': source['a.test.js'] }); repo.commit('test added');
  const found = await bisect({ config: repo.config(), test: 'a.test.js > a', good });
  assert.equal(found.commit, culprit);
  assert.ok(found.exact);
  await assert.rejects(bisect({ config: repo.config(), test: 'a.test.js > a', good: culprit }), /does not pass on/);
  assert.ok(existsSync(join(repo.root, 'src/a.js')) && !repo.git('worktree', 'list').includes('\n'));
});
