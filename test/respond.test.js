import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyze } from '../src/analyze.js';
import { findMisses, selectionMisses } from '../src/misses.js';
import { currentFindings, proposals, respond, responsePolicy } from '../src/respond.js';
import { fromProbe, fromTestRun } from '../src/uploads.js';
import { at, policy, run } from './helpers.js';

const ms = d => Date.parse(at(d));
const findings = (records, now) => currentFindings(analyze(records, { policy, now }), { policy, now });
const step = (records, now, responses = responsePolicy()) => respond({ repo: 'o/r', records, findings: findings(records, now), responses, now });

test('a finding opens one response, stays open quietly, and closes with the time it took', () => {
  const records = [run(1, { x: 'failure' })];
  const opened = step(records, ms(2));
  assert.deepEqual(opened.map(r => [r.id, r.action]), [['red/CI: x', 'now']]);
  assert.deepEqual(step([...records, ...opened], ms(3)), []);
  const [closed] = step([...records, ...opened, run(4, { x: 'success' })], ms(5));
  assert.equal(closed.key, opened[0].key);
  assert.equal(closed.ms, 3 * 86_400_000);
});

test('a response can be switched off, but only with a reason', () => {
  const records = [run(1, { x: 'failure' })], off = responsePolicy({ red: { action: 'none', why: 'an experiment' } });
  assert.deepEqual(step(records, ms(2), off), []);
  assert.deepEqual(step([...records, ...step(records, ms(2))], ms(3), off).map(r => [r.id, r.closedAt]), [['red/CI: x', at(3)]], 'and what was open is closed');
  assert.throws(() => responsePolicy({ red: { action: 'none' } }), /needs an "action"/);
  assert.throws(() => responsePolicy({ rde: { action: 'none', why: 'x' } }), /unknown response/);
});

test('a response that does not work is questioned', () => {
  const open = step([run(1, { x: 'failure' })], ms(2));
  assert.deepEqual(proposals(open, { policy, now: ms(5) }), []);
  assert.match(proposals(open, { policy, now: ms(20) })[0], /"red": 1 of 1 still open after 7 days/);
});

test('one bad commit is one missed problem, however many jobs it fails', () => {
  const [miss, ...more] = findMisses('o/r', [run(1, { x: 'success', y: 'success' }), run(2, { x: 'failure', y: 'failure' }), run(3, { x: 'failure', y: 'failure' })]);
  assert.equal(more.length, 0);
  assert.deepEqual([miss.passedAt, miss.failedAt, miss.jobs, miss.unnoticedMs], ['c1', 'c2', ['CI: x', 'CI: y'], 60_000]);
});

test('a flake, a pull request, and a check that never passed are not missed problems', () => {
  assert.deepEqual(findMisses('o/r', [run(1, { x: 'success' }), run(2, { x: 'failure' }, { id: 5 }), run(2, { x: 'success' }, { id: 5, attempt: 2 })]), []);
  assert.deepEqual(findMisses('o/r', [run(1, { x: 'success' }), run(2, { x: 'failure' }, { event: 'pull_request' })]), []);
  assert.deepEqual(findMisses('o/r', [run(1, { x: 'failure' }), run(2, { x: 'failure' })]), []);
});

test('a command that passed in another workflow on the same commit is flaky, not missed', () => {
  const job = (day, name, step, outcome, os = 'linux') => { const r = run(day, { [name]: outcome === 'failed' ? 'failure' : 'success' }, { name, id: `${day}-${name}` }); Object.assign(r.jobs[0], { os, steps: [{ name: step, outcome, ms: 20_000 }] }); return r; };
  const both = (step, os) => [job(1, 'CI', step, 'passed'), job(1, 'Deploy', step, 'passed', os), job(2, 'CI', step, 'passed'), job(2, 'Deploy', step, 'failed', os)];
  const found = runs => { const past = [...runs, ...findMisses('o/r', runs)]; return findings(past, ms(3)).filter(f => ['missed', 'flaky'].includes(f.finding)).map(f => `${f.finding} ${f.subject}, ${f.detail.slice(0, 13)}`.trim()); };
  assert.deepEqual(found(both('Run npm test')), ['flaky Deploy: Deploy, failed 1 of 2']);
  assert.deepEqual(found(both('Test')), ['missed commit c2, 1 job passed'], 'a name someone chose can hide another command');
  assert.deepEqual(found(both('Run npm test', 'windows')), ['missed commit c2, 1 job passed'], 'another system');
  assert.deepEqual(found([...both('Run npm test').slice(0, 2), job(2, 'CI', 'Run npm test', 'failed'), job(2, 'Deploy', 'Run npm test', 'failed')]), ['missed commit c2, 2 jobs passed'], 'broken in both');
});

test('a missed problem is dropped once a later run shows that it was a flake', () => {
  const runs = [run(1, { x: 'success' }), run(2, { x: 'failure' }, { id: 5 })], stored = findMisses('o/r', runs), again = run(2, { x: 'success' }, { id: 5, attempt: 2 });
  const missed = records => findings(records, ms(3)).filter(f => f.finding === 'missed').length;
  assert.deepEqual([missed([...runs, ...stored]), missed([...runs, again, ...stored])], [1, 0]);
});

test('uploads are untrusted: unknown outcomes are errors and odd shapes are refused', () => {
  const from = run(1, {}), selection = { selected: [], left: 2, missed: ['t', 7] };
  const [a, b, s] = fromTestRun(from, 'cici-results', { results: [{ suite: 'u', test: 'a', outcome: 'PASSED!' }, { suite: 'u', test: 'b', outcome: 'reused', digest: '../../x' }], selection, finished: 'yes' });
  assert.deepEqual([a.outcome, b.outcome, b.digest], ['error', 'reused', null]);
  assert.deepEqual([s.missed, s.finished, s.repo], [['t'], false, 'o/r']);
  assert.throws(() => fromTestRun(from, 'x', { results: 'none' }), /not a cici test run/);
});

test('a later probe of the file without the finding closes it; a probe of other files does not', () => {
  const probe = (day, files, found, left = 1) => fromProbe(run(day, {}), 'p', { probed: 1, independent: 1, files, left, findings: found.map(test => ({ finding: 'slow', test, file: 'a.test.js', detail: 'takes 2000 ms' })) });
  const first = probe(1, ['a.test.js'], ['a.test.js > t']);
  const count = more => findings([...first, ...more], ms(9)).filter(f => f.finding === 'slow').length;
  assert.deepEqual([count([]), count(probe(2, ['b.test.js'], [])), count(probe(2, ['a.test.js'], [])), count(probe(2, ['b.test.js'], [], 0))], [1, 1, 0, 0]);
});

test('a targeted probe covers only its files and a rerun supersedes the earlier attempt', () => {
  const probe = (day, files, found, { attempt = 1, scope = 'full', left = 0 } = {}) => fromProbe(run(day, {}, { id: 1, attempt }), 'p', {
    probed: files.length, independent: files.length, files, left, scope,
    findings: found.map(file => ({ finding: 'slow', test: `${file} > t`, file, detail: 'takes 2000 ms' }))
  });
  const first = probe(1, ['a.test.js', 'b.test.js'], ['a.test.js', 'b.test.js']);
  const retry = probe(2, ['a.test.js'], [], { attempt: 2, scope: 'selected' });
  const a = analyze([...first, ...retry], { policy, now: ms(3) });
  assert.deepEqual(a.testFindings.map(f => f.file), ['b.test.js']);
  assert.equal(a.probe.scope, 'selected');
  const finish = probe(3, ['a.test.js'], [], { attempt: 3 });
  assert.deepEqual(analyze([...first, ...retry, ...finish], { policy, now: ms(4) }).testFindings, []);
});

test('a test whose result changed on one commit is work, until it has not happened for a while', () => {
  const tested = (day, commit, outcomes, id = day) => fromTestRun(run(day, {}, { commit, id }), 'c', { results: Object.entries(outcomes).map(([test, outcome]) => ({ suite: 'u', test, outcome })), selection: { selected: [], left: 0, missed: [] }, finished: true });
  const records = [...tested(1, 'c1', { retried: 'flaky', rerun: 'failed', broken: 'failed' }), ...tested(2, 'c1', { retried: 'passed', rerun: 'passed', broken: 'failed' }, 7), ...tested(3, 'c3', { broken: 'passed' })];
  const flaky = day => findings(records, ms(day)).map(f => [f.id, f.detail]);
  assert.deepEqual(flaky(4), [['flaky/retried', 'failed on 1 commit where it also passed, last on 2026-01-01'], ['flaky/rerun', 'failed on 1 commit where it also passed, last on 2026-01-01']]);
  assert.deepEqual(flaky(1 + policy.trendDays + 1), []);
});

test('two tests with one name, or in two jobs of a matrix, are not one that changed its result', () => {
  const upload = (job, outcomes, id = 1) => fromTestRun(run(1, {}, { id }), job, { results: outcomes.map(outcome => ({ suite: 'u', test: 'same', outcome })), selection: { selected: [], left: 0, missed: [] }, finished: true });
  const flaky = records => findings(records, ms(2)).length;
  assert.equal(flaky(upload('c', ['passed', 'failed'])), 0);
  assert.equal(flaky([...upload('node-22', ['passed']), ...upload('node-26', ['failed'])]), 0);
  assert.equal(flaky([...upload('c', ['passed', 'failed']), ...upload('c', ['passed', 'passed'], 2)]), 1);
});

test('test results with the same artifact name in different workflows or environments are separate evidence', () => {
  const upload = (day, outcome, name, node) => {
    const r = run(day, {}, { name, commit: 'same' });
    return [r, ...fromTestRun(r, 'cici-results', { selection: {}, results: [{ suite: 'unit', test: 't', outcome }], env: { os: 'linux', node } })];
  };
  const failed = upload(1, 'failed', 'CI', '22'), differentWorkflow = upload(2, 'passed', 'Deploy', '22'), differentNode = upload(3, 'passed', 'CI', '26');
  const look = records => analyze(records, { policy, now: ms(8) }).tests.unstable;
  assert.deepEqual(look([...failed, ...differentWorkflow, ...differentNode]), []);
  assert.deepEqual(look([...failed, ...differentWorkflow, ...differentNode, ...upload(4, 'passed', 'CI', '22')]), [{ test: 't', commits: 1, last: at(1) }]);
});

test('the most recent flaky failure survives grouping by commit and artifact', () => {
  const upload = (day, commit) => fromTestRun(run(day, {}, { commit }), 'cici-results', { selection: {}, results: [{ suite: 'unit', test: 't', outcome: 'flaky' }] });
  const a = analyze([...upload(2, 'a'), ...upload(3, 'b'), ...upload(20, 'a')], { policy, now: ms(21) });
  assert.deepEqual(a.tests.unstable, [{ test: 't', commits: 2, last: at(20) }]);
});

test('what a pull request uploads opens no work and is not the repository\'s result', () => {
  const upload = event => {
    const from = run(1, { x: 'success' }, { event });
    return [...fromTestRun(from, 'c', { results: [{ suite: 'u', test: 'forged', outcome: 'failed' }], selection: { selected: [], left: 1, missed: ['forged'] }, scope: 'full', finished: true }),
      ...fromProbe(from, 'c', { probed: 1, independent: 0, files: ['a'], left: 0, findings: [{ finding: 'flaky', test: 'forged', file: 'a', detail: 'x' }] })];
  };
  const seen = event => { const all = upload(event); return [findings(all, ms(2)).length, selectionMisses(all.filter(r => r.kind === 'selection')).length, analyze(all, { policy, now: ms(2) }).tests.recorded]; };
  assert.deepEqual(seen('pull_request'), [0, 0, 0]);
  assert.deepEqual(seen('push'), [1, 1, 1]);
});
