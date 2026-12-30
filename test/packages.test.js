import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { runFiles } from '../src/adapters.js';
import { bisect } from '../src/bisect.js';
import { withCheckout } from '../src/checkout.js';
import { graph } from '../src/graph.js';
import { digester } from '../src/local.js';
import { packages } from '../src/packages.js';
import { changedFiles, select } from '../src/select.js';
import { outcomes, repository, tests } from './fixture.js';

const manifest = (name, more = {}) => JSON.stringify({ name, type: 'module', ...more });
const uses = (...names) => ({ dependencies: Object.fromEntries(names.map(n => [n, 'workspace:*'])) });
/** Stands in for Vitest: runs each file it is given from the folder it is in, and says where that was. */
const runner = `import { writeFileSync } from 'node:fs'; import { resolve } from 'node:path'; import { pathToFileURL } from 'node:url';
  const a = process.argv, out = a.find(x => x.startsWith('--outputFile=')).slice(13), files = a.filter(x => /\\.test\\.js$/.test(x)), cases = [];
  for (const f of files) { let bad = ''; try { await import(pathToFileURL(resolve(f))); } catch (e) { bad = '<failure message="' + e.message.replace(/[<"&]/g, '') + '"/>'; } cases.push('<testcase classname="' + f + '" name="works">' + bad + '</testcase>'); }
  writeFileSync(out, '<testsuite>' + cases.join('') + '</testsuite>');`;
const files = {
  '.gitignore': 'node_modules', 'package.json': manifest('top'),
  'libs/core/package.json': manifest('@x/core', { exports: { '.': { types: './types.d.ts', default: './src/main.js' }, './data/*': './data/*' } }),
  'libs/core/src/main.js': 'export const core = 1;', 'libs/core/src/unused.js': '', 'libs/core/data/a.json': '{}',
  'libs/core/test/core.test.js': `import { core } from '../src/main.js';\nif (core !== 1) throw new Error('core is ' + core);`,
  'app/package.json': manifest('@x/app', uses('@x/core')),
  'app/test/app.test.js': `import { core } from '@x/core';\nif (core !== 1) throw new Error('core is ' + core);`, 'app/test/data.test.js': `import a from '@x/core/data/a.json' with { type: 'json' };`,
  'app/test/own.test.js': `export {};`, 'other/package.json': manifest('@x/other'), 'other/test/other.test.js': `export {};`
};
const suites = ['libs/core', 'app', 'other'].map(folder => ({ name: folder, in: folder, adapter: 'vitest', files: [`${folder}/test/*.test.js`] }));
/** A workspace after an install: each package has its own runner and links to those it needs. */
function workspace(t, more = {}) {
  const repo = repository(t, { ...files, ...more, ...Object.fromEntries(suites.map(s => [`${s.in}/node_modules/vitest/vitest.mjs`, runner])) });
  mkdirSync(join(repo.root, 'app/node_modules/@x'));
  symlinkSync('../../../libs/core', join(repo.root, 'app/node_modules/@x/core'));
  const config = repo.config({ tests: suites });
  repo.commit('workspace');
  return { ...repo, config };
}
const choose = ({ root, config }, changed = changedFiles(root, 'HEAD')) => select({ changed, suites: config.suites, graph: graph(root, config.repo), repo: config.repo });
const names = choice => choice.selected.map(s => s.file.split('/').at(-1)).sort();

test('a runner is found and run in the folder of each package, and results name files from the top', async t => {
  const { root, config } = workspace(t), seen = {};
  for (const suite of config.suites) Object.assign(seen, outcomes(await runFiles({ root, suite, files: suite.files })));
  assert.deepEqual(seen, {
    'libs/core/test/core.test.js > works': 'passed', 'app/test/app.test.js > works': 'passed', 'app/test/data.test.js > works': 'passed',
    'app/test/own.test.js > works': 'passed', 'other/test/other.test.js > works': 'passed'
  });
});

test('a runner at the top serves a package that has none', async t => {
  const repo = repository(t, { 'a/b/package.json': '{}', 'a/b/x.test.js': '', 'node_modules/vitest/vitest.mjs': runner });
  const [suite] = repo.config({ tests: [{ name: 'b', in: 'a/b', adapter: 'vitest', files: ['a/b/*.test.js'] }] }).suites;
  assert.deepEqual(outcomes(await runFiles({ root: repo.root, suite, files: suite.files })), { 'a/b/x.test.js > works': 'passed' });
});

test('of two files whose names end the same, a result belongs to the one it names exactly', async t => {
  const repo = repository(t, { 'a/package.json': '{}', 'a/deep/test/x.test.js': '', 'a/test/x.test.js': `throw new Error('no');`, 'node_modules/vitest/vitest.mjs': runner });
  const [suite] = repo.config({ tests: [{ name: 'a', in: 'a', adapter: 'vitest', files: ['a/**/*.test.js'] }] }).suites;
  assert.deepEqual(outcomes(await runFiles({ root: repo.root, suite, files: suite.files })), { 'a/deep/test/x.test.js > works': 'passed', 'a/test/x.test.js > works': 'failed' });
});

test('the folder of a suite has to exist inside the repository and hold its files', t => {
  const repo = repository(t, files), suite = { name: 'app', adapter: 'vitest', files: ['app/test/*.test.js'] };
  for (const folder of ['', '.', '..', '../x', '/app', 'app/', './app', 'app/../app', 'nope', 'package.json', 3]) assert.throws(() => repo.config({ tests: [{ ...suite, in: folder }] }), /needs a folder of the repository for "in"/, String(folder));
  assert.throws(() => repo.config({ tests: [{ ...suite, in: 'other' }] }), /is in other, and app\/test\/app\.test\.js is not/);
});

test('an import of another package leads to what it exports, and only tests that reach the change run', t => {
  const repo = workspace(t);
  repo.put({ 'libs/core/src/main.js': 'export const core = 1; //' });
  const choice = choose(repo);
  assert.deepEqual(names(choice), ['app.test.js', 'core.test.js']);
  assert.deepEqual(choice.selected.find(s => s.suite === 'app').path, ['app/test/app.test.js', 'libs/core/src/main.js']);
  assert.deepEqual(names(choose(repo, ['libs/core/data/a.json'])), ['data.test.js']);
  assert.deepEqual(names(choose(repo, ['libs/core/src/unused.js'])), []);
});

test('settings of a package count for its tests and for those that need it, and those at the top for all', t => {
  const repo = workspace(t), core = choose(repo, ['libs/core/package.json']);
  assert.deepEqual(names(core), ['app.test.js', 'core.test.js', 'data.test.js', 'own.test.js']);
  assert.equal(core.all, null);
  assert.equal(core.selected.find(s => s.file.endsWith('own.test.js')).why, 'libs/core/package.json can affect every test that needs libs/core');
  assert.deepEqual(names(choose(repo, ['app/vitest.config.js'])), ['app.test.js', 'data.test.js', 'own.test.js']);
  const all = choose(repo, ['app/package.json', 'pnpm-lock.yaml']);
  assert.deepEqual([all.left, all.all], [[], 'pnpm-lock.yaml can affect every test']);
});

test('a command always runs, and blames only settings that count in its folder', t => {
  const { root, config } = workspace(t), suites = [{ name: 'lint', adapter: 'command', in: 'other', run: 'true', files: ['lint'], always: true }];
  const why = changed => select({ changed, suites, graph: graph(root, config.repo), repo: config.repo }).selected[0].why;
  assert.deepEqual([why(['app/package.json']), why(['other/package.json'])], ['what this suite depends on is unknown', 'other/package.json can affect every test that needs other']);
});

test('a test that reaches into a package it does not list still depends on its settings', t => {
  const repo = workspace(t, { 'other/test/reach.test.js': `import '../../app/helper.js';`, 'app/helper.js': '' });
  assert.ok(names(choose(repo, ['app/package.json'])).includes('reach.test.js'));
});

test('a package whose exports are built depends on all of its files, and one nobody lists makes a test open', t => {
  const repo = workspace(t, {
    'built/package.json': manifest('@x/built', { exports: './dist/index.js' }), 'built/src/deep.js': '',
    'app/package.json': manifest('@x/app', uses('@x/core', '@x/built')), 'app/test/built.test.js': `import '@x/built';`, 'other/test/unlisted.test.js': `import '@x/core';`
  });
  const choice = choose(repo, ['built/src/deep.js']);
  assert.deepEqual(names(choice), ['built.test.js', 'unlisted.test.js']);
  assert.match(choice.selected.find(s => s.suite === 'other').why, /imports @x\/core, which package\.json does not list/);
});

test('what an import can lead to follows "exports", conditions and patterns, or the main file without them', t => {
  const { root } = repository(t, {
    'a/package.json': manifest('a', { exports: { import: './i.js', require: ['./r.cjs', './s.cjs'] } }), 'b/package.json': manifest('b', { main: 'lib/b.js' }),
    'c/package.json': manifest('c', { exports: { './x/*.js': './src/*/index.js', './no': null } }), 'd/package.json': 'not json'
  });
  const all = packages(root, ['a', 'b', 'c', 'd'].map(f => `${f}/package.json`)), find = (name, path) => all.find(name, path)?.flatMap(f => f.paths);
  assert.deepEqual(find('a', '.'), ['a/i.js', 'a/r.cjs', 'a/s.cjs']);
  assert.deepEqual([find('b', '.'), find('b', './deep')], [['b/lib/b.js', 'b/index'], ['b/deep']]);
  assert.deepEqual([find('c', './x/y.js'), find('c', './no'), find('c', './z')], [['c/src/y/index.js'], [], []]);
  assert.equal(find('elsewhere', '.'), undefined);
  assert.deepEqual([all.owner('d/x/y.js'), all.owner('y.js')], ['d', '']);
});

test('a result is reused only while the packages under it are the same', t => {
  const { root, put, config } = workspace(t), of = name => { const s = config.suites.find(x => x.name === name); return digester({ root, graph: graph(root, config.repo), repo: config.repo })(s, s.files[0]); };
  const [app, other] = [of('app'), of('other')];
  assert.match(app, /^sha256:/);
  put({ 'libs/core/src/main.js': 'export const core = 2;' });
  assert.notEqual(of('app'), app);
  assert.equal(of('other'), other);
  put({ 'other/package.json': manifest('@x/other', { sideEffects: false }) });
  assert.notEqual(of('other'), other);
});

test('another checkout uses its own copy of each package, not the one people work on', async t => {
  const repo = workspace(t), good = repo.git('rev-parse', 'HEAD');
  repo.put({ 'libs/core/src/main.js': 'export const core = 2;' });
  const broken = repo.commit('Break core');
  repo.put({ 'app/test/own.test.js': 'export {}; //' }); repo.commit('Something else');
  repo.put({ 'libs/core/src/main.js': 'export const core = 1; // not committed' });
  const found = await bisect({ config: repo.config, test: 'app/test/app.test.js > works', good });
  assert.deepEqual([found.commit, found.exact], [broken, true]);
  await withCheckout(repo.root, broken, work => assert.match(readFileSync(join(work, 'app/node_modules/@x/core/src/main.js'), 'utf8'), /core = 2/));
  assert.equal(repo.git('worktree', 'list').split('\n').length, 1);
  assert.match(readFileSync(join(repo.root, 'app/node_modules/vitest/vitest.mjs'), 'utf8'), /outputFile/, 'the dependencies are still there');
});

test('a full run needs nothing to compare with, and any other says so', t => {
  const repo = repository(t, { 'a.test.js': tests({ a: '' }) });
  repo.put({ 'cici.json': JSON.stringify({ tests: [{ name: 'unit', adapter: 'node-test', files: ['*.test.js'] }] }) });
  const cici = (...args) => spawnSync(process.execPath, [fileURLToPath(new URL('../src/cli.js', import.meta.url)), 'test', ...args], { cwd: repo.root, encoding: 'utf8' });
  const full = cici('--full');
  assert.equal(full.status, 0, full.stderr);
  assert.match(full.stdout, /1 passed/);
  assert.equal(cici().status, 1);
  assert.equal(cici('--full', '--base', 'nope').status, 1, 'a base that was asked for has to exist');
});
