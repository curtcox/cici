/** Builders for API objects and evidence, with only what a test cares about spelled out. */
import { runRecord } from '../src/records.js';
import { policyValues } from '../src/policy.js';

export const policy = policyValues();
export const at = (day, hour = 0, minute = 0) => new Date(Date.UTC(2026, 0, day, hour, minute)).toISOString();

export const apiJob = ({ name = 'test', conclusion = 'success', start = at(1), end = at(1, 0, 1), labels = ['ubuntu-latest'], steps = [], id = 1 } = {}) =>
  ({ id, name, conclusion, labels, created_at: start, started_at: start, completed_at: end, steps });
export const apiRun = ({ id = 1, conclusion = 'success', start = at(1), end = at(1, 0, 2), event = 'push', branch = 'main', commit = 'c1', attempt = 1, name = 'CI' } = {}) =>
  ({ id, run_attempt: attempt, name, path: `.github/workflows/${name}.yml`, event, head_branch: branch, head_sha: commit, conclusion, created_at: start, run_started_at: start, updated_at: end });

export const apiArtifact = ({ id = 7, name = 'cici-results', made = at(1, 0, 1) } = {}) => ({ id, name, expired: false, created_at: made });

/** A run record on day `day`; `jobs` maps job names to conclusions. */
export function run(day, jobs, options = {}) {
  const start = options.start ?? at(day);
  const conclusion = options.conclusion ?? (Object.values(jobs).includes('failure') ? 'failure' : 'success');
  return runRecord({
    repo: 'o/r', defaultBranch: 'main', keepStepMs: 10_000,
    run: apiRun({ id: options.id ?? day, conclusion, start, commit: `c${day}`, ...options }),
    jobs: Object.entries(jobs).map(([name, c]) => apiJob({ name, conclusion: c, start, end: options.end ?? new Date(Date.parse(start) + 60_000).toISOString() }))
  });
}
