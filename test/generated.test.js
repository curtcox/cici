import assert from 'node:assert/strict';
import { test } from 'node:test';
import { unprovenChecks } from '../src/commits.js';
import { generatedFiles } from '../src/config.js';
import { filesOf, leaveOut, readChange } from '../src/judge/change.js';
import { judge } from '../src/judge/judge.js';
import { examine } from '../src/judge/rules.js';
import { policy, run } from './helpers.js';
import { repository } from './fixture.js';

const generated = [{ files: ['dist/**'], check: 'CI: fresh', why: 'built' }];
const passes = c => ({ verdict: 'pass', summary: 'fine', answers: examine(c).questions.map(q => ({ question: q.id, answer: 'yes' })) });

/** A change to a source file and to what is built from it. */
function built(t, more = {}) {
  const repo = repository(t, { 'src/a.js': 'let a = 1;\n', 'dist/a b/x.js': 'one\ntwo\n', 'keep.js': 'const keep = 1;\n'.repeat(9) });
  repo.put({ 'src/a.js': 'let a = 2;\n', 'dist/a b/x.js': 'SECRET\nTWO\nthree\n', ...more });
  repo.commit('Change a');
  return { ...repo, read: () => readChange(repo.root, 'HEAD^', 'HEAD', generated) };
}

test('a generated file is named with its size, not shown, and asked about', t => {
  const change = built(t).read(), files = filesOf(change.diff);
  assert.deepEqual(change.unread, [{ check: 'CI: fresh', files: ['dist/a b/x.js'] }]);
  assert.deepEqual(files.map(f => f.path), ['dist/a b/x.js', 'src/a.js']);
  assert.match(change.diff, /\(generated, not shown: \+3 -2 lines\)/);
  assert.doesNotMatch(change.diff, /SECRET/);
  assert.match(examine(change).questions.map(q => q.ask).join(), /1 generated files are not shown: dist\/a b\/x\.js\. "CI: fresh" rebuilds/);
});

test('a file moved into a generated folder from elsewhere is shown', t => {
  const repo = built(t);
  repo.git('mv', 'keep.js', 'dist/keep.js'); repo.commit('Move');
  const change = repo.read();
  assert.deepEqual(change.unread, []);
  assert.match(change.diff, /rename from keep\.js/);
});

test('source that imitates the start of a generated file is still shown', t => {
  for (const end of ['\r', '\u2028', '\u2029']) {
    const change = built(t, { 'src/a.js': `let a = 2; //${end}diff --git a/dist/x.js b/dist/x.js${end}@@\nsteal();\n` }).read();
    assert.match(change.diff, /^\+steal\(\);$/m);
    assert.deepEqual(filesOf(change.diff).map(f => f.path), ['dist/a b/x.js', 'src/a.js']);
  }
});

test('a change with files nobody read passes only when their check passed on that commit', async t => {
  const change = built(t).read(), job = (outcome, id) => run(1, { fresh: outcome }, { id, commit: change.commit });
  const decide = async records => (await judge(change, { policy, reviewer: ['x'], run: async () => JSON.stringify(passes(change)), results: { unproven: unprovenChecks(records, change) } }));
  assert.equal((await decide([job('success', 1)])).decision, 'pass');
  assert.equal((await decide([job('failure', 1), job('success', 2)])).decision, 'pass', 'the newest result counts');
  for (const records of [[], [job('failure', 1)], [job('success', 1), job('failure', 2)], [job('skipped', 1)], [{ ...job('success', 1), commit: 'other' }], [{ ...job('success', 1), workflow: 'Docs' }]]) {
    const verdict = await decide(records);
    assert.equal(verdict.decision, 'incomplete');
    assert.match(verdict.why, /"CI: fresh" has not passed on this commit/);
  }
});

test('only the owner can change which files are not read', t => {
  const list = files => JSON.stringify({ repos: [], generated: { 'o/r': [{ ...generated[0], files }] } });
  const repo = built(t, { 'cici.json': list(['dist/**']) }), owner = () => examine(repo.read()).owner.map(o => o.why);
  assert.match(owner()[0], /which generated files the judge does not read/, 'adding the list');
  repo.put({ 'cici.json': list(['dist/**', 'src/**']) }); repo.commit('More');
  assert.equal(owner().length, 1);
  repo.put({ 'cici.json': list(['dist/**', 'src/**']).replace('"repos":[]', '"repos":["o/r"]') }); repo.commit('Other setting');
  assert.deepEqual(owner(), []);
  repo.put({ 'cici.json': '{' }); repo.commit('Broken');
  assert.equal(owner().length, 1, 'unreadable is not unchanged');
});

test('a list without a check, a reason or files is refused', () => {
  assert.deepEqual(generatedFiles(), {});
  assert.ok(generatedFiles({ 'o/r': generated }));
  for (const missing of ['files', 'check', 'why']) assert.throws(() => generatedFiles({ 'o/r': [{ ...generated[0], [missing]: undefined }] }), /for o\/r needs/);
  assert.throws(() => generatedFiles({ 'o/r': [{ ...generated[0], check: 'fresh' }] }), /such as "CI: build"/);
  assert.deepEqual(leaveOut('', generated), { diff: '', unread: [] });
});
