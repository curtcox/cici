import assert from 'node:assert/strict';
import { existsSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { backgroundStatus, startBackground } from '../src/background.js';
import { bisect } from '../src/bisect.js';
import { snapshotTree, stateDir } from '../src/local.js';
import { runTests } from '../src/run.js';
import { outcomes, repository, source, tests, until } from './fixture.js';

const go = (repo, options = {}, extra) => runTests({ config: repo.config(extra), state: repo.state(), ...options });
const answered = repo => until(() => backgroundStatus(repo.root), s => s.state !== 'running');
const worktrees = repo => repo.git('worktree', 'list').split('\n').length;

test('a background run tests the snapshot, not later edits, and leaves nothing behind', async t => {
  const repo = repository(t, source);
  repo.put({ 'src/a.js': 'export const a = 1; // snapshot' });
  repo.config();
  startBackground(repo.root, { base: 'HEAD', scope: 'full' });
  assert.equal(backgroundStatus(repo.root).state, 'running');
  repo.put({ 'src/a.js': 'export const a = 2; // edited after' });
  const status = await answered(repo);
  assert.equal(status.state, 'finished', status.message);
  assert.equal(status.same, false);
  assert.match(status.message, /earlier version of these files[^]*2 passed/);
  assert.equal(worktrees(repo), 1);
  repo.put({ 'src/a.js': 'export const a = 1; // snapshot' });
  assert.deepEqual(outcomes(await go(repo, { scope: 'full' })), { 'a.test.js > a': 'reused', 'b.test.js > b': 'reused' }, 'its results are there for the next run');
});

test('a background run compares with the commit its base meant when it started', async t => {
  const repo = repository(t, source);
  repo.put({ 'src/a.js': 'export const a = 2;' });
  startBackground(repo.root, { base: 'HEAD', scope: 'selected' });
  const status = await answered(repo);
  assert.equal(status.state, 'failed', status.message);
  assert.match(status.message, /1 test files not run: nothing they use differs from [0-9a-f]{8}\.\n[^]*FAILED {2}a\.test\.js > a$/);
  assert.throws(() => startBackground(repo.root, { base: 'nowhere', scope: 'selected' }), /nowhere/, 'at once, not in a status read later');
});

test('a snapshot has an edit of the same length that was made in the same second as the last commit', t => {
  const repo = repository(t, source), old = new Date('2026-01-01');
  // The times git would see then, without having to be that quick.
  const age = () => { for (const file of ['src/a.js', '.git/index']) utimesSync(join(repo.root, file), old, old); };
  repo.git('config', 'core.trustctime', 'false');
  age(); repo.git('update-index', '--refresh'); age();
  const before = snapshotTree(repo.root);
  repo.put({ 'src/a.js': 'export const a = 2;' }); age();
  assert.notEqual(snapshotTree(repo.root), before);
});

test('a newer background run replaces the older one', async t => {
  const repo = repository(t, { 'slow.test.js': `import { test } from 'node:test'; test('s', () => new Promise(r => setTimeout(r, 20000)));` });
  startBackground(repo.root, { base: 'HEAD', scope: 'full' });
  repo.put({ 'slow.test.js': tests({ quick: '' }) });
  startBackground(repo.root, { base: 'HEAD', scope: 'full' });
  const status = await answered(repo);
  assert.equal(status.state, 'finished', status.message);
  assert.equal(status.same, true);
  assert.equal(await until(() => worktrees(repo), n => n === 1, 5000), 1, 'the old run cleaned up');
});

const running = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };

test('a replaced run ends at once, even before it began', async t => {
  const repo = repository(t, source), file = join(stateDir(repo.root), 'background.json');
  startBackground(repo.root, { base: 'HEAD', scope: 'full' });
  const { pid } = JSON.parse(readFileSync(file, 'utf8'));
  writeFileSync(file, JSON.stringify({ id: 'newer', pid: process.pid, startedAt: new Date(Date.now() + 1).toISOString() }));
  const from = Date.now();
  assert.equal(await until(() => running(pid), yes => !yes, 10_000), false);
  assert.ok(Date.now() - from < 3000, `it took ${Date.now() - from} ms`);
});

test('a run that finishes while its status is read is not called broken', t => {
  const repo = repository(t, source), file = join(stateDir(repo.root), 'background.json'), gone = 2 ** 30;
  const status = { id: 'x', tree: 'x', pid: gone, startedAt: '2026-01-01T00:00:00.000Z' };
  // Git runs this filter while the files are compared, which is when the run finishes here.
  writeFileSync(`${file}.done`, JSON.stringify({ ...status, finishedAt: '2026-01-01T00:00:01.000Z', failed: [], summary: '1 passed' }));
  repo.git('config', 'filter.finish.clean', `cp '${file}.done' '${file}'; cat`);
  repo.put({ '.gitattributes': '*.txt filter=finish', 'new.txt': 'x' });
  writeFileSync(file, JSON.stringify(status));
  assert.equal(backgroundStatus(repo.root).state, 'finished');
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
  assert.ok(existsSync(join(repo.root, 'src/a.js')) && worktrees(repo) === 1);
});

test('bisect blames no commit for what only differs between two branches', async t => {
  const repo = repository(t, { 'src/a.js': 'export const a = 2;', 'a.test.js': source['a.test.js'] });
  repo.commit('broken from the start');
  repo.git('checkout', '-q', '-b', 'side');
  repo.put({ 'src/a.js': 'export const a = 1;' });
  const good = repo.commit('mended on a branch');
  repo.git('checkout', '-q', 'main');
  repo.commit('innocent');
  const go = () => bisect({ config: repo.config(), test: 'a.test.js > a', good });
  await assert.rejects(go(), /is not a commit that HEAD is built on/);
  repo.git('merge', '-q', '--no-edit', '-s', 'ours', 'side');
  assert.equal((await go()).exact, false, 'the merge dropped what was mended');
});

test('bisect works on a suite that is only a command', async t => {
  const repo = repository(t, { 'size.txt': '1' }), good = repo.commit('good');
  repo.put({ 'size.txt': '9' });
  const culprit = repo.commit('the culprit');
  repo.commit('later');
  const found = await bisect({ config: repo.config({ tests: [{ name: 'size', adapter: 'command', run: 'grep -q 1 size.txt' }] }), test: 'size', good });
  assert.deepEqual([found.commit, found.exact], [culprit, true]);
});
