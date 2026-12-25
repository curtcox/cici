import assert from 'node:assert/strict';
import { test } from 'node:test';
import { probe } from '../src/probe.js';
import { repository, tests } from './fixture.js';

test('finds planted flaky, slow and order-dependent tests, names the cause, and leaves honest ones alone', async t => {
  const repo = repository(t, {
    '.gitignore': 'n.txt',
    // Fails every second run, so this test of the probe does not depend on luck.
    'flaky.test.js': tests({ sometimes: 'assert.ok(n % 2);', steady: '' }, `import fs from 'node:fs'; const n = Number(fs.existsSync('n.txt') && fs.readFileSync('n.txt', 'utf8')) + 1; fs.writeFileSync('n.txt', String(n));`),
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

test('stops when its time is up and says what is left', async t => {
  const repo = repository(t, { 'a.test.js': tests({ a: '' }) });
  assert.deepEqual(await probe({ config: repo.config(), state: repo.state(), minutes: 0 }).then(p => [p.probed, p.left]), [0, 1]);
});
