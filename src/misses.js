/** Problems that got through, and how to tell them from flakes. */
import { avoided } from './avoided.js';
import { decisive, failed, passed } from './outcomes.js';
import { jobsThatRan, makeRecord } from './records.js';

/** Every job execution, with what it needs from its run. */
export const jobsOf = runs => runs.flatMap(r => jobsThatRan(r).map(j => ({ ...j, commit: r.commit, workflow: r.workflow, path: r.path ?? r.workflow })));

/**
 * Jobs of other workflows in which every step that failed here passed, on the same system. GitHub names a step without
 * a name of its own "Run <the command>", so equal names mean equal commands. A name someone chose, like "Test", proves
 * nothing, and neither does another job of the same workflow: a matrix runs one command in ways meant to differ.
 * @param {object[]} onCommit all jobs of the same commit
 */
export function passedElsewhere(job, onCommit) {
  const steps = job.steps.filter(failed), passes = (j, step) => j.steps.some(s => s.name === step.name && passed(s));
  if (!failed(job) || !steps.length || !steps.every(s => s.name.startsWith('Run '))) return [];
  const others = onCommit.filter(j => j.path !== job.path && j.os === job.os && steps.some(s => passes(j, s)));
  return steps.every(s => others.some(j => passes(j, s))) ? others : [];
}

/**
 * Problems that reached the default branch before any check failed: the first failure after a pass.
 * @returns {object[]} miss records
 */
export function findMisses(repo, runs) {
  const main = runs.filter(r => r.onDefault), firstSeen = new Map();
  for (const r of runs) if (!firstSeen.has(r.commit) || r.createdAt < firstSeen.get(r.commit)) firstSeen.set(r.commit, r.createdAt);
  const broken = [], all = jobsOf(main), onCommit = Map.groupBy(all, j => j.commit);
  for (const list of Map.groupBy(all, j => j.path).values()) {
    const jobs = Map.groupBy(list, j => j.name);
    for (const history of jobs.values()) {
      const known = history.filter(decisive);
      known.forEach((j, i) => {
        if (!failed(j)) return;
        const before = known.slice(0, i).findLast(k => !avoided(k, j));
        if (!passed(before)) return;
        // The same commit passing as well means a flake or an outside cause, not a change that got through.
        if (known.some(k => k.commit === j.commit && passed(k) && !avoided(k, j)) || passedElsewhere(j, onCommit.get(j.commit)).length) return;
        broken.push({ ...j, passedAt: before.commit });
      });
    }
  }
  // One bad commit can fail twenty jobs. That is one missed problem.
  return [...Map.groupBy(broken, j => j.commit)].map(([commit, jobs]) => {
    const [first] = jobs.toSorted((a, b) => (a.endedAt < b.endedAt ? -1 : 1)), quickest = jobs.toSorted((a, b) => (a.ms ?? Infinity) - (b.ms ?? Infinity))[0];
    return makeRecord('miss', { repo, at: first.endedAt, id: commit }, {
      subject: `commit ${commit.slice(0, 8)}`, foundBy: 'default branch',
      passedAt: first.passedAt, failedAt: commit, unnoticedMs: Math.max(0, Date.parse(first.endedAt) - Date.parse(firstSeen.get(commit))),
      jobs: jobs.map(j => `${j.workflow}: ${j.name}`).slice(0, 50), quickest: `${quickest.workflow}: ${quickest.name}`, checkMs: quickest.ms, answer: null
    });
  });
}

/** Tests that failed although selection had left them out. */
export const selectionMisses = selections => selections.filter(s => s.onDefault).flatMap(s => s.missed.map(test => makeRecord('miss', { repo: s.repo, at: s.at, id: `selection/${s.source.run}/${test}` }, {
  subject: test, foundBy: 'full run after selection',
  passedAt: null, failedAt: s.commit, unnoticedMs: null, jobs: [], quickest: test, checkMs: null, answer: null
})));
