/**
 * The shape of evidence. Every record has schema, kind, repo, at and a key that identifies it, so writing
 * the same evidence twice changes nothing.
 *
 * Weighted time and shape of the run record come from twistedpear's scripts/ci/run-record.mjs.
 */
import { outcomeOf } from './outcomes.js';

/** Every record is made here. @param {string} id what tells it from others of its kind and repository */
export const makeRecord = (kind, { repo, at, id }, rest) => ({ schema: 1, kind, repo, at, key: `${kind}/${repo}/${id}`, ...rest });

/** What everything from one upload has in its key: repository, run, attempt and artifact. */
export const uploadOf = r => r.key.split('/').slice(1, 6).join('/');

/** The repository, workflow run and attempt in an upload's key. */
export const attemptOfUpload = r => r.key.split('/').slice(1, 5).join('/');

/** GitHub's price per minute relative to Linux. */
const WEIGHT = { linux: 1, windows: 2, macos: 10 };

/** A partial rerun lists carried-over jobs with new IDs and attempt numbers, but their original completion times. */
export function jobsThatRan({ jobs, attempt, startedAt, at }) {
  if (!(attempt > 1)) return jobs;
  const since = Date.parse(startedAt ?? at);
  return jobs.filter(j => !(Date.parse(j.endedAt) < since));
}

export const runnerTime = jobs => ({
  runnerMs: jobs.reduce((total, j) => total + (j.ms ?? 0), 0),
  weightedMs: jobs.reduce((total, j) => total + (j.ms ?? 0) * WEIGHT[j.os], 0)
});

function osOf(labels = []) {
  const text = labels.join(' ').toLowerCase();
  return text.includes('mac') ? 'macos' : text.includes('windows') ? 'windows' : 'linux';
}

function msBetween(from, to) {
  const ms = Date.parse(to) - Date.parse(from);
  return Number.isFinite(ms) && ms >= 0 ? ms : null;
}

function jobRecord(job, keepStepMs) {
  const steps = job.steps ?? [];
  const kept = steps.filter(s => !['success', 'skipped'].includes(s.conclusion) || (msBetween(s.started_at, s.completed_at) ?? 0) >= keepStepMs);
  const outcome = outcomeOf(job.conclusion);
  return {
    id: job.id, name: job.name, outcome, os: osOf(job.labels),
    startedAt: job.started_at, endedAt: job.completed_at,
    queuedMs: msBetween(job.created_at, job.started_at),
    ms: outcome === 'skipped' ? 0 : msBetween(job.started_at, job.completed_at),
    steps: kept.map(s => ({ name: s.name, outcome: outcomeOf(s.conclusion), ms: msBetween(s.started_at, s.completed_at) })),
    // GitHub deletes steps after about 90 days. Null says they are gone, not that there were none.
    stepsLeftOut: steps.length ? steps.length - kept.length : null,
    // A job can pass because a condition skipped its work. After a failure this says which steps it never got to.
    ...((outcome === 'passed' || outcome === 'failed') && steps.length && { skipped: steps.filter(s => s.conclusion === 'skipped').map(s => s.name) })
  };
}

/** One attempt of one workflow run, from the Actions API's run and job objects. */
export function runRecord({ repo, run, jobs, defaultBranch, keepStepMs }) {
  const list = jobs.map(job => jobRecord(job, keepStepMs));
  const startedAt = run.run_started_at ?? run.created_at;
  const attempt = run.run_attempt ?? 1;
  const ran = jobsThatRan({ jobs: list, attempt, startedAt });
  // Not run.updated_at: GitHub changes that months later, when a run's logs expire.
  const endedAt = ran.filter(j => j.outcome !== 'skipped' && j.endedAt).map(j => j.endedAt).sort().at(-1) ?? null;
  return makeRecord('run', { repo, at: startedAt, id: `${run.id}/${attempt}` }, {
    run: run.id, attempt, workflow: run.name, path: run.path?.split('@')[0] ?? null, event: run.event,
    branch: run.head_branch, commit: run.head_sha,
    // A pull request from a fork can come from a branch called main, so the name alone proves nothing.
    onDefault: run.head_branch === defaultBranch && !run.event.startsWith('pull_request'),
    outcome: outcomeOf(run.conclusion), createdAt: run.created_at, startedAt, endedAt: endedAt ?? startedAt,
    ms: msBetween(startedAt, endedAt), ...runnerTime(ran), jobs: list
  });
}

/** One use of an AI model. A price nobody measured is null, never zero. */
export function costRecord({ repo, at, purpose, model, tokens, usd = null }) {
  if (!purpose || !model || !Number.isInteger(tokens) || tokens < 0 || (usd != null && !(usd >= 0))) throw new Error('A cost needs a purpose, a model, whole tokens, and a price or none');
  return makeRecord('cost', { repo, at, id: `${at}/${model}/${purpose}` }, { purpose, model, tokens, usd });
}

/** What the judge said about one commit. `by` says where it ran: only "ci" is out of the author's reach. */
export function verdictRecord({ repo, change, verdict, at, version, by, model, mode = 'report' }) {
  return makeRecord('verdict', { repo, at, id: `${change.commit}/${by}` }, {
    commit: change.commit, base: change.base,
    subject: change.message.split('\n')[0].slice(0, 200), mode, by, judge: version, model: verdict.reviewed ? model ?? 'unknown' : null,
    decision: verdict.decision, why: verdict.why, request: verdict.request, reasons: verdict.reasons, concerns: verdict.concerns ?? [], questions: verdict.questions.length, cost: verdict.cost ?? null, overturned: null
  });
}
