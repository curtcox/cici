/** Runs the tests a change could break, likeliest failures first, and says what was and was not run. */
import { graph as readGraph } from './graph.js';
import { runFiles, ADAPTERS } from './adapters.js';
import { bad, digester, history, snapshotTree } from './local.js';
import { changedFiles, select } from './select.js';

const DAY = 86_400_000;

/** Does `work` on every item, `width` at a time, in order of starting. */
export async function pool(items, width, work) {
  const queue = [...items.entries()], out = [];
  await Promise.all(Array.from({ length: Math.min(width, queue.length) }, async () => {
    for (let next; (next = queue.shift());) out[next[0]] = await work(next[1]);
  }));
  return out;
}

/** Groups files into processes: one each for runners that need it, otherwise a small first batch and the rest. */
export function batches(picked, suites, policy) {
  return suites.flatMap(suite => {
    const files = picked.filter(p => p.suite === suite.name).map(p => p.file);
    if (!files.length) return [];
    if (ADAPTERS[suite.adapter].oneFileEach || suite.always) return files.map(f => ({ suite, files: [f] }));
    const first = files.slice(0, policy.firstBatchFiles), rest = files.slice(policy.firstBatchFiles);
    return [{ suite, files: first }, ...(rest.length ? [{ suite, files: rest }] : [])];
  });
}

/** Quarantined tests still run, but neither pass nor fail anything until their time is up. */
export function quarantined(entries, policy, now) {
  const active = new Map();
  for (const q of entries ?? []) {
    if (!q.test || !q.task || !q.since || Number.isNaN(Date.parse(q.since))) throw new Error('cici.json: each quarantined test needs "test", "task" and "since"');
    if (now < Date.parse(q.since) + policy.quarantineDays * DAY) active.set(q.test, q.task);
  }
  return active;
}

/**
 * @param {{config: object, state: object, base?: string, scope?: 'selected' | 'full', fresh?: boolean}} options
 *   "full" runs the selected tests first and then the ones left out, which shows what selection would have missed.
 */
export async function runTests({ config, state, base = config.base, scope = 'selected', fresh = false, commit = null, log = () => {}, signal, now = Date.now() }) {
  const { root, repo, suites, policy } = config, start = performance.now();
  const graph = readGraph(root, repo), digest = digester({ root, graph, repo }), past = history(state.read());
  const holding = quarantined(config.quarantine, policy, now);
  const changed = changedFiles(root, base), choice = select({ changed, suites, graph, repo, history: past.byFile });
  const at = new Date(now).toISOString(), byName = new Map(suites.map(s => [s.name, s]));
  const wanted = [...choice.selected.map(s => ({ ...s, chosen: true })), ...(scope === 'full' ? choice.left.map(s => ({ ...s, chosen: false })) : [])];
  const results = [], toRun = [];
  const digests = new Map(wanted.map(w => [`${w.suite}\n${w.file}`, digest(byName.get(w.suite), w.file)]));
  const digestOf = (suite, file) => digests.get(`${suite}\n${file}`) ?? null;
  for (const w of wanted) {
    const same = past.byDigest.get(digestOf(w.suite, w.file));
    // A result that has ever differed on these inputs is no evidence, so it is never reused.
    if (!fresh && same?.passed && !same.failed) for (const r of same.passed.results) results.push({ ...r, outcome: r.outcome === 'passed' ? 'reused' : r.outcome, reusedFrom: r.at, at });
    else toRun.push(w);
  }
  let firstFailureMs = null;
  const chosen = new Set(wanted.filter(w => w.chosen).map(w => `${w.suite}\n${w.file}`));
  const runOne = async ({ suite, files }) => {
    const go = list => runFiles({ root, suite, files: list, timeout: policy.fileTimeoutMs, signal });
    const { results: found, output } = await go(files);
    const failing = found.filter(r => bad(r));
    if (failing.length) firstFailureMs ??= Math.round(performance.now() - start);
    // Run the whole file again, not only the test, so a test that needs its neighbours is not called flaky.
    const again = [...new Set(failing.map(r => r.file ?? files[0]))];
    for (const file of again) for (let i = 0; i < policy.confirmRuns; i++) {
      const second = (await go([file])).results;
      for (const r of failing) if ((r.file ?? files[0]) === file && second.find(s => s.test === r.test)?.outcome === 'passed') r.outcome = 'flaky';
      // A process that failed for no test's fault is flaky if a second one works.
      if (second.length && !second.some(bad)) for (const r of failing) if ((r.file ?? files[0]) === file) r.outcome = 'flaky';
    }
    // What was stopped halfway is not a result: a flaky test could be kept as a broken one.
    if (signal?.aborted) return;
    // Someone may have edited a file during the run. Then nobody knows which version was tested, so it is not reusable.
    const after = digester({ root, graph, repo }), still = new Map(files.map(f => [f, after(suite, f) === digestOf(suite.name, f)]));
    const kept = found.map(r => {
      const file = r.file ?? (files.length === 1 ? files[0] : null);
      return { at, suite: suite.name, ...r, file, digest: file && still.get(file) ? digestOf(suite.name, file) : null };
    });
    results.push(...kept);
    state.add(kept);
    for (const r of failing) log(`${r.outcome.toUpperCase()}  ${r.test}${holding.has(r.test) ? ` (quarantined, ${holding.get(r.test)})` : ''}${r.why ? `\n  ${r.why}` : ''}`);
    if (failing.length) log(output.trimEnd().split('\n').slice(-30).join('\n'));
  };
  const picked = part => batches(toRun.filter(w => w.chosen === part), suites, policy);
  await pool(picked(true), policy.parallelRuns, runOne);
  await pool(picked(false), policy.parallelRuns, runOne);

  const counts = r => bad(r) && !holding.has(r.test);
  const missed = results.filter(r => counts(r) && r.outcome !== 'flaky' && !chosen.has(`${r.suite}\n${r.file}`));
  return {
    at, commit, tree: snapshotTree(root), base, scope, ms: Math.round(performance.now() - start), firstFailureMs,
    env: { os: process.platform, node: process.versions.node },
    selection: { changed: changed.length, all: choice.all, selected: choice.selected.map(({ suite, file, why, path }) => ({ suite, file, why, ...(path && { path }) })), left: choice.left.length, missed: missed.map(r => r.test) },
    results: results.map(r => ({ ...r, ...(holding.has(r.test) && { quarantined: holding.get(r.test) }) })),
    failed: results.filter(counts).map(r => r.test), finished: !signal?.aborted
  };
}

/** One honest paragraph. What was not run, or passed earlier, is never called passed. */
export function summary(run) {
  const n = o => run.results.filter(r => !r.quarantined && r.outcome === o).length;
  const parts = [[n('passed'), 'passed'], [n('reused'), 'passed earlier on the same inputs'], [n('failed') + n('error'), 'FAILED'], [n('flaky'), 'FLAKY (failed, then passed)'], [n('skipped'), 'skipped'], [run.results.filter(r => r.quarantined).length, 'quarantined']];
  const lines = [`${parts.filter(([k]) => k).map(([k, w]) => `${k} ${w}`).join(', ') || 'No tests ran'}. ${(run.ms / 1000).toFixed(1)} s.`];
  if (run.scope !== 'full' && run.selection.left) lines.push(`${run.selection.left} test files not run: nothing they use differs from ${run.base}.`);
  if (run.selection.missed.length) lines.push(`Selection would have missed: ${run.selection.missed.join('; ')}`);
  if (!run.finished) lines.push('Stopped before the end, so this is not a full answer.');
  return lines.join('\n');
}
