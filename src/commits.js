/** What git and the evidence know about commits the judge is asked about. */
import { git, lines } from './git.js';

/** Newest commits of a branch that have a parent, oldest first. */
export const recentCommits = (root, head, max) => lines(git(root, 'rev-list', '--first-parent', '--min-parents=1', `--max-count=${max}`, '--end-of-options', head)).reverse();


/** Tests that passed on the base commit and have no result on this one. Empty when either has no results. */
export function testsGone(records, { base, commit }) {
  const of = sha => new Set(records.filter(r => r.kind === 'result' && r.commit === sha && r.outcome !== 'skipped').map(r => `${r.check}: ${r.test}`));
  const [before, after] = [of(base), of(commit)];
  return before.size && after.size ? [...before].filter(t => !after.has(t)) : [];
}

/** Which checks of files nobody read have not passed on this commit. No result counts as not passed. */
export const unprovenChecks = (records, { commit, unread }) => {
  const jobs = records.filter(r => r.kind === 'run' && r.commit === commit).flatMap(r => r.jobs.map(j => ({ check: `${r.workflow}: ${j.name}`, outcome: j.outcome })));
  // Records are oldest first, so the last result is the newest.
  return unread.map(u => u.check).filter(check => jobs.findLast(j => j.check === check)?.outcome !== 'passed');
};

/** One verdict for each commit: a reviewed one over an unreviewed one, then the newest. */
export function newestVerdicts(records) {
  const byCommit = new Map();
  for (const v of records.filter(r => r.kind === 'verdict')) {
    const old = byCommit.get(v.commit);
    if (!old || v.model || !old.model) byCommit.set(v.commit, v);
  }
  return [...byCommit.values()];
}
