/** Turns one repository's evidence into the answers the report gives. */
import { avoided, proven } from './avoided.js';
import { causeOf, onlyReports } from './causes.js';
import { newestVerdicts } from './commits.js';
import { settled } from './flakes.js';
import { median } from './median.js';
import { findMisses, jobsOf, passedElsewhere } from './misses.js';
import { bad, decisive, failed, passed, worst } from './outcomes.js';
import { plural } from './plural.js';
import { quiet } from './quiet.js';
import { attemptOfUpload, jobsThatRan, runnerTime, uploadOf } from './records.js';
import { failingStep } from './steps.js';
import { DAY } from './time.js';

const time = iso => Date.parse(iso);
const createdAt = run => time(run.createdAt ?? run.at);
const groups = (list, f) => [...Map.groupBy(list, f).values()];

/** The unbroken failures at the end of a time-ordered list. What says nothing about the code neither breaks nor extends it. */
export function streak(items) {
  const known = items.filter(decisive);
  const lastPass = known.findLastIndex(passed);
  return known.slice(lastPass + 1);
}

/** Once a newer workflow run has answered, a retry of an older run only tells us about its own commit. */
function currentAnswers(runs) {
  if (!runs.some(r => r.attempt > 1)) return runs;
  const completed = runs.filter(decisive).toSorted((a, b) => time(a.endedAt) - time(b.endedAt) || createdAt(b) - createdAt(a));
  const superseded = new Set();
  let newest = -Infinity;
  for (const run of completed) {
    const original = createdAt(run);
    if (run.attempt > 1 && original < newest) superseded.add(run);
    newest = Math.max(newest, original);
  }
  return runs.filter(r => !superseded.has(r));
}

function redWorkflows(byWorkflow, policy) {
  return byWorkflow.flatMap(runs => {
    const failures = streak(runs);
    if (!failures.length) return [];
    const names = new Set(failures.at(-1).jobs.map(j => j.name));
    const jobs = [...names].flatMap(name => {
      const history = runs.flatMap(r => r.jobs.filter(j => j.name === name).map(j => ({ ...j, at: r.at, commit: r.commit })));
      const run = streak(history);
      if (!run.length) return [];
      const at = failingStep(run);
      return [{ name, streak: run.length, since: run[0].at, ...at, cause: causeOf(at.step, run.at(-1).commit), reports: onlyReports(name, runs, policy.alwaysRedRuns), always: run.length >= policy.alwaysRedRuns, avoided: history.filter(j => j.avoided && j.at > run[0].at).length }];
    }).sort((a, b) => b.streak - a.streak);
    return [{ workflow: runs.at(-1).workflow, since: failures[0].at, last: failures.at(-1).at, streak: failures.length, neverPassed: !runs.some(passed), jobs }];
  });
}

/** How long the newest completed run in a start-ordered history said "failed", between two times. */
export function redMs(runs, from, to) {
  const ended = runs.map((run, index) => ({ run, index, at: time(run.endedAt) }))
    .filter(({ run, at }) => decisive(run) && Number.isFinite(at) && at <= to)
    .sort((a, b) => a.at - b.at || b.index - a.index);
  let total = 0, since = null, newest = -1;
  for (const { run, index, at } of ended) {
    if (index < newest) continue;
    newest = index;
    if (failed(run)) since ??= at;
    else if (since != null) { total += overlap(since, at, from, to); since = null; }
  }
  return since == null ? total : total + overlap(since, to, from, to);
}
const overlap = (a, b, from, to) => Math.max(0, Math.min(b, to) - Math.max(a, from));

/** From the start of a run to its first failed job. Null when nothing failed. */
export const firstFailureMs = run => {
  const ends = run.jobs.filter(failed).map(j => time(j.endedAt) - time(run.startedAt)).filter(ms => ms >= 0);
  return ends.length ? Math.min(...ends) : null;
};

/** For each default-branch push: from the first workflow being created to the last initial attempt finishing. */
function trustedMs(runs) {
  return groups(runs.filter(r => r.event === 'push' && r.onDefault && (r.attempt ?? 1) === 1), r => r.commit)
    .filter(g => g.every(decisive))
    .map(g => Math.max(...g.map(r => time(r.endedAt))) - Math.min(...g.map(r => time(r.createdAt))));
}

function trend(name, before, after, policy, lowerIsBetter = true, change = (a, b) => (b - a) / a) {
  const [a, b] = [median(before), median(after)];
  if (before.length < policy.trendMinRuns || after.length < policy.trendMinRuns) return { name, before: a, after: b, verdict: 'too few runs', runs: [before.length, after.length] };
  const moved = a === 0 ? b : change(a, b);
  const verdict = Math.abs(moved) < policy.trendChange ? 'same' : (moved < 0) === lowerIsBetter ? 'better' : 'worse';
  return { name, before: a, after: b, verdict, runs: [before.length, after.length] };
}

function trends(byWorkflow, now, policy) {
  const span = policy.trendDays * DAY;
  return byWorkflow.flatMap(runs => {
    const within = (from, to) => runs.filter(r => decisive(r) && time(r.at) >= from && time(r.at) < to);
    const before = within(now - 2 * span, now - span), after = within(now - span, now + 1);
    if (!before.length && !after.length) return [];
    const pass = list => list.filter(passed).length / (list.length || 1);
    const rate = trend('pass rate', before.map(() => pass(before)), after.map(() => pass(after)), policy, false, (a, b) => b - a);
    return [{ workflow: runs.at(-1).workflow, items: [trend('time', before.map(r => r.ms), after.map(r => r.ms), policy), rate] }];
  });
}

/**
 * Jobs that both passed and failed on one commit, or failed at a command that passed there in another workflow. The
 * cause is a flake or something outside the repository.
 */
function unstableJobs(runs) {
  const seen = jobsOf(runs).filter(decisive), onCommit = Map.groupBy(seen, j => j.commit);
  const repeated = groups(seen, j => `${j.path}\n${j.name}\n${j.commit}`)
    .map(g => g.filter(j => !g.some(f => failed(f) && avoided(j, f))))
    .map(g => ({ job: g[0], all: [...new Set([...g, ...g.flatMap(j => passedElsewhere(j, onCommit.get(j.commit)))])] })).filter(g => g.all.length > 1);
  const mixed = repeated.filter(g => g.all.some(failed) && g.all.some(passed)), sum = (list, f) => list.reduce((n, x) => n + f(x), 0);
  const jobs = groups(mixed, g => `${g.job.path}\n${g.job.name}`).map(g => ({
    workflow: g[0].job.workflow, name: g[0].job.name, commits: g.length, failed: sum(g, x => x.all.filter(failed).length), runs: sum(g, x => x.all.length)
  })).sort((a, b) => b.failed - a.failed);
  return { jobs, repeated: repeated.length };
}

function repeats(byWorkflow, policy) {
  return byWorkflow.flatMap(runs => groups(runs, r => r.commit).filter(g => g.length > policy.repeatRuns).map(g => ({
    workflow: g[0].workflow, commit: g[0].commit, runs: g.length, runnerMs: g.slice(1).reduce((s, r) => s + r.runnerMs, 0), first: g[0].at, last: g.at(-1).at, current: g.at(-1) === runs.at(-1)
  }))).sort((a, b) => b.runnerMs - a.runnerMs);
}

/**
 * Tests that both failed and passed on one commit. Compare results from the same workflow, artifact name and runner
 * environment, so jobs that test different things do not look flaky.
 */
function unstableTests(results, runs, from) {
  const workflows = new Map(runs.map(r => [r.run, r.path ?? r.workflow]));
  const answers = groups(results, r => `${uploadOf(r)}\n${r.check}\n${r.test}`).map(worst);
  const comparable = r => JSON.stringify([workflows.get(r.source.run), uploadOf(r).split('/')[4], r.env?.os, r.env?.node, r.check, r.test, r.commit]);
  const mixed = groups(answers, comparable).filter(g => g.some(r => r.outcome === 'flaky') || (g.some(failed) && g.some(passed)));
  return groups(mixed.flat(), r => `${r.check}\n${r.test}`).map(g => {
    const last = g.filter(bad).reduce((latest, r) => (time(r.at) > time(latest.at) ? r : latest));
    return { test: g[0].test, commits: new Set(g.map(r => r.commit)).size, last: last.at };
  }).filter(t => time(t.last) >= from);
}

function testSummary(results, runs, from) {
  const created = new Map(runs.map(r => [r.run, createdAt(r)]));
  let newestRun = null, newestAt = -Infinity;
  for (const r of results) {
    const original = created.get(r.source.run) ?? time(r.at);
    if (original < newestAt) continue;
    newestRun = r.source.run;
    newestAt = original;
  }
  const sameRun = results.filter(r => r.source.run === newestRun);
  const attempt = sameRun.reduce((last, r) => Math.max(last, r.attempt ?? 1), 0);
  const latest = sameRun.filter(r => (r.attempt ?? 1) === attempt);
  const count = Object.fromEntries(groups(latest, r => r.outcome).map(g => [g[0].outcome, g.length]));
  return { recorded: results.length, latest: count, unstable: unstableTests(results, runs, from), slowest: latest.toSorted((a, b) => b.ms - a.ms).slice(0, 3).map(r => ({ test: r.test, ms: r.ms })) };
}

/** Findings of the newest probe of each file. A later probe without the finding means it is gone. */
function testFindings(past) {
  const newest = new Map();
  for (const p of past.filter(r => r.kind === 'probe')) {
    // A repository-wide probe also clears findings from deleted or renamed files.
    if (p.left === 0 && p.scope !== 'selected') newest.clear();
    const upload = uploadOf(p);
    for (const f of p.files) newest.set(f, upload);
  }
  return past.filter(r => r.kind === 'finding' && newest.get(r.file) === uploadOf(r));
}
function selections(past, from) {
  const list = past.filter(r => r.kind === 'selection' && r.finished), recent = list.filter(r => time(r.at) >= from);
  const checked = recent.filter(r => r.scope === 'full' && r.left > 0);
  return { runs: recent.length, checked: checked.length, missed: checked.filter(r => r.missed.length).length, left: median(recent.map(r => r.left / ((r.left + r.selected) || 1))) };
}

const UPLOADED = new Set(['result', 'selection', 'finding', 'probe', 'experiment']);

function asOf(record, now) {
  if (record.kind === 'run' && record.attempt > 1) return { ...record, ...runnerTime(jobsThatRan(record)) };
  if (record.kind === 'response' && time(record.closedAt) > now) return { ...record, closedAt: null, ms: null };
  if (record.kind === 'miss' && time(record.answer?.at) > now) return { ...record, answer: null };
  if (record.kind === 'experiment' && time(record.decision?.at) > now) return { ...record, decision: null };
  if (record.kind === 'verdict' && time(record.overturned?.at) > now) return { ...record, overturned: null };
  return record;
}

function collectionGaps(runs, collections) {
  const collected = new Set(runs.map(r => r.key));
  const pendingAttempts = [...new Set(collections.flatMap(c => c.retry ?? []))].filter(key => !collected.has(key));
  const artifactGaps = runs.flatMap(r => (r.artifactGaps ?? []).map(message => ({ run: r.run, attempt: r.attempt ?? 1, message })));
  const saved = new Set(artifactGaps.map(g => g.message));
  // Older collectors logged permanent result gaps only on the collection, without an attempt number.
  for (const c of collections) for (const message of c.problems ?? []) {
    const run = /^results of run (\d+): /.exec(message)?.[1];
    if (run && !saved.has(message)) {
      artifactGaps.push({ run, message });
      saved.add(message);
    }
  }
  return { artifactGaps, pendingAttempts };
}

/** @param {object[]} records one repository's evidence, oldest first */
export function analyze(records, { policy, now = Date.now() }) {
  const known = records.filter(r => time(r.at) <= now).map(r => asOf(r, now));
  const started = known.filter(r => r.kind === 'run');
  const pending = new Set(started.filter(r => time(r.endedAt) > now).map(r => r.key.slice('run/'.length)));
  const past = known.filter(r => {
    if (r.kind === 'run') return !pending.has(r.key.slice('run/'.length));
    // Pull requests can upload their own results. Use default-branch uploads from completed attempts.
    return !UPLOADED.has(r.kind) || (r.onDefault !== false && (!pending.size || !pending.has(attemptOfUpload(r))));
  });
  const runs = settled(past);
  const byWorkflow = groups(runs.filter(r => r.onDefault), r => r.path ?? r.workflow);
  const main = byWorkflow.map(proven), current = byWorkflow.map(r => proven(currentAnswers(r)));
  const from = now - policy.trendDays * DAY;
  const recent = runs.filter(r => time(r.at) >= from);
  const onMain = recent.filter(r => r.onDefault);
  const collections = past.filter(r => r.kind === 'collection');
  const complete = collections.findLast(passed);
  // A stored miss was right when it was found. Runs read since then can show that it was a flake.
  const missed = new Set(runs.length ? findMisses(runs[0].repo, runs).map(m => m.key) : []);
  return {
    quiet: quiet(started, { policy, now }), recentRuns: recent.length, first: runs[0]?.at ?? null,
    workflows: main.length, red: redWorkflows(current, policy), trends: trends(main, now, policy),
    redShare: current.length ? Math.max(...current.map(w => redMs(w, from, now))) / (now - from) : null,
    firstFailureMs: median(onMain.map(firstFailureMs)), trustedMs: median(trustedMs(recent)),
    unstable: unstableJobs(recent), repeats: repeats(main, policy), tests: testSummary(past.filter(r => r.kind === 'result'), runs, from),
    runnerMs: recent.reduce((s, r) => s + r.runnerMs, 0), weightedMs: recent.reduce((s, r) => s + r.weightedMs, 0),
    collection: collections.at(-1) ?? null, lastCompleteAt: complete?.coveredAt ?? complete?.at ?? null,
    ...collectionGaps(runs, collections),
    // Collection reads every run from this date on. Anything older was imported, and may be incomplete.
    completeSince: collections.find(c => c.outcome === 'passed')?.since ?? null,
    costs: past.filter(r => r.kind === 'cost'),
    selection: selections(past, from), testFindings: testFindings(past), probe: past.findLast(r => r.kind === 'probe') ?? null,
    misses: past.filter(r => r.kind === 'miss' && (r.foundBy !== 'default branch' || missed.has(r.key))).map(m => ({ ...m, detail: m.foundBy === 'default branch' ? `${plural(m.jobs.length, 'job')} passed at ${m.passedAt.slice(0, 8)} and failed here. The quickest, ${m.quickest}, took ${Math.round((m.checkMs ?? 0) / 1000)} s` : `failed at ${m.failedAt?.slice(0, 8)} after being left out` })),
    // The newest trial of each change.
    experiments: groups(past.filter(r => r.kind === 'experiment'), r => r.tried).map(g => g.at(-1)),
    responses: past.filter(r => r.kind === 'response'), verdicts: newestVerdicts(past)
  };
}
