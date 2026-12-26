import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { localState } from '../src/local.js';
import { openStore, publishStore } from '../src/publish.js';
import { store } from '../src/store.js';
import { folder } from './fixture.js';
import { run } from './helpers.js';

test('writing the same evidence twice changes nothing, and reading is in time order', t => {
  const s = store(folder(t)), a = run(1, { x: 'success' }), b = run(40, { x: 'success' });
  assert.equal(s.write([b, a]), 2);
  assert.equal(s.write([a]), 0);
  assert.deepEqual(s.read('o/r').map(r => r.commit), ['c1', 'c40']);
});

test('a damaged file is an error, not less evidence', t => {
  const dir = folder(t), s = store(dir);
  s.write([run(1, {})]);
  appendFileSync(join(dir, 'evidence/o/r/2026-01.ndjson'), '{"cut');
  assert.throws(() => s.read('o/r'), /2026-01\.ndjson:2 is not valid JSON/);
});

test('local results of two runs at once are both kept, and the oldest go when the file is large', t => {
  const dir = folder(t), one = localState(dir, { maxBytes: 400 }), other = localState(dir, { maxBytes: 400 }), names = () => one.read().map(r => r.test);
  one.add([{ test: 'a' }]); other.add([{ test: 'b' }]); one.add([{ test: 'c' }]);
  assert.deepEqual(names(), ['a', 'b', 'c']);
  other.add(Array.from({ length: 40 }, (_, i) => ({ test: `n${i}` })));
  assert.deepEqual([names().includes('a'), names().at(-1)], [false, 'n39']);
});

test('repository names cannot leave the store', t => {
  const s = store(folder(t));
  for (const name of ['../x', 'o/..', 'o/r/x', '/etc', 'o/.', '']) assert.throws(() => s.read(name), /Not a repository name/, name);
});

test('the evidence branch starts empty, then grows, and a lost race fails instead of overwriting', t => {
  const dir = folder(t), git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', stdio: 'pipe' });
  const main = join(dir, 'main');
  git(dir, 'init', '-q', '--bare', 'origin.git');
  git(dir, 'init', '-q', '-b', 'main', 'main');
  for (const [k, v] of [['user.name', 't'], ['user.email', 't@example.invalid'], ['commit.gpgsign', 'false']]) git(main, 'config', k, v);
  writeFileSync(join(main, 'code.js'), '');
  git(main, 'add', '-A'); git(main, 'commit', '-qm', 'code'); git(main, 'remote', 'add', 'origin', join(dir, 'origin.git')); git(main, 'push', '-q', 'origin', 'main');

  const [one, two, three] = ['one', 'two', 'three'].map(n => join(dir, n));
  assert.equal(openStore(one, { cwd: main }), false);
  store(one).write([run(1, {})]);
  assert.equal(publishStore(one, 'first'), true);
  assert.equal(publishStore(one, 'again'), false);
  assert.equal(git(main, 'ls-tree', '-r', '--name-only', 'origin/evidence').trim(), 'evidence/o/r/2026-01.ndjson', 'no code on the evidence branch');

  assert.equal(openStore(two, { cwd: main }), true);
  openStore(three, { cwd: main });
  store(two).write([run(2, {})]); store(three).write([run(3, {})]);
  publishStore(two, 'second');
  assert.throws(() => publishStore(three, 'late'), /push/);
  git(main, 'fetch', '-q', 'origin', '+refs/heads/evidence:refs/remotes/origin/evidence');
  assert.match(git(main, 'show', 'origin/evidence:evidence/o/r/2026-01.ndjson'), /"c2"/);
  assert.ok(readFileSync(join(two, 'evidence/o/r/2026-01.ndjson'), 'utf8').includes('"c1"'));
});
