import assert from 'node:assert/strict';
import { test } from 'node:test';
import { graph } from '../src/graph.js';
import { changedFiles, repoFiles, select } from '../src/select.js';
import { repository, tests } from './fixture.js';

const files = {
  'src/a.js': `import { b } from './b.js';\nexport const a = b;`, 'src/b.js': 'export const b = 1;', 'src/c.js': 'export default 1;', 'src/data.json': '{}',
  'a.test.js': tests({ a: '' }, `import { a } from './src/a.js';`), 'c.test.js': tests({ c: '' }, `import c from './src/c.js';`),
  'text.test.js': tests({ t: '' }, `const where = './src/data.json';`),
  'reads.test.js': tests({ r: '' }, `import fs from 'node:fs';`), 'computed.test.js': tests({ r: '' }, `const load = n => import(n);`),
  'words.test.js': tests({ 'say import': `const s = { import: 'x', from: 'y' }; assert.ok(s, "import ' from '");` })
};
const choose = (repo, extra = {}) => {
  const all = repoFiles(repo.root);
  return select({ changed: changedFiles(repo.root, 'HEAD'), suites: [{ name: 'unit', files: all.filter(f => f.endsWith('.test.js')) }], graph: graph(repo.root, all), repo: all, ...extra });
};
const names = choice => choice.selected.map(s => s.file);

test('picks tests that reach the change, says how, and adds the ones it cannot be sure of', t => {
  const repo = repository(t, files);
  repo.put({ 'src/b.js': 'export const b = 2;' });
  const choice = choose(repo);
  assert.deepEqual(names(choice), ['a.test.js', 'computed.test.js', 'reads.test.js']);
  assert.deepEqual(choice.selected[0].path, ['a.test.js', 'src/a.js', 'src/b.js']);
  assert.match(choice.selected[2].why, /inputs are unknown: reads\.test\.js uses node:fs/);
  assert.deepEqual(choice.left.map(l => l.file), ['c.test.js', 'text.test.js', 'words.test.js']);
});

test('a file named only in text, a deleted file and a new file all count', t => {
  const repo = repository(t, files);
  repo.put({ 'src/data.json': '[]' });
  assert.ok(names(choose(repo)).includes('text.test.js'));
  repo.git('rm', '-q', 'src/c.js');
  assert.equal(choose(repo).selected.find(s => s.file === 'c.test.js').why, 'it uses src/c.js');
  repo.put({ 'new.test.js': tests({ n: '' }) });
  assert.equal(choose(repo).selected[0].why, 'the test changed');
});

test('changed dependencies or settings, and the setup files settings reach, select everything', t => {
  const repo = repository(t, { ...files, 'vitest.config.js': `export default { setupFiles: ['./setup.js'] };`, 'setup.js': '' });
  repo.put({ 'setup.js': '1;' });
  assert.equal(choose(repo).left.length, 0);
  assert.equal(choose(repo).all, 'setup.js can affect every test');
});

test("a linter's settings, and what they import, count only for a test that uses them", t => {
  const repo = repository(t, { ...files, 'eslint.config.js': `import './src/c.js';`, 'lint.test.js': tests({ l: '' }, `import './eslint.config.js';`) });
  repo.put({ 'eslint.config.js': `import './src/c.js'; //` });
  assert.deepEqual([names(choose(repo)), choose(repo).all], [['lint.test.js', 'computed.test.js', 'reads.test.js'], null]);
  repo.git('checkout', '-q', '.');
  repo.put({ 'src/c.js': 'export default 2;' });
  assert.ok(!names(choose(repo)).includes('a.test.js'));
});

test('no change selects nothing, except what failed last time', t => {
  const repo = repository(t, files);
  assert.deepEqual(names(choose(repo)), []);
  assert.deepEqual(names(choose(repo, { history: new Map([['unit\nc.test.js', { failing: true, lastFailed: '2026-01-01' }]]) })), ['c.test.js']);
});

test('recent failures go first, then the closest to the change', t => {
  const repo = repository(t, { ...files, 'b.test.js': tests({ b: '' }, `import './src/b.js';`) });
  repo.put({ 'src/b.js': '' });
  assert.deepEqual(names(choose(repo)).slice(0, 2), ['b.test.js', 'a.test.js']);
  assert.equal(names(choose(repo, { history: new Map([['unit\nreads.test.js', { lastFailed: '2026-01-01' }]]) }))[0], 'reads.test.js');
});
