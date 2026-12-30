/** The commands of src/commands/tests.js. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { CLI, setup } from './command.js';
import { source, tests, until } from './fixture.js';

test('test explains its choice without running, then runs, saves and fails with the tests', t => {
  const { cici, put, read, root } = setup(t, source);
  put({ 'src/a.js': 'export const a = 2;' });
  assert.match(cici('test', '--explain').out, /unit: a\.test\.js\n  it uses src\/a\.js\n1 test files would run, 1 would not\./);
  assert.ok(!existsSync(join(root, '.git/cici/results.ndjson')));
  const failing = cici('test', '--out', '.git/out');
  assert.deepEqual([failing.code, JSON.parse(read('.git/out/run.json')).failed], [1, ['a.test.js > a']]);
  put({ 'src/a.js': 'export const a = 1; //' });
  assert.match(cici('test').out, /^1 passed\./);
  assert.equal(cici('test').code, 0);
});

test('status is a yes only for a finished run; bisect and probe say what they found', t => {
  const { cici, git, put, commit } = setup(t, { ...source, 'b.test.js': tests({ b: '' }) });
  assert.deepEqual([cici('status').code, cici('status').out], [3, 'No background run yet.\n']);
  const good = git('rev-parse', 'HEAD');
  put({ 'src/a.js': 'export const a = 2;' });
  const culprit = commit('Break it');
  assert.match(cici('bisect', 'a.test.js > a').err, /Which test, and --good/);
  assert.match(cici('bisect', 'a.test.js > a', '--good', good).out, new RegExp(`Broken by ${culprit.slice(0, 8)} of .*: Break it\nThis test finds it in`));
  assert.match(cici('probe', 'b.test.js').out, /1 of 1 tests are independent\. 0 findings in 1 files\./);
  assert.match(cici('probe', 'nowhere.test.js').err, /No suite has the file nowhere\.test\.js/);
});

test('a command that is stopped ends its tests and leaves nothing behind', async t => {
  const { root, git, put, commit } = setup(t, { 'a.test.js': tests({ a: '' }, `import fs from 'node:fs'; fs.writeFileSync(process.env.RUNNING, String(process.pid)); await new Promise(r => setTimeout(r, 30_000));`) });
  put({ 'src/a.js': '1' }); commit('More'); put({ 'src/a.js': '2' });
  const running = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
  await Promise.all([['test', '--full'], ['probe'], ['bisect', 'a.test.js', '--good', 'HEAD^'], ['try', '--expect=-10%', '--why', 'w']].map(async args => {
    const file = join(root, `.git/${args[0]}.pid`), temporary = join(root, `.git/${args[0]}-tmp`), started = () => existsSync(file) && Number(readFileSync(file, 'utf8'));
    mkdirSync(temporary);
    const child = spawn(process.execPath, [CLI, ...args], { cwd: root, env: { ...process.env, RUNNING: file, TMPDIR: temporary }, stdio: 'ignore' });
    const ended = new Promise(resolve => child.on('exit', (code, signal) => resolve(code ?? signal)));
    const pid = await until(started, Boolean);
    assert.ok(pid, `${args[0]} started its test`);
    child.kill('SIGINT');
    assert.equal(await ended, 130, args[0]);
    assert.equal(await until(() => running(pid), yes => !yes, 2000), false, `${args[0]} ended its test`);
    assert.deepEqual(readdirSync(temporary), [], args[0]);
  }));
  assert.equal(git('worktree', 'list').split('\n').length, 1);
});
