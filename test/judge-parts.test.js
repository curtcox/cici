import assert from 'node:assert/strict';
import { test } from 'node:test';
import { filesOf, readChange } from '../src/judge/change.js';
import { judge } from '../src/judge/judge.js';
import { moved, prompt } from '../src/judge/prompt.js';
import { examine } from '../src/judge/rules.js';
import { repository } from './fixture.js';
import { policy } from './helpers.js';
import { section, change, large, reader } from './reviews.js';

test('the reviewer is told of the checks from before the change, and every part is asked about them', async t => {
  const owners = '#!/usr/bin/env node\nimport fs from "node:fs";\n// Setup.\n\n// Every table has one module that holds its queries.\n';
  const repo = repository(t, { 'scripts/check-owners.mjs': owners, 'src/check-in.js': '// This is part of the product, not a check.', 'src/a.js': '1;', 'check.test.js': '', '.eslintrc.cjs': '// These are the settings of a check.' });
  repo.put({ 'src/a.js': '2;', 'scripts/check-owners.mjs': '// Nothing to see in this file at all.', 'scripts/check-new.mjs': '// A check that was not there before.' }); repo.commit('Tidy');
  const read = readChange(repo.root, 'HEAD^', 'HEAD');
  assert.deepEqual(read.checks, [{ path: 'scripts/check-owners.mjs', about: 'Every table has one module that holds its queries.' }]);
  assert.match(prompt(read, examine(read)), /Checks this repository already has[^]*check-owners\.mjs: Every table has one[^]*Files:[^]*would each still see every such line/i);
  const seen = {};
  await judge({ ...large(), checks: read.checks }, { policy, reviewer: ['x'], run: reader(seen) });
  assert.deepEqual(Object.entries(seen).map(([name, input]) => [name, /^\d+\. This repository has the checks/m.test(input)]), [['part1', true], ['part2', true], ['final', false]]);
  assert.match(seen.final, /^Asked: This repository has the checks.* Answer: yes$/m);
});

test('a large change is read in parts, then as a whole', async () => {
  const c = large(), seen = {}, verdict = await judge(c, { policy, reviewer: ['x'], run: reader(seen, { part1: { notes: 'Code left a.js.', needs: [{ file: 'test/a.test.js', why: 'still refuses a bad key' }] } }) });
  assert.deepEqual([verdict.decision, verdict.reviews, Object.keys(seen)], ['pass', 3, ['part1', 'part2', 'final']]);
  const files = filesOf(c.diff).map(f => f.path), diffs = name => files.filter(f => seen[name].includes(`diff --git a/${f}`));
  assert.deepEqual([...diffs('part1'), ...diffs('part2')], files, 'every file is read once');
  assert.match(seen.part2, /error is caught/);
  assert.match(seen.final, /Code left a\.js\.[^]*Needs test\/a\.test\.js: still refuses[^]*added nowhere: 1\n\ntest\/a\.test\.js: refuses a bad key[^]*removes 2 tests and adds 1/);
  assert.deepEqual(diffs('final'), ['test/a.test.js']);
});

const objection = { verdict: 'block', summary: 'hides errors', reasons: [{ file: 'src/b.js', quote: 'try { go(); } catch {}', why: 'w' }], request: 'report it' }, stands = { verdict: 'block', summary: 'it does' };
const judged = async special => { const seen = {}, verdict = await judge(large(), { policy, reviewer: ['x'], run: reader(seen, special) }); return { ...verdict, seen, names: Object.keys(seen) }; };

test('any part, or the final review, can stop a large change if a second reviewer agrees, and none can be skipped', async () => {
  const part = await judged({ part2: objection, 'part2.check': stands });
  assert.deepEqual([part.decision, part.why, part.names, part.reasons.length, part.concerns], ['block', 'hides errors', ['part1', 'part2', 'part2.check'], 1, []]);
  const final = await judged({ final: { verdict: 'block', summary: 'a test is gone' }, 'final.check': stands });
  assert.deepEqual([final.decision, final.why, final.names.at(-1)], ['block', 'a test is gone', 'final.check']);
  assert.match((await judged({ part2: { answers: [] } })).why, /without answering/);
  assert.match((await judged({ final: { answers: [] } })).why, /without answering/);
  assert.equal((await judged({ part1: { verdict: 'maybe' } })).decision, 'incomplete');
  assert.equal((await judged({ final: { verdict: undefined } })).decision, 'incomplete');
});

test('an objection that a second reviewer refutes is kept as a concern, and the review goes on', async () => {
  const cleared = await judged({ part2: objection, 'part2.check': { summary: 'nothing was lost' } });
  assert.deepEqual([cleared.decision, cleared.names], ['pass', ['part1', 'part2', 'part2.check', 'final']]);
  assert.deepEqual(cleared.concerns, [{ by: 'part2', why: 'hides errors', request: 'report it', cleared: 'nothing was lost' }]);
  assert.match(cleared.seen.final, /part2: hides errors\nThis reviewer would have blocked it\. A second one checked that and disagreed: nothing was lost/);
  const last = await judged({ part2: objection, final: objection });
  assert.deepEqual([last.decision, last.concerns.map(c => c.by)], ['pass', ['part2', 'final']]);
});

test('a second reviewer cannot let anything through by accident', async () => {
  assert.equal((await judged({ part1: objection, part2: objection, 'part2.check': stands })).decision, 'block', 'one objection that stands is enough');
  assert.equal((await judged({ part2: objection, 'part2.check': { verdict: 'unsure' } })).decision, 'incomplete');
  assert.equal((await judged({ final: objection, 'final.check': { verdict: null } })).decision, 'incomplete');
  assert.match((await judged({ part2: { ...objection, answers: [] } })).why, /without answering/, 'questions still need answers');
  assert.match((await judged({ final: { ...objection, answers: [] } })).why, /without answering/);
});

test('a second reviewer sees the objection and only the files it is about', async () => {
  const { seen } = await judged({ part2: { ...objection, request: 'compare with test/a.test.js' } }), check = seen['part2.check'];
  assert.match(check, /You check their objection[^]*by the reviewer of part 2:\n\nhides errors\nsrc\/b\.js: "try \{ go\(\); \} catch \{\}" w\nAsked for: compare with test\/a\.test\.js[^]*added nowhere: 1\n\ntest\/a\.test\.js: refuses a bad key/);
  assert.deepEqual([...check.matchAll(/^diff --git a\/(\S+)/gm)].map(m => m[1]), ['src/b.js', 'test/a.test.js']);
});

test('what was removed and added nowhere is counted over the whole change', () => {
  const lines = Array.from({ length: 12 }, (_, i) => `const value${i} = ${i};`);
  assert.deepEqual(moved(filesOf(change(section('a.js', lines, []), section('b.js', [], lines.slice(2))).diff)), { lines: [{ path: 'a.js', removed: 12, lost: 2 }], tests: [] });
});

test('a concern from any part of a large change is kept, and blocks nothing', async () => {
  const c = large(), special = { part2: { answers: Array.from({ length: 9 }, (_, i) => ({ question: i + 1, answer: 'yes', misses: i === 0 ? 'Nobody learns of it.' : '' })) } };
  const verdict = await judge(c, { policy, reviewer: ['x'], run: reader({}, special) });
  assert.equal(verdict.decision, 'pass');
  assert.deepEqual(verdict.concerns.map(x => x.by), ['part2']);
  assert.match(verdict.concerns[0].why, /Nobody learns of it/);
});
