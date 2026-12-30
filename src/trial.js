/**
 * Tries a change: does the test suite answer sooner with it, and still check as much? The two versions take turns on one
 * machine, because the same job's time varies by a third from one CI run to the next, which hides any ordinary improvement.
 */
import { mkdirSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { commitOf } from './commits.js';
import { withCheckout } from './checkout.js';
import { git } from './git.js';
import { localState } from './local.js';
import { median } from './median.js';
import { bad, passed } from './outcomes.js';
import { runTests } from './run.js';
import { readConfig } from './suites.js';

/** Six pairs that all agree have a 3% chance of being luck. Five have 6%, so they could never show anything. */
const FEWEST = 6, MOST = 16, LUCK = 0.05;

/**
 * How two versions compare, from pairs of times. `luck` is how often a difference this large would come up if the
 * versions were equal: then each pair could as well have come out the other way round, so every way is tried.
 * @param {[number, number][]} pairs before and after
 */
export function compare(pairs) {
  const steps = pairs.map(([before, after]) => Math.log(after / before)), seen = Math.abs(steps.reduce((a, b) => a + b, 0)) - 1e-9;
  let asLarge = 0;
  for (let way = 0; way < 2 ** steps.length; way++) if (Math.abs(steps.reduce((sum, s, i) => sum + (way >> i & 1 ? s : -s), 0)) >= seen) asLarge++;
  return { change: Math.exp(median(steps)) - 1, luck: asLarge / 2 ** steps.length };
}

/** A test's name without its file, so moving it loses nothing. */
const title = r => (r.file && r.test.startsWith(`${r.file} > `) ? r.test.slice(r.file.length + 3) : r.test);
const count = names => names.reduce((n, x) => n.set(x, (n.get(x) ?? 0) + 1), new Map());

/** What the change stopped checking, or broke. Tests that failed before it as well say nothing about it. */
export function lost(before, after) {
  const names = (run, is) => run.filter(is).map(title), had = count(names(before[0], passed)), has = count(names(after[0], r => passed(r) || bad(r)));
  const failing = runs => new Set(runs.flatMap(run => names(run, bad))), old = failing(before);
  return {
    missing: [...had].filter(([name, n]) => (has.get(name) ?? 0) < n).map(([name]) => name),
    failing: [...failing(after)].filter(name => !old.has(name))
  };
}

/** Only "better" is worth keeping. */
export function verdict({ missing, failing, change, luck }, minGain) {
  if (missing.length || failing.length) return 'checks less';
  if (luck >= LUCK) return 'no difference seen';
  return change > 0 ? 'worse' : change <= -minGain ? 'better' : 'too small';
}

/** @returns {Promise<object>} the trial: what was tried, every time measured, and what follows */
export async function tryChange({ root, commit: ref = 'HEAD', expected, why, policy, pairs = policy.tryPairs, now = Date.now(), signal, log = () => {}, test = runTests }) {
  if (!(expected < 0 && expected > -100) || !why) throw new Error('What should it gain, and why? Say so before measuring: --expect=-20% --why <reason>');
  if (!Number.isInteger(pairs) || pairs < FEWEST || pairs > MOST) throw new Error(`--pairs needs a number from ${FEWEST} to ${MOST}`);
  const commit = commitOf(root, ref), base = commitOf(root, `${commit}^`);
  const runs = { before: [], after: [] };
  await withCheckout(root, base, (old, outside) => withCheckout(root, commit, async changed => {
    const go = async (side, work) => {
      const state = join(outside, 'state');
      mkdirSync(state, { recursive: true });
      const run = await test({ config: readConfig(work), state: localState(state), base: 'HEAD', scope: 'full', fresh: true, signal });
      signal?.throwIfAborted();
      runs[side].push(run);
      log(`${side.padEnd(6)} ${(run.ms / 1000).toFixed(2)} s${run.failed.length ? `, failed: ${run.failed.join('; ')}` : ''}`);
    };
    // The first pair only fills the file caches. Who goes first changes each time, so a machine that slows down favours neither.
    for (let i = 0; i <= pairs; i++) {
      const turns = [['before', old], ['after', changed]];
      for (const [side, work] of i % 2 ? turns : turns.reverse()) await go(side, work);
    }
  }));
  const results = side => runs[side].map(r => r.results), times = side => runs[side].slice(1).map(r => r.ms), [before, after] = [times('before'), times('after')];
  const found = { ...lost(results('before'), results('after')), ...compare(before.map((ms, i) => [ms, after[i]])) };
  return {
    at: new Date(now).toISOString(), commit, base, subject: git(root, 'show', '-s', '--format=%s', commit), expected: expected / 100, why,
    measure: 'time of all tests', before, after, ...found, verdict: verdict(found, policy.tryMinGain),
    env: { os: process.platform, node: process.versions.node, processors: availableParallelism() }
  };
}

const percent = x => `${x > 0 ? '+' : ''}${(x * 100).toFixed(1)}%`;
export function describeTrial(t) {
  return [
    `${t.verdict.toUpperCase()}  ${t.commit.slice(0, 8)} ${t.subject}`,
    `  ${t.measure}: ${percent(t.change)}, expected ${percent(t.expected)}. Median ${(median(t.before) / 1000).toFixed(2)} s, then ${(median(t.after) / 1000).toFixed(2)} s, in ${t.before.length} pairs`,
    `  If it made no difference, one this large would come up ${(t.luck * 100).toFixed(1)}% of the time`,
    ...t.missing.map(name => `  No longer run: ${name}`), ...t.failing.map(name => `  Now fails: ${name}`)
  ].join('\n');
}
