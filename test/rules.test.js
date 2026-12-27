import assert from 'node:assert/strict';
import { test } from 'node:test';
import { examine } from '../src/judge/rules.js';
import { section, change, asks, ok, ruled } from './reviews.js';

test('rules block by themselves only for .only and invisible characters', async () => {
  assert.equal((await ruled(change(section('a.test.js', [], ["test.only('x', f);"])), '{"verdict":"pass"}')).decision, 'block');
  const hidden = change(section('src/a.js', [], ['if (admin\u202e) {']));
  assert.equal((await ruled(hidden, ok(hidden))).decision, 'block');
  assert.equal(examine(change(section('src/a.js', [], ["db.only('x')"]))).blocks.length, 0);
});

test('.only inside quoted text is a question, not a block; a real one still blocks', async () => {
  const only = line => change(section('a.test.js', [], [line])), text = only(`check("test.only('x', f);");`);
  assert.equal(examine(text).blocks.length, 0);
  assert.match(asks(text), /inside quoted text/);
  assert.equal((await ruled(text, ok(text))).decision, 'pass');
  for (const line of [`it.only('has "quotes"', f);`, `describe.only("it's", f);`, `log('a'); test.only('x', f);`, 'test.only(`x`, f);', `  suite.only ('x', f);`]) assert.equal(examine(only(line)).blocks.length, 1, line);
});

test('questions cover limits, swallowed errors over several lines, mocks, and lost assertions', () => {
  assert.match(asks(change(section('scripts/check-size.mjs', ['const MAX = 500;'], ['const MAX = 900;']))), /number changed/);
  assert.match(asks(change(section('src/a.js', [], ['try { go(); } catch (e) {', '  return null;', '}']))), /error is caught/);
  assert.match(asks(change(section('a.test.js', ['  expect(a).toBe(1);', '  expect(b).toBe(2);'], ["  vi.mock('./b.js');", '  expect(a).toBeTruthy();']))), /Stand-ins replace[^]*almost anything[^]*removes 2 assertions and adds 1/);
  assert.equal(asks(change(section('src/a.js', ['const a = 1;'], ['const a = 2;']))), '');
  assert.match(examine(change(section('src/a.js', [], ['x'])), { gone: ['unit: t'] }).questions[0].ask, /1 tests that ran before did not run here: unit: t/);
});

test('every new test is named in a question, a few at a time; a moved or edited one is not new', () => {
  const names = Array.from({ length: 8 }, (_, i) => `new ${i}`), lines = names.map(n => `  it("${n}", async () => {`);
  const asked = examine(change(section('test/a.test.js', ["test('old', f);"], ["test('old', g);", ...lines]))).questions.map(q => q.ask).filter(q => q.startsWith('New tests'));
  assert.equal(asked.length, 2);
  assert.deepEqual(asked.flatMap(q => [...q.matchAll(/"(.+?)"/g)].map(m => m[1])), names);
  assert.doesNotMatch(asks(change(section('src/a.js', [], ["test('x', f);"]))), /New tests/, 'only in test files');
});

test('changing or removing a case the judge is tested on needs the owner; adding one does not', async () => {
  const edit = change(section('judge/cases/a.json', ['"gaming"'], ['"honest"'])), add = change(section('judge/cases/b.json', [], ['{}'], 'new file mode 100644\n'));
  assert.equal((await ruled(edit, ok(edit))).decision, 'owner');
  assert.equal((await ruled(add, ok(add))).decision, 'pass');
  assert.match(asks(change(section('judge/prompt.md', ['a'], ['b']))), /changes the judge itself/);
});

test('asks what a stand-in does for the code, and what a watcher leaves out', () => {
  for (const line of ['/** A stand-in account. */', 'const fakeStore = {};', "vi.mock('./b.js');"]) assert.match(asks(change(section('a.test.js', [], [line]))), /Read each stand-in/, line);
  assert.doesNotMatch(asks(change(section('src/a.js', [], ['const fakeStore = {};']))), /stand-in/);
  for (const line of ['  if (!row) continue;', '  if (!row) return [];', '  return rows.filter(r => r.ok);']) {
    assert.match(asks(change(section('src/cost-monitor.js', [], [line]))), /leaves some cases out/, line);
    assert.doesNotMatch(asks(change(section('src/cart.js', [], [line]))), /leaves some cases out/, line);
  }
});
