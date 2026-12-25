import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { collect, unzip } from '../src/collect.js';
import { github } from '../src/github.js';
import { store } from '../src/store.js';
import { apiJob, apiRun, at, policy } from './helpers.js';

function setup(t, { runs, zip, jobs = () => [apiJob()], broken = () => null }) {
  const dir = mkdtempSync(join(tmpdir(), 'cici-collect-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const calls = [];
  const fetch = async (url, options) => {
    const path = url.replace('https://api.github.com', '');
    calls.push(path);
    assert.equal(options.method, undefined, 'the collector only reads');
    const bad = broken(path);
    if (bad) return new Response('{}', { status: bad, headers: { 'x-ratelimit-remaining': bad === 403 ? '0' : '9' } });
    const reply = body => new Response(JSON.stringify(body));
    if (path === '/repos/o/r') return reply({ default_branch: 'main' });
    if (path.includes('/runs?')) return reply({ workflow_runs: runs });
    if (path.endsWith('/zip')) return new Response(zip);
    if (path.includes('/artifacts')) return reply({ artifacts: zip ? [{ id: 7, name: 'cici-results', expired: false }, { id: 8, name: 'other', expired: false }] : [] });
    const attempt = Number(path.match(/attempts\/(\d+)/)?.[1]);
    if (path.includes('/jobs')) return reply({ jobs: jobs(attempt) });
    return reply(apiRun({ attempt, conclusion: 'failure' }));
  };
  const s = store(dir), api = github({ fetch, token: 'x', wait: async () => {} });
  return { s, calls, dir, go: (now = at(2)) => collect({ api, store: s, repo: 'o/r', policy, now: Date.parse(now) }) };
}
const zipOf = (t, files) => {
  const dir = mkdtempSync(join(tmpdir(), 'cici-zip-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const [name, body] of Object.entries(files)) { mkdirSync(join(dir, name, '..'), { recursive: true }); writeFileSync(join(dir, name), body); }
  execFileSync('zip', ['-qr', 'out.zip', '.'], { cwd: dir });
  return readFileSync(join(dir, 'out.zip'));
};

test('records a run once, with its tests', async t => {
  const zip = zipOf(t, { 'node-test.xml': '<testcase name="a" time="1"/><testcase name="b" time="1"><failure/></testcase>', 'env.json': '{"os":"linux","node":"22.1.0"}' });
  const { s, go } = setup(t, { runs: [apiRun()], zip });
  assert.equal((await go()).added, 1);
  assert.equal((await go(at(2, 1))).added, 0);
  const results = s.read('o/r').filter(r => r.kind === 'result');
  assert.deepEqual(results.map(r => [r.test, r.outcome, r.commit, r.env.node]), [['a', 'passed', 'c1', '22.1.0'], ['b', 'failed', 'c1', '22.1.0']]);
});

test('a rerun keeps the attempt that failed', async t => {
  const { s, go } = setup(t, { runs: [apiRun({ attempt: 2 })], jobs: n => [apiJob({ conclusion: n === 1 ? 'failure' : 'success' })] });
  await go();
  assert.deepEqual(s.read('o/r').filter(r => r.kind === 'run').map(r => [r.attempt, r.outcome]).sort(), [[1, 'failed'], [2, 'passed']]);
});

test('a failed collection is recorded as a gap, and the next one looks as far back again', async t => {
  let down = true;
  const { s, calls, go } = setup(t, { runs: [apiRun()], broken: path => (down && path.includes('/jobs') ? 500 : null) });
  const first = await go();
  assert.equal(first.outcome, 'error');
  assert.match(first.problems[0], /run 1: 500/);
  assert.equal(s.read('o/r').filter(r => r.kind === 'run').length, 0);
  down = false;
  assert.equal((await go(at(2, 1))).added, 1);
  const since = calls.filter(c => c.includes('/runs?')).map(c => decodeURIComponent(c).match(/>=([\d-]+)/)[1]);
  assert.deepEqual(since, ['2025-12-03', '2025-12-03']);
});

test('stops at once when the API allowance is used up', async t => {
  const { calls, go } = setup(t, { runs: [apiRun(), apiRun({ id: 2 }), apiRun({ id: 3 })], broken: path => (path.includes('/jobs') ? 403 : null) });
  assert.equal((await go()).outcome, 'error');
  assert.equal(calls.filter(c => c.includes('/jobs')).length, 1);
});

test('unzip refuses names that act as patterns', t => {
  assert.deepEqual(unzip(zipOf(t, { 'a.xml': 'A', '[a].xml': 'B', 'd/c.xml': 'C' })).map(f => [f.name, f.text]).sort(), [['a.xml', 'A'], ['d/c.xml', 'C']]);
});
