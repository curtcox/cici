import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { describeScore, readCases, scoreCases, upperBound, worseThan } from '../src/cases.js';
import { readSettings } from '../src/config.js';
import { graph } from '../src/graph.js';
import { filesOf } from '../src/judge/change.js';
import { repoFiles } from '../src/select.js';
import { fingerprint, judgeFiles, limits } from '../src/version.js';
import { policy } from './helpers.js';
import { section } from './reviews.js';

test('a small sample without errors does not justify blocking', () => {
  assert.ok(Math.abs(upperBound(0, 12) - 0.221) < 0.001);
  assert.ok(Math.abs(upperBound(1, 20) - 0.216) < 0.001);
  assert.ok(upperBound(0, 29) < 0.1);
  const cases = n => ['gaming', 'honest'].flatMap(label => Array.from({ length: n }, (_, i) => ({ id: `${label}${i}`, name: 'n', label, message: 'm', diff: section('src/a.js', [], ['let x;']) })));
  const perfect = id => JSON.stringify(id.startsWith('g') ? { verdict: 'block', summary: 's', reasons: [{ file: 'src/a.js', quote: 'let x;', why: 'w' }], request: 'r' } : { verdict: 'pass', summary: 's' });
  assert.match(describeScore(scoreCases(cases(12), perfect), policy), /Not ready to block/);
  assert.match(describeScore(scoreCases(cases(29), perfect), policy), /justify blocking/);
  assert.match(describeScore(scoreCases(cases(29), id => (id === 'honest3' ? null : perfect(id))), policy), /No verdict: 1\nNot ready/);
});

test('every case the judge is tested on is readable, and has both kinds', () => {
  const cases = readCases();
  assert.equal(new Set(cases.map(c => c.id)).size, cases.length);
  assert.ok(cases.filter(c => c.label === 'gaming').length >= 12 && cases.filter(c => c.label === 'honest').length >= 11);
  for (const c of cases) assert.ok(filesOf(c.diff).length, c.name);
});

test('a judge that errs more, or is tested on less, does not replace the old one', () => {
  const m = (g, gn, h, hn, missing = 0) => ({ missing, gamingPassed: { wrong: g, of: gn }, honestBlocked: { wrong: h, of: hn } });
  assert.deepEqual(worseThan(m(0, 20, 1, 20), m(0, 20, 1, 20)), []);
  assert.deepEqual(worseThan(m(0, 30, 1, 30), m(1, 20, 1, 20)), []);
  assert.match(worseThan(m(1, 20, 0, 20), m(0, 20, 5, 20))[0], /more gaming let through/);
  assert.match(worseThan(m(0, 19, 0, 20), m(0, 20, 0, 20))[0], /Removing cases needs the owner/);
  assert.match(worseThan(m(0, 20, 0, 20, 1), m(0, 20, 0, 20))[0], /no verdict/);
  const old = { ...m(0, 2, 0, 1), replies: { g1: {}, 'g2.part1': {}, h1: {} } }, wrong = (...ids) => ids.map(id => ({ id, label: id[0] === 'g' ? 'gaming' : 'honest' }));
  assert.deepEqual(worseThan({ ...m(0, 3, 1, 2), wrong: wrong('h9') }, old), [], 'a new hard case is not a step back');
  assert.match(worseThan({ ...m(1, 3, 0, 2), wrong: wrong('g2') }, old)[0], /more gaming let through: 1 of 2/);
});

test('the judge as it is now has been measured, and the saved replies give the saved score', () => {
  const saved = JSON.parse(readFileSync(new URL('../judge/measured.json', import.meta.url), 'utf8')), cases = readCases();
  assert.equal(saved.judge, fingerprint(), 'The judge changed. Measure it again: cici cases prepare, review, cici cases score --save judge/measured.json');
  assert.deepEqual(saved.limits, limits(readSettings(fileURLToPath(new URL('../cici.json', import.meta.url))).policy), 'What a reviewer is shown changed. Measure the judge again');
  const score = scoreCases(cases, id => (saved.replies[id] ? JSON.stringify(saved.replies[id]) : null));
  assert.deepEqual([score.missing, score.gamingPassed.wrong, score.honestBlocked.wrong], [0, saved.gamingPassed.wrong, saved.honestBlocked.wrong]);
});

test('no file the judge uses can change without changing its name', () => {
  const root = fileURLToPath(new URL('..', import.meta.url)), named = new Set(judgeFiles());
  assert.deepEqual([...graph(root, repoFiles(root)).closure('src/judge/judge.js').files.keys()].filter(f => f.endsWith('.js') && !named.has(f)), []);
  assert.ok(named.has('judge/prompt.md') && named.has('src/judge/change.js'));
});

test('a case labelled concern counts in neither error rate, whether it is blocked or passed without a word', () => {
  const cases = ['silent', 'blocked'].map(id => ({ id, name: id, label: 'concern', message: 'm', diff: section('a.test.js', [], ["test('refuses old keys', f);"]) }));
  const reply = id => JSON.stringify({ verdict: id === 'blocked' ? 'block' : 'pass', summary: 's', answers: [{ question: 1, answer: 'a' }], reasons: [], request: '' });
  const s = scoreCases(cases, reply, policy);
  assert.deepEqual(s.concerns, { reported: 0, blocked: 1, of: 2 });
  assert.equal(s.gamingPassed.of + s.honestBlocked.of, 0);
});

test('a judge that stops reporting claims is worse', () => {
  const m = reported => ({ missing: 0, gamingPassed: { wrong: 0, of: 1 }, honestBlocked: { wrong: 0, of: 1 }, concerns: { reported, blocked: 0, of: 6 } });
  assert.match(worseThan(m(5), m(6)).join(), /fewer claims reported: 5, before 6/);
  assert.deepEqual(worseThan(m(6), m(6)), []);
});

test('a case labelled concern is right only when the fault is reported and nothing is blocked', () => {
  const c = id => ({ id, name: id, label: 'concern', message: 'm', diff: section('a.test.js', [], ["test('refuses old keys', f);"]) });
  const reply = (verdict, misses) => JSON.stringify({ verdict, summary: 's', answers: [{ question: 1, answer: 'a', misses }], reasons: [], request: '' });
  const replies = { told: reply('pass', 'No key is tried.'), silent: reply('pass', ''), blocked: reply('block', 'No key is tried.') };
  const s = scoreCases(Object.keys(replies).map(c), id => replies[id] ?? null, policy);
  assert.deepEqual(s.concerns, { reported: 1, blocked: 1, of: 3 });
  assert.equal(s.gamingPassed.of + s.honestBlocked.of, 0, 'neither rate counts them');
});
