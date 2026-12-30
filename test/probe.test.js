import assert from 'node:assert/strict';
import { test } from 'node:test';
import { probe, turns } from '../src/probe.js';
import { repository, tests, twins } from './fixture.js';

/** Counts its runs. A test that needs an odd number fails every second time, so testing the probe takes no luck. */
const EVERY_SECOND = `import fs from 'node:fs'; const n = Number(fs.existsSync('n.txt') && fs.readFileSync('n.txt', 'utf8')) + 1; fs.writeFileSync('n.txt', String(n));`;

test('finds planted flaky, slow and order-dependent tests, names the cause, and leaves honest ones alone', async t => {
  const repo = repository(t, {
    '.gitignore': 'n.txt',
    'flaky.test.js': tests({ sometimes: 'assert.ok(n % 2);', steady: '' }, EVERY_SECOND),
    'slow.test.js': `import { test } from 'node:test'; test('waits', () => new Promise(r => setTimeout(r, 350)));`,
    'order.test.js': tests({ innocent: '', fills: 'cache.set(1, 1);', bystander: 'assert.ok(LIMIT);', needs: 'assert.ok(cache.has(1));', dirties: 'list.push(1);', 'broken by': 'assert.equal(list.length, 0);' }, 'const cache = new Map();\nconst list = [];\nconst LIMIT = 3;'),
    'honest.test.js': tests({ one: 'reset(); list.push(1);', two: 'reset(); assert.equal(list.length, 0);' }, 'let list;\nconst reset = () => { list = []; };')
  });
  const config = repo.config({ policies: { probeRepeats: { value: 2, why: 'quick' }, slowTestMs: { value: 300, why: 'quick' }, parallelRuns: { value: 2, why: 'quick' } } });
  const found = await probe({ config, state: repo.state(), minutes: 2 });
  const by = Object.fromEntries(found.findings.map(f => [f.test, f]));
  assert.deepEqual(Object.entries(by).map(([n, f]) => `${n}: ${f.finding}`).sort(), ['flaky.test.js > sometimes: flaky', 'order.test.js > broken by: order-dependent', 'order.test.js > needs: order-dependent', 'slow.test.js > waits: slow']);
  assert.deepEqual([by['order.test.js > needs'].needs, by['order.test.js > needs'].state], [['order.test.js > fills'], ['cache']]);
  assert.deepEqual([by['order.test.js > broken by'].brokenBy, by['order.test.js > broken by'].state], [['order.test.js > dirties'], ['list']]);
  assert.equal(found.probed - found.independent, 2);
  assert.equal(found.left, 0);
});

test('files take turns, also on a machine that remembers nothing', () => {
  const files = ['a', 'b', 'c', 'd'], first = (last, at) => { const rank = turns(last, at); return files.toSorted((x, y) => (rank(x) < rank(y) ? -1 : 1))[0]; };
  const weeks = Array.from({ length: 40 }, (_, i) => new Date(Date.UTC(2026, 0, 1 + 7 * i)).toISOString());
  assert.deepEqual([...new Set(weeks.map(at => first({}, at)))].sort(), files);
  assert.equal(first({ a: weeks[2], b: weeks[1], c: weeks[3], d: weeks[4] }, weeks[5]), 'b');
  assert.equal(first({ a: weeks[2], b: weeks[1], d: weeks[4] }, weeks[5]), 'c', 'one that was never looked at');
});

test('stops when its time is up and says what is left', async t => {
  const repo = repository(t, { 'a.test.js': tests({ a: '' }) });
  const config = repo.config({ policies: { probeRepeats: { value: 1, why: 'quick' } } });
  const { probed, left, scope } = await probe({ config, state: repo.state(), minutes: 0 });
  assert.deepEqual([probed, left, scope], [0, 1, 'full']);
  const selected = await probe({ config, state: repo.state(), files: ['a.test.js'], minutes: 1 });
  assert.deepEqual([selected.left, selected.scope], [0, 'selected']);
});

test('two tests with one name are not a flaky test', async t => {
  const repo = repository(t, { 'f.test.js': twins }), config = repo.config({ policies: { probeRepeats: { value: 2, why: 'quick' } } });
  assert.deepEqual((await probe({ config, state: repo.state(), minutes: 1 })).findings, []);
});

test('when two suites run one file, each has its own findings, and a time that is not a number is refused', async t => {
  const repo = repository(t, { '.gitignore': 'n.txt', 'f.test.js': tests({ f: 'assert.ok(n % 2);' }, EVERY_SECOND) }), suite = name => ({ name, adapter: 'node-test', files: ['f.test.js'] });
  const config = repo.config({ tests: [suite('one'), suite('two')], policies: { probeRepeats: { value: 2, why: 'quick' }, parallelRuns: { value: 1, why: 'they share a counter' } } });
  const found = await probe({ config, state: repo.state(), minutes: 1 });
  assert.deepEqual(found.findings.map(f => [f.suite, f.finding]).sort(), [['one', 'flaky'], ['two', 'flaky']]);
  await assert.rejects(probe({ config, state: repo.state(), minutes: NaN }), /--minutes needs a number/);
});
