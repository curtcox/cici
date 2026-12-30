/** Jobs that failed only because a test was flaky. The test is the work, not the job. */
import { failed } from './outcomes.js';
import { uploadOf } from './records.js';

/** GitHub times steps in whole seconds. */
const SECOND = 1000;

function explainedByUploads(jobs, uploads) {
  const times = uploads.map(u => u.ms).filter(Number.isFinite).sort((a, b) => a - b);
  const steps = [];
  for (const job of jobs) {
    const failing = job.steps.filter(failed);
    if (failing.length !== 1 || !Number.isFinite(failing[0].ms)) return false;
    steps.push(failing[0].ms);
  }
  // Shortest with shortest, so each upload can explain at most one job.
  return steps.sort((a, b) => a - b).every((ms, i) => i < times.length && times[i] <= ms + SECOND);
}

/**
 * The runs in these records. A job is "flaky" instead of failed when every failing test in what it uploaded passed again.
 * An upload doesn't name its job, so every failed job needs one failing step and a separate upload that fits its duration.
 */
export function settled(records) {
  const tests = new Map();
  for (const r of records) if (r.kind === 'result' && !r.quarantined && (r.outcome === 'flaky' || failed(r))) {
    const id = uploadOf(r), seen = tests.get(id) ?? { flaky: false, broken: false };
    tests.set(id, { flaky: seen.flaky || r.outcome === 'flaky', broken: seen.broken || failed(r) });
  }
  const onlyFlaky = records.filter(r => { const t = r.kind === 'selection' && r.finished && tests.get(uploadOf(r)); return t && t.flaky && !t.broken; });
  const byRun = Map.groupBy(onlyFlaky, r => uploadOf(r).split('/').slice(0, 4).join('/'));
  return records.filter(r => r.kind === 'run').map(run => {
    const uploads = byRun.get(run.key.slice('run/'.length)) ?? [], broke = run.jobs.filter(failed);
    if (!broke.length || !explainedByUploads(broke, uploads)) return run;
    return { ...run, ...(failed(run) && { outcome: 'flaky' }), jobs: run.jobs.map(j => (failed(j) ? { ...j, outcome: 'flaky' } : j)) };
  });
}
