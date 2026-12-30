import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { localState } from '../src/local.js';
import { openStore, publishStore } from '../src/publish.js';
import { store } from '../src/store.js';
import { fromArtifact, fromTestRun } from '../src/uploads.js';
import { folder } from './fixture.js';
import { at, run } from './helpers.js';

test('writing the same evidence twice changes nothing, and reading is in time order', t => {
  const s = store(folder(t)), a = run(1, { x: 'success' }), b = run(40, { x: 'success' });
  assert.equal(s.write([b, a]), 2);
  assert.equal(s.write([a]), 0);
  assert.deepEqual(s.read('o/r').map(r => r.commit), ['c1', 'c40']);
});

test('test results are packed, and every one comes back as it was', t => {
  const dir = folder(t), s = store(dir), file = join(dir, 'evidence/o/r/2026-01.ndjson'), text = () => readFileSync(file, 'utf8'), digest = c => `sha256:${c.repeat(64)}`;
  const xml = n => `<testsuites><testsuite>${Array.from({ length: 12 }, (_, i) => `<testcase classname="a.test.js" name="a.test.js &gt; adds ${i}" time="${(n + i) / 1000}"/>`).join('')}<testcase name="alone"><failure/></testcase></testsuite></testsuites>`;
  const uploaded = n => fromArtifact(run(n, {}), 'cici-results', [{ name: 'vitest.xml', text: xml(n) }]);
  const own = fromTestRun(run(3, {}), 'cici-results', { finished: true, selection: { selected: [], left: 0 }, results: [
    { suite: 'u', file: 'a.test.js', test: 'a.test.js > one', outcome: 'passed', ms: 4, digest: digest('1') }, { suite: 'u', file: 'a.test.js', test: 'a.test.js > two', outcome: 'reused', reusedFrom: at(1), digest: digest('1') },
    { suite: 'u', file: 'b.test.js', test: 'b.test.js > one', outcome: 'failed', quarantined: '^x', ms: 5 }, { suite: 'other', file: 'b.test.js', test: 'b.test.js > one', outcome: 'flaky', ms: 5 }] });
  const all = [...uploaded(1), ...uploaded(2), ...own], ordered = all.toSorted((a, b) => (a.at < b.at || (a.at === b.at && a.key < b.key) ? -1 : 1));
  assert.equal(s.write(all), all.length);
  assert.deepEqual(s.read('o/r'), ordered);
  assert.equal(text().split('adds 7').length, 2, 'a name is written once for both runs');
  const lines = text().trim().split('\n').map(l => JSON.parse(l));
  assert.ok(new Set(lines.map(l => l.key)).size === lines.length && lines.every(l => l.at.startsWith('2026-01')), 'an older cici replaces lines by key and sorts them by date');
  assert.ok(lines.every(l => l.kind !== 'result'), 'the results of every suite in an upload are packed, not only the first');
  const before = text();
  assert.equal(s.write(uploaded(2)), 0);
  assert.equal(text(), before, 'the same results again change nothing');
  s.write([{ ...ordered[0], outcome: 'error' }]);
  assert.deepEqual(s.read('o/r'), [{ ...ordered[0], outcome: 'error' }, ...ordered.slice(1)], 'one result can still be replaced');
  const gaps = store(folder(t));
  gaps.write([ordered[0], ordered[2]]);
  assert.deepEqual(gaps.read('o/r'), [ordered[0], ordered[2]], 'part of a report is kept as it is');
  writeFileSync(file, before.split('\n').filter(l => !l.includes('adds 7')).join('\n'));
  assert.throws(() => s.read('o/r'), /names of the tests in .* are missing/);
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
