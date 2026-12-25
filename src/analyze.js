/** Turns one repository's evidence into the answers the report gives. */
const DAY = 86_400_000;
const time = iso => Date.parse(iso);
export function median(values) {
  const v = values.filter(x => x != null).sort((a, b) => a - b);
  return v.length ? (v[(v.length - 1) >> 1] + v[v.length >> 1]) / 2 : null;
}
const failed = x => x.outcome === 'failed' || x.outcome === 'error';
/** Cancelled, skipped and not-run say nothing about the code, so they neither break nor extend a streak. */
const decisive = x => failed(x) || x.outcome === 'passed';
const groups = (list, f) => [...Map.groupBy(list, f).values()];

/** The unbroken failures at the end of a time-ordered list. */
export function streak(items) {
  const known = items.filter(decisive);
  const lastPass = known.findLastIndex(x => x.outcome === 'passed');
  return known.slice(lastPass + 1);
}

function redWorkflows(byWorkflow, policy) {
  return byWorkflow.flatMap(runs => {
    const bad = streak(runs);
    if (!bad.length) return [];
    const names = new Set(bad.at(-1).jobs.filter(failed).map(j => j.name));
    const jobs = [...names].map(name => {
      const history = runs.flatMap(r => r.jobs.filter(j => j.name === name).map(j => ({ ...j, at: r.at })));
      const run = streak(history);
      return { name, streak: run.length, since: run[0].at, step: run.at(-1).steps.find(failed)?.name ?? null, always: run.length >= policy.alwaysRedRuns };
    }).sort((a, b) => b.streak - a.streak);
    return [{ workflow: runs.at(-1).workflow, since: bad[0].at, last: bad.at(-1).at, streak: bad.length, neverPassed: !runs.some(r => r.outcome === 'passed'), jobs }];
  });
}

/** How long a workflow's newest answer was "failed", between two times. */
export function redMs(runs, from, to) {
  let total = 0, since = null;
  for (const run of runs.filter(decisive)) {
    const at = time(run.endedAt);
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

/** For each commit on the default branch: from its first push run being created to its last one finishing. */
function trustedMs(runs) {
  return groups(runs.filter(r => r.event === 'push' && r.onDefault), r => r.commit)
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
    const pass = list => list.filter(r => r.outcome === 'passed').length / (list.length || 1);
    const rate = trend('pass rate', before.map(() => pass(before)), after.map(() => pass(after)), policy, false, (a, b) => b - a);
    return [{ workflow: runs.at(-1).workflow, items: [trend('time', before.map(r => r.ms), after.map(r => r.ms), policy), rate] }];
  });
}

/** Jobs that both passed and failed on one commit. The cause is a flake or something outside the repository. */
function unstableJobs(runs) {
  const seen = runs.flatMap(r => r.jobs.filter(decisive).map(j => ({ workflow: r.workflow, name: j.name, commit: r.commit, outcome: j.outcome })));
  const repeated = groups(seen, j => `${j.workflow}\n${j.name}\n${j.commit}`).filter(g => g.length > 1);
  const mixed = repeated.filter(g => g.some(failed) && g.some(j => j.outcome === 'passed'));
  const jobs = groups(mixed.flat(), j => `${j.workflow}\n${j.name}`).map(g => ({
    workflow: g[0].workflow, name: g[0].name, commits: new Set(g.map(j => j.commit)).size, failed: g.filter(failed).length, runs: g.length
  })).sort((a, b) => b.failed - a.failed);
  return { jobs, mixed: mixed.length, repeated: repeated.length };
}

function repeats(byWorkflow, policy) {
  return byWorkflow.flatMap(runs => groups(runs, r => r.commit).filter(g => g.length > policy.repeatRuns).map(g => ({
    workflow: g[0].workflow, commit: g[0].commit, runs: g.length, runnerMs: g.slice(1).reduce((s, r) => s + r.runnerMs, 0), first: g[0].at, last: g.at(-1).at
  }))).sort((a, b) => b.runnerMs - a.runnerMs);
}

function testSummary(results) {
  const latest = results.length ? results.filter(r => r.source.run === results.at(-1).source.run) : [];
  const count = Object.fromEntries(groups(latest, r => r.outcome).map(g => [g[0].outcome, g.length]));
  const mixed = groups(results, r => `${r.check}\n${r.test}\n${r.commit}`).filter(g => g.some(r => r.outcome === 'flaky') || (g.some(failed) && g.some(r => r.outcome === 'passed')));
  return { recorded: results.length, latest: count, unstable: [...new Set(mixed.map(g => g[0].test))], slowest: latest.toSorted((a, b) => b.ms - a.ms).slice(0, 3).map(r => ({ test: r.test, ms: r.ms })) };
}

/** @param {object[]} records one repository's evidence, oldest first */
export function analyze(records, { policy, now = Date.now() }) {
  const past = records.filter(r => time(r.at) <= now);
  const runs = past.filter(r => r.kind === 'run');
  const main = groups(runs.filter(r => r.onDefault), r => r.path ?? r.workflow);
  const from = now - policy.trendDays * DAY;
  const recent = runs.filter(r => time(r.at) >= from);
  const onMain = recent.filter(r => r.onDefault);
  const collections = past.filter(r => r.kind === 'collection');
  return {
    runs: runs.length, recentRuns: recent.length, first: runs[0]?.at ?? null, last: runs.at(-1)?.at ?? null,
    workflows: main.length, red: redWorkflows(main, policy), trends: trends(main, now, policy),
    redShare: main.length && runs.length ? Math.max(...main.map(w => redMs(w, from, now))) / (now - from) : null,
    firstFailureMs: median(onMain.map(firstFailureMs)), trustedMs: median(trustedMs(recent)),
    unstable: unstableJobs(recent), repeats: repeats(main, policy), tests: testSummary(past.filter(r => r.kind === 'result')),
    runnerMs: recent.reduce((s, r) => s + r.runnerMs, 0), weightedMs: recent.reduce((s, r) => s + r.weightedMs, 0),
    collection: collections.at(-1) ?? null,
    // Collection reads every run from this date on. Anything older was imported, and may be incomplete.
    completeSince: collections.find(c => c.outcome === 'passed')?.since ?? null,
    costs: past.filter(r => r.kind === 'cost')
  };
}
