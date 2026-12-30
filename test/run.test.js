import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { runTests, summary } from '../src/run.js';
import { outcomes, repository, source, tests, twins } from './fixture.js';

const go = (repo, options = {}, extra) => runTests({ config: repo.config(extra), state: repo.state(), ...options });

test('a result is reused only for identical inputs, and is never called passed', async t => {
  const repo = repository(t, source);
  assert.deepEqual(outcomes(await go(repo, { scope: 'full' })), { 'a.test.js > a': 'passed', 'b.test.js > b': 'passed' });
  const second = await go(repo, { scope: 'full' });
  assert.deepEqual(outcomes(second), { 'a.test.js > a': 'reused', 'b.test.js > b': 'reused' });
  assert.match(summary(second), /2 passed earlier on the same inputs/);
  repo.put({ 'src/a.js': 'export const a = 1; // changed' });
  assert.deepEqual(outcomes(await go(repo, { scope: 'full' })), { 'a.test.js > a': 'passed', 'b.test.js > b': 'reused' });
  assert.equal(outcomes(await go(repo, { scope: 'full', fresh: true }))['b.test.js > b'], 'passed');
});

test('a result is not reused when an environment variable that the test uses may differ', async t => {
  const set = (name, value) => { const old = process.env[name]; if (value === undefined) delete process.env[name]; else process.env[name] = value; return old; };
  const zone = set('TZ', 'UTC');
  t.after(() => { set('CICI_TEST_MODE'); set('TZ', zone); });
  const repo = repository(t, {
    'src/mode.js': 'export const mode = process.env.CICI_TEST_MODE;', 'named.test.js': tests({ n: `assert.notEqual(mode, 'bad');` }, `import { mode } from './src/mode.js';`),
    'any.test.js': tests({ a: 'assert.ok(all.PATH);' }, 'const all = { ...process.env };'), 'imported.test.js': tests({ i: 'assert.ok(env.PATH);' }, `import { env } from 'node:process';`),
    'none.test.js': tests({ o: 'assert.ok(process.env.CI);' })
  });
  const all = async () => { const o = outcomes(await go(repo, { scope: 'full' })); return ['named.test.js > n', 'any.test.js > a', 'imported.test.js > i', 'none.test.js > o'].map(name => o[name]); };
  assert.deepEqual(await all(), ['passed', 'passed', 'passed', 'passed']);
  assert.deepEqual(await all(), ['reused', 'passed', 'passed', 'reused']);
  set('CICI_TEST_MODE', 'bad');
  assert.deepEqual(await all(), ['failed', 'passed', 'passed', 'reused']);
  set('CICI_TEST_MODE');
  assert.deepEqual(await all(), ['reused', 'passed', 'passed', 'reused'], 'what passed without the variable still stands');
  set('TZ', 'Asia/Tokyo');
  assert.deepEqual(await all(), ['passed', 'passed', 'passed', 'passed'], 'every program can depend on the time zone');
});

test('the cache checks environment inputs reached through runner settings', async t => {
  const key = 'CICI_TEST_CONFIG_MODE', before = process.env[key];
  t.after(() => { if (before === undefined) delete process.env[key]; else process.env[key] = before; });
  delete process.env[key];
  const runner = `import { writeFileSync } from 'node:fs';
    import { mode } from '../../vitest.config.mjs';
    const failed = mode === 'broken';
    writeFileSync(process.argv.find(x => x.startsWith('--outputFile=')).slice(13), '<testcase classname="f.test.js" name="t">' + (failed ? '<failure/>' : '') + '</testcase>');
    process.exitCode = Number(failed);`;
  const repo = repository(t, {
    '.gitignore': 'node_modules', 'f.test.js': '', 'node_modules/vitest/vitest.mjs': runner,
    'vitest.config.mjs': `export { mode } from './settings.mjs';`, 'settings.mjs': `export const mode = process.env.${key};`
  });
  const config = { tests: [{ name: 'unit', adapter: 'vitest', files: ['*.test.js'] }] };
  const result = async () => (await go(repo, { base: null }, config)).results[0];
  assert.equal((await result()).outcome, 'passed');
  assert.equal((await result()).outcome, 'reused');
  process.env[key] = 'broken';
  const failed = await result();
  assert.deepEqual([failed.outcome, failed.digest], ['failed', null]);
  delete process.env[key];
  assert.equal((await result()).outcome, 'reused');
  repo.put({ 'settings.mjs': `import { existsSync } from 'node:fs'; export const mode = existsSync('node_modules/broken') ? 'broken' : '';` });
  assert.equal((await result()).digest, null, 'settings that read other inputs cannot be cached');
  repo.put({ 'node_modules/broken': '' });
  assert.equal((await result()).outcome, 'failed');
});

test('what was left out is reported as not run, and a full run shows what selection missed', async t => {
  const repo = repository(t, source);
  repo.put({ 'src/b.js': 'export const b = 2;' }); repo.commit('break b');
  repo.put({ 'src/a.js': 'export const a = 1; //' });
  const chosen = await go(repo);
  assert.deepEqual(outcomes(chosen), { 'a.test.js > a': 'passed' });
  assert.match(summary(chosen), /1 test file not run/);
  const full = await go(repo, { scope: 'full' });
  assert.deepEqual(full.selection.missed, ['b.test.js > b']);
  assert.deepEqual(full.failed, ['b.test.js > b']);
});

test('a retry that passes is a flake: the run still fails, and the pass is not reused', async t => {
  const counter = `import fs from 'node:fs'; const n = Number(fs.existsSync('n.txt') && fs.readFileSync('n.txt', 'utf8')) + 1; fs.writeFileSync('n.txt', String(n));`;
  const repo = repository(t, { '.gitignore': 'n.txt', 'f.test.js': tests({ f: 'assert.ok(n > 1);' }, counter) });
  repo.put({ 'f.test.js': tests({ f: 'assert.ok(n > 1);' }, `${counter}//`) });
  const run = await go(repo);
  assert.deepEqual(outcomes(run), { 'f.test.js > f': 'flaky' });
  assert.ok(run.results[0].why, 'the reason of the first failure is kept');
  assert.deepEqual(run.failed, ['f.test.js > f']);
  const held = { quarantine: [{ test: 'f.test.js > f', task: 'T1', since: new Date().toISOString() }] };
  rmSync(join(repo.root, 'n.txt'));
  const quarantined = await go(repo, {}, held);
  assert.deepEqual(quarantined.failed, []);
  assert.match(summary(quarantined), /^1 quarantined\./);
  rmSync(join(repo.root, 'n.txt'));
  held.quarantine[0].since = '2026-01-01';
  assert.deepEqual((await go(repo, { now: Date.parse('2026-12-01') }, held)).failed, ['f.test.js > f'], 'quarantine runs out');
});

test('a test that always fails is not a flake because another one with its name passes', async t => {
  const run = await go(repository(t, { 'f.test.js': twins }), { base: null });
  assert.deepEqual(run.results.map(r => r.outcome), ['passed', 'failed']);
});

test('a failing test that disappears on retry has no passing result', async t => {
  const repo = repository(t, { 'f.test.js': tests({ other: '' }, `
    import fs from 'node:fs';
    if (!fs.existsSync('.git/first')) {
      fs.writeFileSync('.git/first', '');
      test('missing on retry', () => assert.fail());
    }
  `) });
  const run = await go(repo, { base: null });
  assert.deepEqual(outcomes(run), { 'f.test.js > missing on retry': 'failed', 'f.test.js > other': 'passed' });
});

test('a runner error without a file is retried on the entire batch', async t => {
  const runner = `import { writeFileSync } from 'node:fs';
    if (process.argv.includes('b.test.js')) process.exit(1);
    writeFileSync(process.argv.find(x => x.startsWith('--outputFile=')).slice(13), '<testcase classname="a.test.js" name="t"/>');`;
  const repo = repository(t, { '.gitignore': 'node_modules', 'a.test.js': '', 'b.test.js': '', 'node_modules/vitest/vitest.mjs': runner });
  const config = { tests: [{ name: 'unit', adapter: 'vitest', files: ['*.test.js'] }] };
  const run = await go(repo, { base: null, scope: 'full' }, config);
  assert.deepEqual(outcomes(run), { 'unit > (did not finish)': 'error' });
});

test('a run that is stopped starts nothing more, and keeps no result it was still checking', async t => {
  const stop = new AbortController(), log = `import fs from 'node:fs'; fs.mkdirSync('.git/ran', { recursive: true }); fs.writeFileSync('.git/ran/' + process.pid, '');`;
  // Fails at once, so the run is stopped while the failure is being repeated.
  const repo = repository(t, Object.fromEntries(Array.from({ length: 6 }, (_, i) => [`t${i}.test.js`, tests({ t: 'assert.ok(false);' }, `${log} await new Promise(r => setTimeout(r, fs.readdirSync('.git/ran').length > 1 ? 20000 : 0));`)])));
  const ran = () => (existsSync(join(repo.root, '.git/ran')) ? readdirSync(join(repo.root, '.git/ran')).length : 0);
  const watch = setInterval(() => { if (ran() > 1) stop.abort(); }, 20);
  t.after(() => clearInterval(watch));
  const run = await go(repo, { scope: 'full', signal: stop.signal }, { policies: { parallelRuns: { value: 1, why: 'one at a time' } } });
  assert.deepEqual([run.finished, run.results, repo.state().read(), ran()], [false, [], [], 2]);
});

test('a test file that dies, or never starts, is a failure', async t => {
  const repo = repository(t, source);
  repo.put({ 'a.test.js': 'process.exit(3);', 'b.test.js': 'import "./nowhere.js";' });
  const run = await go(repo);
  assert.equal(run.failed.length, 2);
  assert.ok(run.results.every(r => r.outcome !== 'passed'), JSON.stringify(outcomes(run)));
});

test('a test file that quits early without an error is a failure, and one that is only a script still counts', async t => {
  const repo = repository(t, source);
  repo.put({ 'a.test.js': tests({ quits: 'process.exit(0);', never: 'assert.ok(false);' }), 'b.test.js': `import assert from 'node:assert'; assert.ok(true);` });
  assert.deepEqual(outcomes(await go(repo)), { 'a.test.js > (no results)': 'error', 'b.test.js > b.test.js': 'passed' });
});

test('a suite that is only a command is one test, or as many as it reports', async t => {
  const repo = repository(t, source), suite = run => ({ tests: [{ name: 'lint', adapter: 'command', run }] });
  assert.deepEqual(outcomes(await go(repo, {}, suite('true'))), { 'lint > true': 'passed' });
  assert.deepEqual((await go(repo, {}, suite('exit 3'))).failed, ['lint > exit 3']);
  const report = `echo '<testsuite><testcase name="a"/><testcase name="b"><failure/></testcase></testsuite>' > $CICI_JUNIT; exit 1`;
  assert.deepEqual(outcomes(await go(repo, {}, suite(report))), { 'lint > a': 'passed', 'lint > b': 'failed' });
  assert.throws(() => repo.config({ tests: [{ name: 'lint', adapter: 'command' }] }), /suite "lint" needs "run"/);
  assert.throws(() => repo.config({ tests: [{ name: 'x', adapter: 'nose' }] }), /needs an adapter: node-test, vitest/);
});

test('a report left by an earlier run is not taken for the answer of this one', async t => {
  const suite = run => ({ tests: [{ name: 'lint', adapter: 'command', run, report: 'r.xml' }] }), old = '<testcase name="old"/>', repo = repository(t, { 'r.xml': old });
  assert.deepEqual(outcomes(await go(repo, {}, suite('true'))), { 'lint > true': 'passed' });
  assert.deepEqual(outcomes(await go(repo, {}, suite('exit 3'))), { 'lint > exit 3': 'failed' });
  assert.deepEqual(outcomes(await go(repo, {}, suite(`echo '<testcase name="new"/>' > r.xml`))), { 'lint > new': 'passed' });
});

test('likely failures get a batch of their own, except in a full run, which starts each runner only for what is chosen and what is left', async t => {
  // Stands in for Vitest: notes the files of each start.
  const runner = `import { appendFileSync, writeFileSync } from 'node:fs'; const a = process.argv, files = a.filter(x => x.endsWith('.test.js'));
    appendFileSync('node_modules/starts', files.join(' ') + '\\n');
    writeFileSync(a.find(x => x.startsWith('--outputFile=')).slice(13), '<testsuite>' + files.map(f => '<testcase classname="' + f + '" name="t"/>').join('') + '</testsuite>');`;
  const files = Object.fromEntries(['a', 'b', 'c', 'd'].map(n => [`${n}.test.js`, ''])), repo = repository(t, { '.gitignore': 'node_modules', ...files, 'node_modules/vitest/vitest.mjs': runner });
  const config = repo.config({ tests: [{ name: 'unit', adapter: 'vitest', files: ['*.test.js'] }], policies: { firstBatchFiles: { value: 1, why: 'small' }, parallelRuns: { value: 1, why: 'so they start in order' } } });
  repo.commit('settings');
  repo.put({ 'a.test.js': '//', 'b.test.js': '//', 'c.test.js': '//' });
  const starts = async scope => {
    rmSync(join(repo.root, 'node_modules/starts'), { force: true });
    await runTests({ config, state: repo.state(), base: 'HEAD', scope, fresh: true });
    return readFileSync(join(repo.root, 'node_modules/starts'), 'utf8').trim().split('\n');
  };
  assert.deepEqual(await starts('selected'), ['a.test.js', 'b.test.js c.test.js']);
  assert.deepEqual(await starts('full'), ['a.test.js b.test.js c.test.js', 'd.test.js']);
});
