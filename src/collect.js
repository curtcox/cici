/** Collects finished workflow runs, and the test results they uploaded, into the store. */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { passed } from './outcomes.js';
import { makeRecord, runRecord } from './records.js';
import { checkRepo } from './store.js';
import { DAY } from './time.js';
import { fromArtifact } from './uploads.js';

const MAX_ARTIFACT = 20 * 1024 * 1024;
const ARTIFACT = 'cici-results';
const collectionHistory = (store, repo) => store.read(repo, { kinds: ['run', 'collection'] });

/**
 * Files in a zip, read to memory. Nothing is unpacked to disk, so a hostile path has no effect.
 * @returns {{files: {name: string, text: string}[], left: number}} `left` counts those that were not read
 */
export function unzip(bytes) {
  const dir = mkdtempSync(join(tmpdir(), 'cici-'));
  const zip = join(dir, 'a.zip');
  try {
    writeFileSync(zip, bytes);
    const names = execFileSync('unzip', ['-Z1', zip], { encoding: 'utf8' }).split('\n').filter(n => n && !n.endsWith('/'));
    // unzip reads * ? [ and \ in a name as a pattern, so those names are refused.
    const read = names.filter(n => !/[*?[\]\\]/.test(n) && !n.startsWith('-')).slice(0, 200);
    return { files: read.map(name => ({ name, text: execFileSync('unzip', ['-p', zip, name], { encoding: 'utf8', maxBuffer: 5 * MAX_ARTIFACT }) })), left: names.length - read.length };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * What one attempt of a run uploaded. GitHub lists the artifacts of all attempts together, and they can have the same names, so
 * only the time tells them apart. An artifact that can't be read is a gap, and is named in `problems`. An error that may be gone
 * later is thrown instead: a run is never read again once it is stored, so its results would be lost for good.
 */
async function testResults(api, run, problems) {
  const list = await api.all(`/repos/${run.repo}/actions/runs/${run.run}/artifacts`, 'artifacts'), records = [];
  for (const { id, name, expired } of list.filter(a => a.name.startsWith(ARTIFACT) && a.created_at >= run.startedAt && a.created_at <= run.endedAt)) {
    if (expired) {
      problems.push(`results of run ${run.run}: ${name} expired`);
      continue;
    }
    try {
      const { files, left } = unzip(await api.bytes(`/repos/${run.repo}/actions/artifacts/${id}/zip`, MAX_ARTIFACT));
      const found = fromArtifact(run, name, files, problem => problems.push(`results of run ${run.run}: ${problem}`));
      for (const record of found) records.push(record);
      if (left) problems.push(`results of run ${run.run}: ${left} files in ${name} were not read`);
    } catch (error) {
      if (error.later) throw error;
      problems.push(`results of run ${run.run}: ${error.message}`);
    }
  }
  return records;
}

/** GitHub lists only the newest of a search, up to this many, and doesn't say that there are more. */
const LISTED = 1000;

/** Every run that has finished and was created since a time. */
async function finishedRuns(api, repo, since, until) {
  const found = new Map();
  for (let created = until ? `${since}..${until}` : `>=${since}`; ;) {
    const before = found.size, runs = await api.all(`/repos/${repo}/actions/runs?status=completed&created=${encodeURIComponent(created)}`, 'workflow_runs', LISTED);
    for (const run of runs) found.set(run.id, run);
    if (runs.length < LISTED) return [...found.values()];
    if (found.size === before) throw new Error(`More than ${LISTED} runs were created at once, and GitHub doesn't list the rest`);
    created = `${since}..${runs.map(r => r.created_at).sort()[0]}`;
  }
}

/** Narrow the range after a budget interruption, or advance after trying everything listed in it. */
function narrowScan(scan) {
  const from = Date.parse(scan.from), until = Date.parse(scan.until);
  const middle = Math.floor((from + (until - from) / 2) / 1000) * 1000;
  return middle > from ? { ...scan, until: new Date(middle).toISOString() } : scan;
}

function nextScan(scan, left, empty) {
  const until = Date.parse(scan.until), width = until - Date.parse(scan.from);
  const next = Math.min(Date.parse(scan.through), until + width * (empty ? 2 : 1));
  // Include the shared boundary again. Already recorded attempts are skipped by key.
  return { ...scan, from: scan.until, until: new Date(next).toISOString(), needsRetry: Boolean(scan.needsRetry || left) };
}

/** Collects one repository. Returns the collection's own record, which says what was read and what failed. */
export async function collect({ api, store, repo, policy, now = Date.now(), log = () => {}, before = collectionHistory(store, repo), rateScope }) {
  checkRepo(repo);
  const requestsBefore = api.requests, problems = [];
  const keys = new Set(before.filter(r => r.kind === 'run').map(r => r.key));
  const lastTried = new Map(), retry = [];
  for (const record of before) for (const key of record.retry ?? []) lastTried.set(key, Date.parse(record.at));
  // Rescan from the last successful collection's lookback, within the repository's original backfill boundary.
  const last = before.findLast(r => r.kind === 'collection' && passed(r));
  const first = before.find(r => r.kind === 'collection');
  const at = new Date(now).toISOString(), backfill = first?.since ?? new Date(now - policy.backfillDays * DAY).toISOString();
  const lookback = last && new Date(Date.parse(last.coveredAt ?? last.at) - policy.lookbackDays * DAY).toISOString();
  const previous = before.findLast(r => r.kind === 'collection');
  let scan = previous?.scan, coveredAt;
  const since = scan?.since ?? (lookback && lookback > backfill ? lookback : backfill);
  let added = 0, left = previous?.left ?? 0, stage = 'metadata', narrow = false;
  try {
    const { default_branch: defaultBranch } = await api.get(`/repos/${repo}`);
    stage = 'listing';
    const runs = await finishedRuns(api, repo, scan?.from ?? since, scan?.until);
    stage = 'attempts';
    const missing = runs.flatMap(run => Array.from({ length: run.run_attempt ?? 1 }, (_, i) => {
      const attempt = i + 1, key = `run/${repo}/${run.id}/${attempt}`;
      return { run, attempt, key, queuedAt: Math.max(Date.parse(run.created_at), lastTried.get(key) ?? -Infinity) };
    })).filter(w => !keys.has(w.key));
    // Serve old work first. A failed attempt goes behind work already waiting, ahead of later arrivals.
    missing.sort((a, b) => a.queuedAt - b.queuedAt || a.run.id - b.run.id || a.attempt - b.attempt);
    const work = missing.slice(0, policy.maxRunsPerCollection);
    left = missing.length - work.length;
    let triedRange = work.length === missing.length;
    for (const [index, { run, attempt, key }] of work.entries()) {
      const started = api.requests;
      try {
        const latest = attempt === (run.run_attempt ?? 1);
        const details = latest ? run : await api.get(`/repos/${repo}/actions/runs/${run.id}/attempts/${attempt}`);
        const jobs = await api.all(`/repos/${repo}/actions/runs/${run.id}/attempts/${attempt}/jobs`, 'jobs');
        const record = runRecord({ repo, run: { ...details, run_attempt: attempt }, jobs, defaultBranch, keepStepMs: policy.keepStepMs });
        const artifactGaps = [], tests = await testResults(api, record, artifactGaps);
        if (artifactGaps.length) record.artifactGaps = artifactGaps;
        // Tests first: once the run is stored it is never read again.
        store.write([...tests, record]);
        for (const problem of artifactGaps) problems.push(problem);
        added++;
      } catch (error) {
        problems.push(`run ${run.id}: ${error.message}`);
        if (api.requests > started) retry.push(key);
        if (error.rateLimited || error.budgetReached) {
          narrow = error.budgetReached && added === 0;
          triedRange = false;
          left += work.length - index;
          break;
        }
        left++;
      }
    }
    if (scan && triedRange) {
      if (scan.until < scan.through) scan = nextScan(scan, left, runs.length === 0);
      else {
        if (scan.needsRetry || left) problems.push('Some attempts in the scanned history still need to be collected');
        else coveredAt = scan.through;
        scan = undefined;
      }
    }
  } catch (error) {
    problems.push(error.message);
    narrow = stage === 'listing' && error.budgetReached;
  }
  if (narrow) scan = narrowScan(scan ?? { since, from: since, until: at, through: at });
  const backlog = [];
  if (left) backlog.push(`${stage === 'attempts' ? '' : 'At least '}${left} runs left for the next collection`);
  if (scan) backlog.push('Workflow history scan will continue in the next collection');
  const distinct = [...new Set(problems)], reported = distinct.concat(backlog);
  const record = makeRecord('collection', { repo, at, id: at }, {
    outcome: reported.length ? 'error' : 'passed',
    since, added, left, requests: api.requests - requestsBefore, problems: reported,
    ...(scan && { scan }), ...(coveredAt && { coveredAt }),
    ...(retry.length && { retry }), ...(api.rateLimit && { rateLimit: api.rateLimit }), ...(api.retryAt > now && { retryAt: new Date(api.retryAt).toISOString() }),
    ...(rateScope && { rateScope })
  });
  store.write([record]);
  const preview = distinct.slice(0, 20 - backlog.length).concat(backlog);
  const more = reported.length - preview.length;
  log(`${repo}: ${added} new runs, ${record.requests} requests${preview.length ? `, problems: ${preview.join('; ')}` : ''}${more ? `; ${more} more in evidence` : ''}`);
  return record;
}

/** Gives each repository a share of the time and requests still available. Leave time for publishing in the 20-minute workflow. */
export async function collectRepos({ api, store, repos, policy, log, now = Date.now, durationMs = 15 * 60_000, rateScope }) {
  const end = now() + durationMs, records = [];
  const queued = repos.map(repo => {
    const before = collectionHistory(store, repo), collections = before.filter(r => r.kind === 'collection');
    const lastRequest = collections.findLast(r => r.requests > 0)?.at ?? '';
    if (rateScope) {
      const retryAt = Date.parse(collections.findLast(r => r.rateScope === rateScope)?.retryAt);
      if (retryAt > api.retryAt) api.retryAt = retryAt;
    }
    return { repo, before, lastRequest };
  }).sort((a, b) => a.lastRequest.localeCompare(b.lastRequest));
  for (const [index, { repo, before }] of queued.entries()) {
    const at = now(), remaining = repos.length - index;
    api.setRepositoryBudget(remaining, at + Math.floor((end - at) / remaining));
    records.push(await collect({ api, store, repo, policy, now: at, log, before, rateScope }));
  }
  return records;
}
