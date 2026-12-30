import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyze } from '../src/analyze.js';
import { openResponses, quiet } from '../src/quiet.js';
import { makeRecord } from '../src/records.js';
import { report } from '../src/report.js';
import { currentFindings, respond, responsePolicy } from '../src/respond.js';
import { at, policy, run } from './helpers.js';

const on = day => ({ policy, now: Date.parse(at(day)) });
const nightly = (day, outcome = 'success', options = {}) => run(day, { soak: outcome }, { name: 'Nightly', event: 'schedule', commit: 'c1', ...options });
/** The analysis of some records on a day, once cici has recorded what to do about them. */
function look(records, day) {
  const findings = currentFindings(analyze(records, on(day)), on(day)), opened = respond({ repo: 'o/r', records, findings, responses: responsePolicy(), now: on(day).now });
  return analyze([...records, ...opened], on(day));
}
const subjects = list => list.map(r => `${r.finding}: ${r.subject}`).sort();

test('a repository is quiet when no new commit was seen for weeks, whatever runs on the old one', () => {
  const runs = [run(1, { unit: 'success' }), nightly(2), nightly(20)];
  assert.equal(quiet(runs, on(21)), null);
  assert.deepEqual(quiet(runs, on(22)), { since: at(1), runs: 2, runnerMs: runs[1].runnerMs + runs[2].runnerMs });
  assert.equal(quiet([...runs, run(15, { unit: 'success' })].sort((a, b) => (a.at < b.at ? -1 : 1)), on(22)), null);
  assert.equal(quiet([], on(22)), null);
});

test('a historical view counts only completed repeats toward a quiet repository’s runner time', () => {
  const original = run(1, { unit: 'success' }), pending = nightly(22, 'success', { end: at(23) });
  assert.deepEqual(quiet([original, pending], on(22)), { since: at(1), runs: 0, runnerMs: 0 });
  assert.deepEqual(quiet([original, pending], on(23)), { since: at(1), runs: 1, runnerMs: pending.runnerMs });
});

test('a bot\'s branch is not someone at work, and a person\'s branch is, as is a bot\'s change once it is merged', () => {
  const later = (branch, event = 'pull_request') => quiet([run(1, { unit: 'success' }), run(15, { unit: 'success' }, { branch, event })], on(25));
  assert.equal(later('dependabot/npm/x').since, at(1));
  assert.equal(later('renovate/x').since, at(1));
  assert.equal(later('fix-it'), null);
  assert.equal(later('dependabot-fixes'), null);
  assert.equal(quiet([run(1, { unit: 'success' }), run(14, { unit: 'success' }, { branch: 'dependabot/x', commit: 'b' }), run(15, { unit: 'success' }, { commit: 'b' })], on(25)), null);
});

test('in a quiet repository only repeated runs and what broke lately are left to do, and the rest stays open', () => {
  const records = [run(1, { unit: 'failure' }), ...Array.from({ length: 27 }, (_, i) => nightly(i + 2, i > 20 ? 'failure' : 'success'))];
  const early = look(records.slice(0, 5), 6), late = look(records, 29);
  assert.deepEqual([early.quiet, subjects(openResponses(early, on(6)).wait)], [null, []]);
  const busy = look([...records, run(29, { lint: 'success' }, { name: 'Lint' })], 29);
  assert.deepEqual([busy.quiet, subjects(openResponses(busy, on(29)).wait)], [null, []], 'in use, an old problem is still work to do');
  const { act, wait } = openResponses(late, on(29));
  assert.deepEqual(subjects(act), ['always-red: Nightly: soak', 'repeats: Nightly']);
  assert.ok(subjects(wait).includes('red: CI: unit'));
  assert.ok(wait.every(r => !r.closedAt));
});

test('the page sets a quiet repository apart, everywhere that it could hide the others', () => {
  const old = look([run(1, { unit: 'failure' }), nightly(2)], 40), used = look([run(39, { unit: 'success' })], 40);
  const page = report([{ repo: 'o/old', a: old }, { repo: 'o/used', a: used }], on(40)), part = title => page.split(`## ${title}\n`)[1].split('\n## ')[0];
  assert.match(page, /\*\*0 of 1 workflow red\.\*\* .* Not counting one quiet repository\.\n/);
  assert.match(part('What to do'), /^\nNothing\.\n\n\*\*o\/old is quiet\.\*\* Its last new commit was on 2026-01-01, so 1 finding waits until someone works on it again\. 1 run since then took 1 min of runner time\.\n/);
  assert.match(part('What is red'), /^\nNothing is red\.\n\n\*\*In quiet repositories:\*\*\n\n\*\*o\/old: CI\*\* has failed/);
  assert.doesNotMatch(report([{ repo: 'o/used', a: used }], on(40)), /quiet/i);
});

test('nothing is said to be not working where nobody works', () => {
  const stale = [1, 2].map(n => makeRecord('response', { repo: 'o/r', at: at(1), id: `red/${n}` }, { id: `red/${n}`, finding: 'red', subject: `CI: ${n}`, detail: 'x', action: 'now', closedAt: null, ms: null }));
  const page = commits => report([{ repo: 'o/r', a: analyze([...commits, ...stale], on(60)) }], on(60));
  assert.match(page([run(1, { unit: 'success' }), run(59, { unit: 'success' })]), /Responses that are not working/);
  assert.doesNotMatch(page([run(1, { unit: 'success' })]), /Responses that are not working/);
});
