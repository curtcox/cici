/** Where a job fails now, and since when it fails there. One unbroken row of failures can have several causes, one after another. */
import { failed, passed } from './outcomes.js';

/** A step's name without the version of the action it runs. */
export const plain = name => name.replace(/^(Run [^\s@]+)@\S+$/, '$1');
const at = (job, name) => job.steps.find(s => plain(s.name) === name);

/** The slow steps that passed before this one, in every job that failed at it. Quick ones aren't recorded. */
function alwaysBefore(name, jobs) {
  const before = jobs.map(j => new Set(j.steps.slice(0, j.steps.indexOf(at(j, name))).filter(passed).map(s => plain(s.name))));
  return [...before[0]].filter(s => before.every(b => b.has(s)));
}

/**
 * @param {object[]} jobs one job's failures in a row, oldest first
 * @returns {{step: string | null, stepSince: string | null, before: string[]}} `before` names the other steps it failed at until then
 *
 * A step fails until it is known to have passed. A job that stopped earlier never got to it, and says nothing about it.
 */
export function failingStep(jobs) {
  const step = jobs.at(-1).steps.find(failed)?.name ?? null;
  if (!step) return { step, stepSince: null, before: [] };
  const name = plain(step), here = j => at(j, name) && failed(at(j, name)), slow = alwaysBefore(name, jobs.filter(here));
  const didPass = j => {
    if (at(j, name)) return passed(at(j, name));
    // Records from 2026-12-30 and before don't say what a failed job skipped. Then it got there only if it did all the slow work before it.
    if (j.skipped) return !j.skipped.some(s => plain(s) === name);
    return j.steps.some(failed) && slow.every(s => at(j, s) && passed(at(j, s)));
  };
  const lastPass = jobs.findLastIndex(didPass), first = jobs.findIndex((j, i) => i > lastPass && here(j));
  return { step, stepSince: jobs[first].at, before: [...new Set(jobs.slice(0, first).flatMap(j => j.steps.filter(failed).map(s => plain(s.name))))] };
}
