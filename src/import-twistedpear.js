/** Converts the history twistedpear's own collector kept on its ci-metrics branch. */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { runRecord } from './records.js';

/** Back to the Actions API's names, so imported and collected runs go through the same code. */
const asApi = r => ({
  run: { id: r.runId, run_attempt: r.runAttempt, name: r.workflow, path: r.workflowPath, event: r.event, head_branch: r.branch, head_sha: r.sha, conclusion: r.conclusion, created_at: r.createdAt, run_started_at: r.startedAt, updated_at: r.completedAt },
  jobs: r.jobs.map(j => ({
    id: j.id, name: j.name, conclusion: j.conclusion, labels: j.labels, created_at: j.createdAt, started_at: j.startedAt, completed_at: j.completedAt,
    steps: j.steps.map(s => ({ name: s.name, conclusion: s.conclusion, started_at: s.startedAt, completed_at: s.completedAt }))
  }))
});

export function readTwistedpear(dir, { repo = 'curtcox/twistedpear', defaultBranch = 'main', keepStepMs }) {
  return readdirSync(join(dir, 'runs')).flatMap(workflow =>
    readdirSync(join(dir, 'runs', workflow)).filter(f => f.endsWith('.json')).map(file =>
      runRecord({ repo, defaultBranch, keepStepMs, ...asApi(JSON.parse(readFileSync(join(dir, 'runs', workflow, file), 'utf8'))) })));
}
