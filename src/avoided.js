/** Passes that prove nothing, because the job skipped the work that had failed. */
import { failed, passed } from './outcomes.js';

/** A step this long did work. */
const WORK_MS = 10_000;

/**
 * Whether a job passed without the step that failed in the other. Some jobs have a step that only says that another
 * one failed, and every good run skips it, so slow work must have been skipped too: that step, or one before it.
 * Records from before 2026-12-30 don't say what was skipped, so their passes count.
 */
export function avoided(pass, failure) {
  const step = failure.steps.find(failed), skips = s => pass.skipped.includes(s.name) && !pass.steps.some(p => p.name === s.name && passed(p));
  return Boolean(passed(pass) && pass.skipped && step && skips(step) && failure.steps.some(s => (passed(s) || s.ms >= WORK_MS) && skips(s)));
}

/**
 * One workflow's runs, oldest first, as what they prove. While a job's last failure is unanswered, a pass that avoided
 * it is "skipped", and so is a run that passed only because that job, or its work, was left out.
 */
export function proven(runs) {
  const open = new Map();
  return runs.map(run => {
    let left = false;
    const jobs = run.jobs.map(j => {
      const failure = open.get(j.name);
      // A run that passes with a failed job allows that job to fail.
      if (failed(j) && !passed(run)) open.set(j.name, j);
      else if (failure && passed(j) && avoided(j, failure)) { left = true; return { ...j, outcome: 'skipped', avoided: true }; }
      else if (failure && j.outcome === 'skipped') left = true;
      else if (failed(j) || passed(j)) open.delete(j.name);
      return j;
    });
    return { ...run, jobs, ...(left && passed(run) && { outcome: 'skipped' }) };
  });
}
