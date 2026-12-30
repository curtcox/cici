/** Jobs that failed only because a test was flaky. The test is the work, not the job. */
import { failed } from './outcomes.js';

/** GitHub times steps in whole seconds. */
const SECOND = 1000;
/** Repository, run, attempt and artifact: what everything from one upload has in its key. */
const upload = r => r.key.split('/').slice(1, 6).join('/');

/**
 * The runs in these records. A job is "flaky" instead of failed when every failing test in what it uploaded passed again.
 * An upload doesn't name its job, so this needs as many such uploads as failed jobs, and a failing step that lasted at
 * least as long as the tests. When that can't be shown, the job stays failed.
 */
export function settled(records) {
  const tests = new Map();
  for (const r of records) if (r.kind === 'result' && !r.quarantined && (r.outcome === 'flaky' || failed(r))) {
    const id = upload(r), seen = tests.get(id) ?? { flaky: false, broken: false };
    tests.set(id, { flaky: seen.flaky || r.outcome === 'flaky', broken: seen.broken || failed(r) });
  }
  const onlyFlaky = records.filter(r => { const t = r.kind === 'selection' && r.finished && tests.get(upload(r)); return t && t.flaky && !t.broken; });
  const byRun = Map.groupBy(onlyFlaky, r => upload(r).split('/').slice(0, 4).join('/'));
  return records.filter(r => r.kind === 'run').map(run => {
    const uploads = byRun.get(run.key.slice('run/'.length)) ?? [], broke = run.jobs.filter(failed);
    const explained = broke.every(j => uploads.some(u => j.steps.find(failed)?.ms >= u.ms - SECOND));
    if (!broke.length || uploads.length < broke.length || !explained) return run;
    return { ...run, ...(failed(run) && { outcome: 'flaky' }), jobs: run.jobs.map(j => (failed(j) ? { ...j, outcome: 'flaky' } : j)) };
  });
}
