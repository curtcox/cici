import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyze } from '../src/analyze.js';
import { onePerCause } from '../src/causes.js';
import { runRecord } from '../src/records.js';
import { report } from '../src/report.js';
import { currentFindings, respond, responsePolicy } from '../src/respond.js';
import { apiJob, apiRun, at, policy } from './helpers.js';

/** A run from its jobs: name to the step it failed at, or null if it passed. Those in `last` start when the others have ended. */
const ran = (day, jobs, { last = [], hour = 0, ...options } = {}) => runRecord({
  repo: 'o/r', defaultBranch: 'main', keepStepMs: 10_000,
  run: apiRun({ id: day * 100 + hour, start: at(day, hour), commit: `c${day}`, conclusion: Object.values(jobs).some(Boolean) ? 'failure' : 'success', ...options }),
  jobs: Object.entries(jobs).map(([name, step]) => {
    const start = at(day, hour, last.includes(name) ? 5 : 0);
    return apiJob({ name, conclusion: step ? 'failure' : 'success', start, end: at(day, hour, last.includes(name) ? 6 : 5), steps: step ? [{ name: step, conclusion: 'failure', started_at: start, completed_at: start }] : [] });
  })
});
const options = { policy, now: Date.parse(at(9)) };
function look(records) {
  const findings = currentFindings(analyze(records, options), options);
  return analyze([...records, ...respond({ repo: 'o/r', records, findings, responses: responsePolicy(), now: options.now })], options);
}
/** The red jobs that are left to do, as people read them. */
const work = records => { const a = look(records); return onePerCause(a.responses, a.red).filter(r => r.finding.endsWith('red')).map(r => `${r.finding}: ${r.subject}`).sort(); };
const install = 'Run npm ci', green = { last: ['green'] };

test('jobs that fail at one command on one commit are one thing to do, across workflows, and the others stay', () => {
  const records = [ran(1, { a: null, b: null, c: 'lint', d: null }), ran(2, { a: install, b: install, c: 'lint', d: install }), ran(2, { site: install }, { name: 'Pages', hour: 1 })];
  assert.deepEqual(work(records), ['red: 4 jobs at "Run npm ci"', 'red: CI: c']);
  const a = look(records), page = report([{ repo: 'o/r', a }], options);
  assert.equal(onePerCause(a.responses, a.red).find(r => /4 jobs/.test(r.subject)).detail, 'failing there since 2026-01-02: CI: a, CI: b, CI: d and 1 more');
  assert.match(page, /\n- \*\*3 jobs at "Run npm ci"\*\*, since 2026-01-02: a, b, d\n/);
  assert.match(page, /\n- c: 2 failures in a row since 2026-01-01, at "lint"\n/);
  assert.equal(a.responses.length, 5, 'each job keeps its own record');
});

test('another commit, another command, or a step that someone named is not known to be the same cause', () => {
  assert.equal(work([ran(1, { a: install }), ran(2, { b: install }, { name: 'Pages' })]).length, 2);
  assert.equal(work([ran(1, { a: install, b: 'Run npm test' })]).length, 2);
  assert.equal(work([ran(1, { a: 'Test', b: 'Test' })]).length, 2);
  assert.deepEqual(work([ran(1, { a: 'Run x/y@v1', b: 'Run x/y@v2' })]), ['red: 2 jobs at "Run x/y"']);
});

test('a new cause is filed as new, also when one of its jobs has long been red', () => {
  assert.deepEqual(work([ran(1, { old: 'lint', a: null }), ran(2, { old: 'lint', a: null }), ran(3, { old: install, a: install })]), ['red: 2 jobs at "Run npm ci"']);
});

test('a job that has only failed after others had is not a problem of its own, and the page says so', () => {
  const records = [1, 2, 3].map(day => ran(day, { a: 'lint', b: null, green: 'All passed' }, green));
  assert.deepEqual(work(records), ['always-red: CI: a']);
  assert.match(report([{ repo: 'o/r', a: look(records) }], options), /\n- green: \*\*always red\*\*.*It has failed only after another job had, so it isn't a problem of its own\n/);
  assert.equal(work(records.slice(0, 2)).length, 2, 'twice can be chance');
});

test('a job is a problem of its own once it failed alone, passed although another failed, or did not wait for the others', () => {
  const failing = [1, 2, 3].map(day => ran(day, { a: 'lint', green: 'All passed' }, green)), has = records => work(records).some(w => w.includes('CI: green'));
  assert.equal(has(failing), false);
  assert.equal(has([...failing, ran(4, { a: null, green: 'All passed' }, green)]), true, 'alone');
  assert.equal(has([ran(1, { a: 'lint', green: null }, green), ...[2, 3, 4].map(day => ran(day, { a: 'lint', green: 'All passed' }, green))]), true, 'passed');
  assert.equal(has([...failing.slice(0, 2), ran(3, { a: 'lint', green: 'All passed' })]), true, 'at the same time');
  assert.equal(has([ran(1, { a: null, green: null }, green), ...[2, 3, 4].map(day => ran(day, { a: 'lint', green: 'All passed' }, green))]), false, 'a pass when all passed is what it is for');
});
