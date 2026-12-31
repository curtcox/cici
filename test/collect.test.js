import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { analyze } from '../src/analyze.js';
import { collect, collectRepos, unzip } from '../src/collect.js';
import { github } from '../src/github.js';
import { report } from '../src/report.js';
import { store } from '../src/store.js';
import { folder } from './fixture.js';
import { apiArtifact, apiJob, apiRun, at, policy, run } from './helpers.js';

function setup(t, { runs, zip, jobs = () => [apiJob()], broken = () => null, policy: settings = policy }) {
  const dir = folder(t), calls = [];
  const fetch = async (url, options) => {
    const path = url.replace('https://api.github.com', '');
    calls.push(path);
    assert.equal(options.method, undefined, 'the collector only reads');
    const bad = broken(path);
    if (bad) return new Response('{}', { status: bad, headers: { 'x-ratelimit-remaining': bad === 403 ? '0' : '9' } });
    const reply = body => new Response(JSON.stringify(body));
    if (path === '/repos/o/r') return reply({ default_branch: 'main' });
    if (path.includes('/runs?')) {
      const since = new URL(url).searchParams.get('created').slice(2);
      return reply({ workflow_runs: runs.filter(r => r.created_at >= since) });
    }
    if (path.endsWith('/zip')) return new Response(zip);
    if (path.includes('/artifacts')) return reply({ artifacts: zip ? [apiArtifact(), apiArtifact({ id: 8, name: 'other' })] : [] });
    const attempt = Number(path.match(/attempts\/(\d+)/)?.[1]);
    if (path.includes('/jobs')) return reply({ jobs: jobs(attempt) });
    return reply(apiRun({ attempt, conclusion: 'failure' }));
  };
  const s = store(dir), api = github({ fetch, token: 'x', wait: async () => {} });
  return { s, calls, dir, go: (now = at(2)) => collect({ api, store: s, repo: 'o/r', policy: settings, now: Date.parse(now) }) };
}
const zipOf = (t, files) => {
  const dir = folder(t);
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

test('a malformed report leaves a gap without losing the other reports in its artifact', async t => {
  const zip = zipOf(t, {
    'run.json': '{"results":[],"selection":null}', 'probe.json': '{',
    'unit.xml': '<testcase name="a"><failure/></testcase>', 'browser.xml': '<testcase name="b"/>'
  });
  const { s, go } = setup(t, { runs: [apiRun()], zip });
  const c = await go();
  assert.equal(c.outcome, 'error');
  assert.equal(c.added, 1);
  assert.deepEqual(s.read('o/r').filter(r => r.kind === 'result').map(r => [r.test, r.outcome]), [['b', 'passed'], ['a', 'failed']]);
  assert.equal(c.problems.length, 2);
  for (const name of ['run.json', 'probe.json']) assert.ok(c.problems.some(p => p.includes(`cici-results/${name}`)));
  assert.equal((await go(at(2, 1))).added, 0, 'a static file error does not cause endless downloads');
});

test('a rerun keeps the attempt that failed', async t => {
  const { s, go } = setup(t, { runs: [apiRun({ attempt: 2 })], jobs: n => [apiJob({ conclusion: n === 1 ? 'failure' : 'success' })] });
  await go();
  assert.deepEqual(s.read('o/r').filter(r => r.kind === 'run').map(r => [r.attempt, r.outcome]).sort(), [[1, 'failed'], [2, 'passed']]);
});

test('the default collection window still finds a rerun of a weeks-old run', async t => {
  const first = apiRun({ conclusion: 'failure' }), runs = [first];
  const { s, go } = setup(t, { runs, jobs: attempt => [attempt === 1 ? apiJob({ conclusion: 'failure' }) : apiJob({ start: at(30), end: at(30, 0, 1) })] });
  assert.equal((await go(at(2))).added, 1);
  assert.equal((await go(at(29))).outcome, 'passed');
  runs[0] = { ...first, conclusion: 'success', run_attempt: 2, run_started_at: at(30) };
  assert.equal((await go(at(31))).added, 1);
  assert.deepEqual(s.read('o/r').filter(r => r.kind === 'run').map(r => [r.attempt, r.outcome]), [[1, 'failed'], [2, 'passed']]);
});

test('each attempt has its own results, although GitHub lists them together', async t => {
  const start = n => at(1, n), end = n => at(1, n, 1), ended = { 1: 'failure', 2: 'success' };
  const fetch = async url => {
    const path = new URL(url).pathname, n = Number(path.match(/attempts\/(\d)/)?.[1]);
    if (path.endsWith('/zip')) return new Response(zipOf(t, { 'a.xml': `<testcase name="a">${path.includes('/1/') ? '<failure/>' : ''}</testcase>` }));
    return new Response(JSON.stringify(path.endsWith('/jobs') ? { jobs: [apiJob({ conclusion: ended[n], start: start(n), end: end(n) })] }
      : path.endsWith('/artifacts') ? { artifacts: [2, 1].map(id => apiArtifact({ id, made: end(id) })) }
        : path.endsWith('/runs') ? { workflow_runs: [{ ...apiRun({ attempt: 2 }), run_started_at: start(2) }] }
          : n ? { ...apiRun({ attempt: n, conclusion: ended[n] }), run_started_at: start(n) } : { default_branch: 'main' }));
  };
  const s = store(folder(t));
  await collect({ api: github({ fetch, token: 'x' }), store: s, repo: 'o/r', policy, now: Date.parse(at(2)) });
  assert.deepEqual(s.read('o/r').filter(r => r.kind === 'result').map(r => [r.attempt, r.outcome]), [[1, 'failed'], [2, 'passed']]);
});

test('an expired result artifact is recorded as a gap for its own attempt', async t => {
  const zip = zipOf(t, { 'unit.xml': '<testcase name="hello"/>' }), downloads = [];
  const s = store(folder(t)), fetch = async url => {
    const path = new URL(url).pathname;
    if (path.endsWith('/zip')) { downloads.push(path); return new Response(zip); }
    if (path.endsWith('/artifacts')) return Response.json({ artifacts: [
      { ...apiArtifact({ id: 7, name: 'cici-results-old' }), expired: true },
      apiArtifact({ id: 8, name: 'cici-results-live' }),
      { ...apiArtifact({ id: 9, name: 'cici-results-other-attempt', made: at(1, 0, 2) }), expired: true },
      { ...apiArtifact({ id: 10, name: 'logs' }), expired: true }
    ] });
    if (path.endsWith('/jobs')) return Response.json({ jobs: [apiJob()] });
    if (path.endsWith('/runs')) return Response.json({ workflow_runs: [apiRun()] });
    return Response.json({ default_branch: 'main' });
  };
  const c = await collect({ api: github({ fetch, token: 'x' }), store: s, repo: 'o/r', policy, now: Date.parse(at(2)) });
  assert.deepEqual([c.outcome, c.added, c.problems], ['error', 1, ['results of run 1: cici-results-old expired']]);
  assert.deepEqual(downloads, ['/repos/o/r/actions/artifacts/8/zip']);
  assert.deepEqual(s.read('o/r').filter(r => r.kind === 'result').map(r => r.test), ['hello']);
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

test('missing jobs in a successful API response are retried before marking a run collected', async t => {
  let malformed = true, jobs = 0;
  const fetch = async url => {
    const path = new URL(url).pathname;
    if (path.endsWith('/jobs')) jobs++;
    return Response.json(path.endsWith('/jobs') ? (malformed ? {} : { jobs: [apiJob()] })
      : path.endsWith('/artifacts') ? { artifacts: [] }
        : path.endsWith('/runs') ? { workflow_runs: [apiRun()] } : { default_branch: 'main' });
  };
  const s = store(folder(t)), api = github({ fetch, token: 'x', wait: async () => {}, retries: 1 });
  const go = now => collect({ api, store: s, repo: 'o/r', policy, now: Date.parse(now) });
  const first = await go(at(2));
  assert.deepEqual([first.outcome, first.added, jobs], ['error', 0, 2]);
  assert.match(first.problems[0], /expected a jobs list/i);
  malformed = false;
  const second = await go(at(3));
  assert.deepEqual([second.outcome, second.added, jobs], ['passed', 1, 3]);
  assert.equal(s.read('o/r').find(r => r.kind === 'run').jobs.length, 1);
});

test('the first backfill keeps its original window across failed collections', async t => {
  let down = true;
  const old = apiRun({ start: '2025-12-04T00:00:00.000Z' });
  const { s, go } = setup(t, { runs: [old], broken: path => (down && path.includes('/jobs') ? 500 : null) });
  assert.equal((await go(at(2))).outcome, 'error');
  assert.equal((await go(at(4))).outcome, 'error');
  down = false;
  const recovered = await go(at(6));
  assert.deepEqual([recovered.outcome, recovered.since, recovered.added], ['passed', '2025-12-03T00:00:00.000Z', 1]);
  assert.deepEqual(s.read('o/r').filter(r => r.kind === 'run').map(r => r.run), [old.id]);
});

test('after a long break, collecting goes on where it stopped', async t => {
  const { calls, go } = setup(t, { runs: [] });
  for (const now of [at(2), at(40), at(80)]) await go(now);
  const since = calls.filter(c => c.includes('/runs?')).map(c => decodeURIComponent(c).match(/>=([\d-]+)/)[1]);
  assert.deepEqual(since, ['2025-12-03', '2025-12-03', '2026-01-05']);
});

test('older backfill runs get a turn when every collection brings in new runs', async t => {
  const runs = [apiRun({ id: 1 }), apiRun({ id: 2, start: at(1, 1) })];
  const { s, go } = setup(t, { runs, policy: { ...policy, maxRunsPerCollection: 1 } });
  const seen = () => s.read('o/r').filter(r => r.kind === 'run').map(r => r.run);
  for (let day = 2; day <= 4; day++) {
    runs.push(apiRun({ id: day + 1, start: at(day - 1, 2) }));
    const record = await go(at(day));
    assert.deepEqual(seen(), Array.from({ length: day - 1 }, (_, i) => i + 1));
    assert.equal(record.left, 2);
  }
});

test('one broken run does not monopolize a one-attempt collection budget', async t => {
  let down = true;
  const runs = [apiRun({ id: 1 }), apiRun({ id: 2, start: at(1, 1) })];
  const { s, go } = setup(t, { runs, policy: { ...policy, maxRunsPerCollection: 1 }, broken: path => (down && path.includes('/runs/1/') && path.includes('/jobs') ? 500 : null) });
  const first = await go(at(2));
  assert.deepEqual([first.added, first.left], [0, 2]);
  const next = await go(at(3));
  assert.deepEqual([next.added, next.left], [1, 1]);
  down = false;
  runs.push(apiRun({ id: 3, start: at(3, 1) }));
  const resumed = await go(at(4));
  assert.deepEqual([resumed.added, resumed.left], [1, 1]);
  assert.deepEqual(s.read('o/r').filter(r => r.kind === 'run').map(r => r.run), [1, 2]);
  assert.equal((await go(at(5))).outcome, 'passed');
});

test('an answer that breaks off is asked for again, and one that never comes whole can be later', async () => {
  let left = 2;
  const cut = () => new Response(new ReadableStream({ start: c => c.error(new TypeError('terminated')) }));
  const api = github({ token: 'x', wait: async () => {}, fetch: async () => (left-- > 0 ? cut() : new Response('{"a":1}')) });
  assert.deepEqual([await api.get('/x'), api.requests], [{ a: 1 }, 3]);
  left = Infinity;
  await assert.rejects(api.bytes('/x', 10), { later: true, message: 'terminated for /x' });
});

test('results that cannot be fetched now are fetched next time; those that never can be are a gap', async t => {
  const zip = zipOf(t, { 'a.xml': '<testcase name="a"/>', '[b].xml': '<testcase name="b"/>' });
  let status = 500;
  const { s, go } = setup(t, { runs: [apiRun()], zip, broken: path => (path.endsWith('/zip') ? status : null) }), of = kind => s.read('o/r').filter(r => r.kind === kind);
  assert.match((await go()).problems[0], /^run 1: 500/);
  assert.deepEqual([of('run').length, of('result').length], [0, 0], 'a stored run is never read again');
  status = null;
  assert.deepEqual((await go(at(2, 1))).problems, ['results of run 1: 1 files in cici-results were not read']);
  assert.deepEqual([of('run').length, of('result').map(r => r.test)], [1, ['a']]);
  const gone = setup(t, { runs: [apiRun()], zip, broken: path => (path.endsWith('/zip') ? 410 : null) });
  assert.match((await gone.go()).problems[0], /^results of run 1: 410/);
  assert.equal(gone.s.read('o/r').filter(r => r.kind === 'run').length, 1);
  const broken = setup(t, { runs: [apiRun()], zip: 'not a zip' });
  await broken.go();
  assert.equal(broken.s.read('o/r').filter(r => r.kind === 'run').length, 1);
});

test('an unreadable artifact stays visible after the next collection succeeds', async t => {
  const zip = zipOf(t, { 'unit.xml': '<testcase name="a"/>' });
  const { s, go } = setup(t, { runs: [apiRun()], zip, broken: path => (path.endsWith('/zip') ? 410 : null) });
  assert.equal((await go()).outcome, 'error');
  assert.equal((await go(at(3))).outcome, 'passed');
  const now = Date.parse(at(4)), options = { policy, now };
  const page = report([{ repo: 'o/r', a: analyze(s.read('o/r'), options) }], options);
  assert.match(page, /actions\/runs\/1\/attempts\/1\).*410/);
});

test('collection problems beyond the console preview are saved and visible in the report', async t => {
  const runs = Array.from({ length: 25 }, (_, i) => apiRun({ id: i + 1 }));
  const { s, go } = setup(t, { runs, broken: path => (path.includes('/jobs') ? 500 : null) });
  const c = await go();
  assert.equal(c.problems.length, 26, 'all 25 errors and the backlog count are saved');
  const now = Date.parse(at(2, 1)), options = { policy, now };
  const page = report([{ repo: 'o/r', a: analyze(s.read('o/r'), options) }], options);
  assert.match(page, /<summary>Show 21 more collection problems<\/summary>/);
  assert.match(page, /run 25: 500/);
  assert.match(page, /25 runs left for the next collection/);
});

test('stops at once when the API allowance is used up', async t => {
  const { calls, go } = setup(t, { runs: [apiRun(), apiRun({ id: 2 }), apiRun({ id: 3 })], broken: path => (path.includes('/jobs') ? 403 : null) });
  assert.equal((await go()).outcome, 'error');
  assert.equal(calls.filter(c => c.includes('/jobs')).length, 1);
});

test('a primary limit blocks requests to other repositories until the reset', async () => {
  let now = Date.parse(at(2)), calls = 0;
  const reset = now + 120_000;
  const api = github({ token: 'x', now: () => now, fetch: async () => calls++ ? Response.json({}) : Response.json({}, {
    status: 403, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(reset / 1000) }
  }) });
  await assert.rejects(api.get('/repos/o/busy'), { rateLimited: true, retryAt: reset + 1 });
  await assert.rejects(api.get('/repos/o/quiet'), { rateLimited: true, retryAt: reset + 1 });
  assert.equal(calls, 1);
  now = reset + 1;
  assert.deepEqual(await api.get('/repos/o/quiet'), {});
  assert.equal(calls, 2);
});

test('a secondary throttle without Retry-After pauses for at least one minute', async () => {
  const now = Date.parse(at(2)), waits = [];
  let calls = 0;
  const api = github({ token: 'x', now: () => now, wait: async ms => waits.push(ms), fetch: async () => {
    calls++;
    return Response.json({ message: 'You have exceeded a secondary rate limit.' }, { status: 403 });
  } });
  await assert.rejects(api.get('/repos/o/busy'), { later: true, rateLimited: true, retryAt: now + 60_000 });
  await assert.rejects(api.get('/repos/o/quiet'), { rateLimited: true });
  assert.equal(calls, 1);
  assert.deepEqual(waits, []);
});

test('an ordinary permission denial is neither retried nor shared with other repositories', async () => {
  const waits = [];
  const api = github({ token: 'x', wait: async ms => waits.push(ms), fetch: async url => url.endsWith('/denied')
    ? Response.json({ message: 'Resource not accessible by integration' }, { status: 403 }) : Response.json({ ok: true }) });
  await assert.rejects(api.get('/repos/o/denied'), { status: 403, later: false });
  assert.deepEqual(await api.get('/repos/o/quiet'), { ok: true });
  assert.deepEqual([api.requests, waits], [2, []]);
});

test('a busy repository leaves enough requests and time for the next one', async t => {
  for (const limit of ['requests', 'time']) await t.test(limit, async t => {
    let remaining = limit === 'requests' ? 10 : 100, clock = Date.parse(at(2));
    const s = store(folder(t)), fetch = async url => {
      const path = new URL(url).pathname, busy = path.startsWith('/repos/o/busy');
      clock += 10;
      if (!remaining) return Response.json({}, { status: 403, headers: { 'x-ratelimit-remaining': '0' } });
      const payload = path.endsWith('/runs') ? { workflow_runs: Array.from({ length: busy ? 6 : 1 }, (_, i) => apiRun({ id: i + 1, start: at(1, 0, i) })) }
        : path.endsWith('/jobs') ? { jobs: [apiJob()] } : path.endsWith('/artifacts') ? { artifacts: [] } : { default_branch: 'main' };
      return Response.json(payload, { headers: { 'x-ratelimit-remaining': String(--remaining) } });
    };
    const api = github({ fetch, token: 'x', now: () => clock });
    const records = await collectRepos({ api, store: s, repos: ['o/busy', 'o/quiet'], policy, now: () => clock, durationMs: limit === 'time' ? 100 : 1000 });
    assert.deepEqual(records.map(c => [c.repo, c.added, c.left, c.requests]), [['o/busy', 1, 5, 5], ['o/quiet', 1, 0, 4]]);
    assert.match(records[0].problems.join(' '), /collection (request|time) budget/);
    assert.equal(records[1].outcome, 'passed');
    assert.equal(s.read('o/busy').filter(r => r.kind === 'run').length, 1, 'do not store the attempt whose artifacts were deferred');
  });
});

test('the next workflow honors a saved cooldown and gives the unserved repository first turn', async t => {
  const s = store(folder(t)), repos = ['o/busy', 'o/quiet'], called = [];
  let now = Date.parse(at(2)), throttled = true;
  const reset = now + 120_000;
  const run = (rateScope = 'o/collector') => collectRepos({
    api: github({ token: 'x', now: () => now, fetch: async url => {
      const path = new URL(url).pathname;
      called.push(path);
      if (throttled) return Response.json({}, { status: 403, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(reset / 1000) } });
      return Response.json(path.endsWith('/runs') ? { workflow_runs: [] } : { default_branch: 'main' });
    } }), store: s, repos, policy, rateScope, now: () => now
  });
  assert.deepEqual((await run()).map(r => [r.repo, r.requests]), [['o/busy', 1], ['o/quiet', 0]]);
  now += 30_000;
  assert.deepEqual((await run()).map(r => [r.repo, r.requests]), [['o/quiet', 0], ['o/busy', 0]]);
  assert.deepEqual(called, ['/repos/o/busy']);
  throttled = false;
  now++;
  assert.deepEqual((await run('o/other-token')).map(r => [r.repo, r.requests]), [['o/quiet', 2], ['o/busy', 2]], 'a different workflow token has its own allowance');
  now = reset + 1;
  assert.ok((await run()).every(r => r.outcome === 'passed'));
});

test('catch-up after a saved cooldown keeps the earlier window and collects every pending artifact', async t => {
  const s = store(folder(t)), zip = zipOf(t, { 'unit.xml': '<testcase name="t"/>' });
  const runs = [1, 2, 3].map(id => apiRun({ id, start: at(1, id) })), downloads = [];
  let clock = Date.parse(at(2)), paused = true;
  const fetch = async url => {
    const { pathname } = new URL(url), id = Number(pathname.match(/(?:runs|artifacts)\/(\d+)/)?.[1]);
    if (pathname.endsWith('/zip')) {
      downloads.push(id);
      return id === 2 && paused ? Response.json({}, { status: 429, headers: { 'retry-after': '3600' } }) : new Response(zip);
    }
    if (pathname.endsWith('/runs')) return Response.json({ workflow_runs: runs });
    if (pathname.endsWith('/jobs')) return Response.json({ jobs: [apiJob({ start: runs.find(r => r.id === id).created_at, end: at(id < 4 ? 1 : 2, id, 1) })] });
    if (pathname.endsWith('/artifacts')) return Response.json({ artifacts: [apiArtifact({ id, made: runs.find(r => r.id === id).created_at })] });
    return Response.json({ default_branch: 'main' });
  };
  const go = async () => (await collectRepos({ api: github({ fetch, token: 'x', now: () => clock }), store: s, repos: ['o/r'], policy,
    rateScope: 'o/collector', now: () => clock }))[0];
  const first = await go();
  assert.deepEqual([first.added, first.left, first.outcome], [1, 2, 'error']);
  clock += 30_000;
  const cooling = await go();
  assert.deepEqual([cooling.requests, cooling.since, cooling.left], [0, first.since, 2]);
  assert.ok(cooling.problems.includes('At least 2 runs left for the next collection'));
  paused = false;
  clock = Date.parse(at(2, 5));
  runs.push(apiRun({ id: 4, start: at(2, 4) }));
  const resumed = await go();
  assert.deepEqual([resumed.since, resumed.added, resumed.left, resumed.outcome], [first.since, 3, 0, 'passed']);
  const records = s.read('o/r');
  assert.deepEqual(records.filter(r => r.kind === 'run').map(r => r.run), [1, 2, 3, 4]);
  assert.deepEqual(records.filter(r => r.kind === 'result').map(r => r.source.run), [1, 2, 3, 4]);
  assert.deepEqual(downloads.sort((a, b) => a - b), [1, 2, 2, 3, 4]);
});

test('a run is read again later when GitHub only asks to slow down', async t => {
  const waits = [];
  let slow = true, seconds = '20', clock;
  const fetch = async url => (url.endsWith('/zip') && slow ? new Response('{}', { status: 403, headers: { 'x-ratelimit-remaining': '9', 'retry-after': seconds } })
    : new Response(url.endsWith('/zip') ? zipOf(t, { 'a.xml': '<testcase name="a"/>' }) : JSON.stringify({ default_branch: 'main', workflow_runs: [apiRun()], jobs: [apiJob()], artifacts: [apiArtifact()] })));
  const s = store(folder(t));
  const api = github({ fetch, token: 'x', now: () => clock, wait: async ms => { waits.push(ms); clock += ms; } });
  const go = now => {
    clock = Date.parse(now);
    return collect({ api, store: s, repo: 'o/r', policy, now: clock });
  };
  assert.match((await go(at(2))).problems[0], /^run 1: 403/);
  assert.deepEqual(waits, [20_000, 20_000, 20_000], 'as long as it asks');
  seconds = '3600';
  assert.equal((await go(at(2, 2))).outcome, 'error');
  assert.equal(waits.length, 3, 'but not for an hour');
  slow = false;
  assert.equal((await go(at(2, 4))).outcome, 'passed');
  assert.deepEqual(s.read('o/r').filter(r => r.kind === 'result').map(r => r.test), ['a']);
});

test('every run is found although GitHub lists only the newest 1000', async t => {
  // Two for each minute, so that where one list ends, the next begins with a run that was already seen.
  const runs = Array.from({ length: 1500 }, (_, i) => apiRun({ id: i + 1, start: at(1, 0, i >> 1) })).reverse();
  const fetch = async url => {
    const { pathname, searchParams } = new URL(url), [, until = '9'] = (searchParams.get('created') ?? '').split('..'), page = Number(searchParams.get('page'));
    const listed = runs.filter(r => r.created_at <= until).slice(0, 1000).slice(100 * (page - 1), 100 * page);
    return new Response(JSON.stringify(pathname.endsWith('/runs') ? { workflow_runs: listed } : { default_branch: 'main', jobs: [], artifacts: [] }));
  };
  const collection = await collect({ api: github({ fetch, token: 'x' }), store: store(folder(t)), repo: 'o/r', policy: { ...policy, maxRunsPerCollection: 1 }, now: Date.parse(at(3)) });
  assert.deepEqual([collection.added, collection.left, collection.problems], [1, 1499, ['1499 runs left for the next collection']]);
});

test('a scan longer than its request budget makes progress across collections', async t => {
  const runs = Array.from({ length: 105 }, (_, i) => apiRun({ id: i + 1, start: at(1, 0, i * 12) }));
  const s = store(folder(t)), remaining = new Set([1, 62, 105]);
  s.write(runs.filter(r => !remaining.has(r.id)).map(r => run(1, {}, { id: r.id, start: r.created_at })));
  const requests = [], now = Date.parse(at(2));
  let clock = now;
  const fetch = async url => {
    const { pathname, searchParams } = new URL(url);
    clock += 10;
    if (pathname.endsWith('/runs')) {
      const created = searchParams.get('created'), [from, to] = created.startsWith('>=') ? [created.slice(2), at(30)] : created.split('..');
      const page = Number(searchParams.get('page'));
      requests.push({ from, to, page });
      const sorted = runs.filter(r => Date.parse(r.created_at) >= Date.parse(from) && Date.parse(r.created_at) <= Date.parse(to)).toReversed();
      return Response.json({ workflow_runs: sorted.slice(100 * (page - 1), 100 * page) });
    }
    if (pathname.endsWith('/jobs')) return Response.json({ jobs: [] });
    if (pathname.endsWith('/artifacts')) return Response.json({ artifacts: [] });
    return Response.json({ default_branch: 'main' });
  };
  const go = durationMs => collectRepos({ api: github({ fetch, token: 'x', now: () => clock }), store: s, repos: ['o/r'],
    policy: { ...policy, backfillDays: 1 }, now: () => clock, durationMs });
  assert.equal((await go(20))[0].added, 0, 'the first collection runs out of time during pagination');
  assert.equal((await go(40))[0].added, 1, 'resume on an older range that leaves time to save an attempt');
  assert.ok(s.read('o/r', { kinds: ['run'] }).some(r => r.run === 1));
  // Another attempt of the first, already scanned run finishes while the remaining ranges wait.
  clock = Date.parse(at(45));
  runs[0] = { ...runs[0], run_attempt: 2, run_started_at: at(29) };
  for (let i = 0; i < 6 && s.read('o/r', { kinds: ['run'] }).length < runs.length; i++) await go(40);
  assert.deepEqual(s.read('o/r', { kinds: ['run'] }).map(r => r.run).sort((a, b) => a - b), runs.map(r => r.id));
  assert.ok(requests.some(r => r.from > at(1)), 'later ranges use a persisted boundary');
  const finished = s.read('o/r', { kinds: ['collection'] }).at(-1);
  assert.deepEqual([finished.outcome, finished.coveredAt], ['passed', at(2)]);
  assert.equal((await go(80))[0].added, 1, 'the next sweep can still find reruns from the older scanned range');
  assert.ok(s.read('o/r', { kinds: ['run'] }).some(r => r.run === 1 && r.attempt === 2));
});

test('unzip refuses names that act as patterns', t => {
  const { files, left } = unzip(zipOf(t, { 'a.xml': 'A', '[a].xml': 'B', 'd/c.xml': 'C' }));
  assert.deepEqual([files.map(f => [f.name, f.text]).sort(), left], [[['a.xml', 'A'], ['d/c.xml', 'C']], 1]);
});
