/** The words for how a check or test ended, and what each of them means. */

/** What GitHub calls each. */
const GITHUB = {
  success: 'passed', failure: 'failed', timed_out: 'failed', cancelled: 'cancelled', skipped: 'skipped',
  neutral: 'neutral', stale: 'not-run', action_required: 'not-run', startup_failure: 'error'
};
/** What GitHub's conclusion means as evidence. Anything unknown is an error, never a pass. */
export const outcomeOf = conclusion => GITHUB[conclusion] ?? 'error';

const OF_TESTS = new Set(['passed', 'reused', 'failed', 'error', 'flaky', 'skipped']);
/** An outcome from outside cici. One nobody defined is an error, never a pass. */
export const testOutcome = x => (OF_TESTS.has(x) ? x : 'error');

export const passed = x => x?.outcome === 'passed';
export const failed = x => x.outcome === 'failed' || x.outcome === 'error';
/** Not good enough: a flaky test passed in the end, and still can't be relied on. */
export const bad = x => failed(x) || x.outcome === 'flaky';
/**
 * What one run says about a test. Several can have the same name, such as one test in two browsers, and nothing tells them
 * apart. So the name passes only if none of them failed: otherwise one that always fails looks like a flake.
 */
export const worst = results => results.find(failed) ?? results.find(bad) ?? results.find(passed) ?? results[0];
/** Cancelled, skipped and not-run say nothing about the code. */
export const decisive = x => failed(x) || passed(x);
