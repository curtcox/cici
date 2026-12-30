/** Repositories nobody works on. Their problems stay on record, and wait until someone does. */
import { DAY } from './time.js';

/** Branches that programs push to on their own. Once merged, their commits are on another branch, and count. */
const BOT = /^(dependabot|renovate)\//;

/**
 * @param {object[]} runs oldest first
 * @returns {{since: string, runs: number, runnerMs: number} | null} when CI saw the last new commit, and what has run since. Null while the repository is in use
 */
export function quiet(runs, { policy, now }) {
  const seen = new Set();
  let since = null;
  for (const r of runs) if (!BOT.test(r.branch ?? '') && !seen.has(r.commit)) { seen.add(r.commit); since = r.at; }
  if (since === null || now - Date.parse(since) < policy.quietDays * DAY) return null;
  const later = runs.filter(r => r.at > since && r.event !== 'push' && Date.parse(r.endedAt ?? r.at) <= now);
  return { since, runs: later.length, runnerMs: later.reduce((sum, r) => sum + r.runnerMs, 0) };
}

/**
 * A repository's open responses, as those to act on and those that wait. In a quiet one two kinds don't wait: runs that
 * repeat a known answer, which cost the same whether anyone looks or not, and jobs that began to fail lately. Nobody changed
 * the code, so something outside did that, and a finished project can still be in use.
 */
export function openResponses(a, { policy, now }) {
  const open = a.responses.filter(r => !r.closedAt);
  if (!a.quiet) return { act: open, wait: [] };
  const lately = new Date(now - policy.quietDays * DAY).toISOString();
  const broke = new Set(a.red.flatMap(w => w.jobs.filter(j => j.since >= lately).map(j => `${w.workflow}: ${j.name}`)));
  const { act = [], wait = [] } = Object.groupBy(open, r => (r.finding === 'repeats' || (r.finding.endsWith('red') && broke.has(r.subject)) ? 'act' : 'wait'));
  return { act, wait };
}
