/** Failures that are one problem, seen by several jobs. Each job keeps its own record. Only what people read is put together. */
import { bad, failed, passed } from './outcomes.js';
import { plain } from './steps.js';

/**
 * Whether a job only reports what others found, like one that needs all the others and fails if any did. So far it has
 * failed only after everything else in its run had ended and something had failed, and never passed then. A job that is
 * broken itself can look the same while others fail, and no longer does once they are repaired.
 */
export function onlyReports(name, runs, atLeast) {
  let failures = 0;
  for (const run of runs) for (const job of run.jobs.filter(j => j.name === name)) {
    const others = run.jobs.filter(j => j.name !== name && j.outcome !== 'skipped'), told = others.some(bad) && others.every(j => j.endedAt <= job.startedAt);
    if (failed(job) && !told) return false;
    if (passed(job) && others.some(bad)) return false;
    if (failed(job)) failures++;
  }
  return failures >= atLeast;
}

/** What jobs with one cause have in common: the command they failed at and the commit. Two steps that someone named "Test" can do different things. */
export const causeOf = (step, commit) => (step?.startsWith('Run ') ? `${plain(step)}\n${commit}` : null);

const some = names => `${names.slice(0, 3).join(', ')}${names.length > 3 ? ` and ${names.length - 3} more` : ''}`;

/** Red jobs in groups with one cause each. A job without a known cause is alone. */
export const byCause = jobs => [...Map.groupBy(jobs, j => j.cause ?? j).values()];

/** Several jobs with one cause, in words. */
export const together = (jobs, name = j => j.name) => ({
  what: `${jobs.length} jobs at "${plain(jobs[0].step)}"`, since: jobs.map(j => j.stepSince).sort()[0], who: some(jobs.map(name))
});

/**
 * Open responses, with one for each cause instead of one for each job, and none for jobs that only report others.
 * @param {object[]} responses @param {object[]} red the red workflows from the analysis
 */
export function onePerCause(responses, red) {
  const jobs = new Map(red.flatMap(w => w.jobs.map(j => [`${w.workflow}: ${j.name}`, j])));
  const jobOf = r => (r.finding.endsWith('red') ? jobs.get(r.subject) : null), groups = Map.groupBy(responses.filter(r => !jobOf(r)?.reports), r => jobOf(r)?.cause ?? r);
  return [...groups.values()].map(group => {
    if (group.length === 1) return group[0];
    const { what, since, who } = together(group.map(r => ({ ...jobOf(r), name: r.subject })));
    // A job that was red before has an older response. The newest is the one that this cause opened.
    return { ...group.toSorted((a, b) => (jobOf(a).since < jobOf(b).since ? 1 : -1))[0], subject: what, detail: `failing there since ${since.slice(0, 10)}: ${who}`, group };
  });
}
