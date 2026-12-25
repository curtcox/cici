/** Collects finished workflow runs, and the test results they uploaded, into the store. */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseJUnit } from './junit.js';
import { resultRecord, runRecord } from './records.js';
import { fromProbe, fromTestRun } from './uploads.js';
import { checkRepo } from './store.js';

const DAY = 86_400_000;
const MAX_ARTIFACT = 20 * 1024 * 1024;
export const ARTIFACT = 'cici-results';

/** Files in a zip, read to memory. Nothing is unpacked to disk, so a hostile path has no effect. */
export function unzip(bytes) {
  const dir = mkdtempSync(join(tmpdir(), 'cici-'));
  const zip = join(dir, 'a.zip');
  try {
    writeFileSync(zip, bytes);
    const names = execFileSync('unzip', ['-Z1', zip], { encoding: 'utf8' }).split('\n').filter(n => n && !n.endsWith('/'));
    // unzip reads * ? [ and \ in a name as a pattern, so those names are refused.
    return names.filter(n => !/[*?[\]\\]/.test(n) && !n.startsWith('-')).slice(0, 200)
      .map(name => ({ name, text: execFileSync('unzip', ['-p', zip, name], { encoding: 'utf8', maxBuffer: 5 * MAX_ARTIFACT }) }));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function testResults(api, run) {
  const list = await api.all(`/repos/${run.repo}/actions/runs/${run.run}/artifacts`, 'artifacts');
  const mine = list.filter(a => a.name.startsWith(ARTIFACT) && !a.expired);
  const records = [];
  for (const artifact of mine) {
    const files = unzip(await api.bytes(`/repos/${run.repo}/actions/artifacts/${artifact.id}/zip`, MAX_ARTIFACT));
    const json = name => { const f = files.find(x => x.name === name); return f && JSON.parse(f.text); };
    const [tested, probed] = [json('run.json'), json('probe.json')];
    if (tested) records.push(...fromTestRun(run, artifact.name, tested));
    if (probed) records.push(...fromProbe(run, artifact.name, probed));
    let env = null;
    try { env = JSON.parse(files.find(f => f.name === 'env.json')?.text ?? 'null'); } catch { /* recorded as unknown */ }
    for (const file of files.filter(f => f.name.endsWith('.xml'))) {
      const check = file.name.replace(/\.xml$/, '');
      parseJUnit(file.text).forEach((test, index) => records.push(resultRecord({ run, job: artifact.name, check, index, test, env: env && { os: String(env.os), node: String(env.node) } })));
    }
  }
  return records;
}

/** Collects one repository. Returns the collection's own record, which says what was read and what failed. */
export async function collect({ api, store, repo, policy, now = Date.now(), log = () => {} }) {
  checkRepo(repo);
  const requestsBefore = api.requests, problems = [];
  const known = store.read(repo).filter(r => r.kind === 'run');
  const keys = new Set(known.map(r => r.key));
  const collected = store.read(repo).some(r => r.kind === 'collection' && r.outcome === 'passed');
  const since = new Date(now - (collected ? policy.lookbackDays : policy.backfillDays) * DAY).toISOString();
  let added = 0, left = 0;
  try {
    const { default_branch: defaultBranch } = await api.get(`/repos/${repo}`);
    const runs = await api.all(`/repos/${repo}/actions/runs?status=completed&created=${encodeURIComponent(`>=${since}`)}`, 'workflow_runs');
    const missing = runs.flatMap(run => Array.from({ length: run.run_attempt ?? 1 }, (_, i) => ({ run, attempt: i + 1 })))
      .filter(({ run, attempt }) => !keys.has(`run/${repo}/${run.id}/${attempt}`))
      .sort((a, b) => (a.run.created_at < b.run.created_at ? -1 : 1));
    left = Math.max(0, missing.length - policy.maxRunsPerCollection);
    if (left) problems.push(`${left} runs left for the next collection`);
    // Newest first when there are too many: recent evidence matters most.
    for (const { run, attempt } of missing.slice(left)) {
      try {
        const latest = attempt === (run.run_attempt ?? 1);
        const details = latest ? run : await api.get(`/repos/${repo}/actions/runs/${run.id}/attempts/${attempt}`);
        const jobs = await api.all(`/repos/${repo}/actions/runs/${run.id}/attempts/${attempt}/jobs`, 'jobs');
        const record = runRecord({ repo, run: { ...details, run_attempt: attempt }, jobs, defaultBranch, keepStepMs: policy.keepStepMs });
        const tests = latest ? await testResults(api, record).catch(error => { problems.push(`results of run ${run.id}: ${error.message}`); return []; }) : [];
        // Tests first: once the run is stored it is never read again.
        store.write([...tests, record]);
        added++;
      } catch (error) {
        problems.push(`run ${run.id}: ${error.message}`);
        if (error.status === 403 || error.status === 429) throw error;
      }
    }
  } catch (error) {
    problems.push(error.message);
  }
  const at = new Date(now).toISOString();
  const record = {
    schema: 1, kind: 'collection', repo, at, key: `collection/${repo}/${at}`, outcome: problems.length ? 'error' : 'passed',
    since, added, left, requests: api.requests - requestsBefore, problems: [...new Set(problems)].slice(0, 20)
  };
  store.write([record]);
  log(`${repo}: ${added} new runs, ${record.requests} requests${problems.length ? `, problems: ${record.problems.join('; ')}` : ''}`);
  return record;
}
