/** Runs the tests a change could break, likeliest failures first, and says what was and was not run. */
import { graph as readGraph } from './graph.js';
import { runFiles, ADAPTERS } from './adapters.js';
import { digester, history, snapshotTree } from './local.js';
import { bad, passed } from './outcomes.js';
import { changedFiles, fileKey, select } from './select.js';
import { DAY } from './time.js';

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

/** Earlier results that still stand, and the test files that have to run. */
function reuse(wanted, digestOf, byDigest, { fresh, at }) {
  const reused = [], toRun = [];
  for (const w of wanted) {
    const same = byDigest.get(digestOf(w.suite, w.file));
    // A result that has ever differed on these inputs is no evidence, so it is never reused.
    if (fresh || !same?.passed || same.failed) { toRun.push(w); continue; }
    for (const r of same.passed.results) reused.push({ ...r, outcome: r.outcome === 'passed' ? 'reused' : r.outcome, reusedFrom: r.at, at });
  }
  return { reused, toRun };
}

/**
 * Runs the files of failures again, to tell a flaky test from a broken one. The whole file, not only the test, so
 * one that needs its neighbours is not called flaky. Changes the outcome of those that are.
 */
async function confirm(failing, fileOf, runFile, times) {
  for (const [file, mine] of Map.groupBy(failing, fileOf)) for (let i = 0; i < times; i++) {
    const again = await runFile(file);
    // A process that failed for no test's fault is flaky if a second one works.
    const clean = again.length > 0 && !again.some(bad);
    for (const r of mine) if (clean || passed(again.find(s => s.test === r.test))) r.outcome = 'flaky';
  }
}

function logFailures(failing, output, holding, log) {
  if (!failing.length) return;
  for (const r of failing) log(`${r.outcome.toUpperCase()}  ${r.test}${holding.has(r.test) ? ` (quarantined, ${holding.get(r.test)})` : ''}${r.why ? `\n  ${r.why}` : ''}`);
  log(output.trimEnd().split('\n').slice(-30).join('\n'));
}

/**
 * @param {{config: object, state: object, base?: string, scope?: 'selected' | 'full', fresh?: boolean}} options
 *   "full" runs the selected tests first and then the ones left out, which shows what selection would have missed.
 */
export async function runTests({ config, state, base = config.base, scope = 'selected', fresh = false, commit = null, log = () => {}, signal, now = Date.now() }) {
  const { root, repo, suites, policy } = config, start = performance.now(), at = new Date(now).toISOString();
  const graph = readGraph(root, repo), digest = digester({ root, graph, repo }), past = history(state.read());
  const holding = quarantined(config.quarantine, policy, now);
  const changed = changedFiles(root, base), choice = select({ changed, suites, graph, repo, history: past.byFile });

  const wanted = [...choice.selected, ...(scope === 'full' ? choice.left : [])], byName = new Map(suites.map(s => [s.name, s]));
  const digests = new Map(wanted.map(w => [fileKey(w.suite, w.file), digest(byName.get(w.suite), w.file)]));
  const digestOf = (suite, file) => digests.get(fileKey(suite, file)) ?? null;
  const { reused: results, toRun } = reuse(wanted, digestOf, past.byDigest, { fresh, at });

  let firstFailureMs = null;
  const runBatch = async ({ suite, files }) => {
    const go = list => runFiles({ root, suite, files: list, timeout: policy.fileTimeoutMs, signal });
    const { results: found, output } = await go(files);
    const failing = found.filter(bad);
    if (failing.length && !signal?.aborted) firstFailureMs ??= Math.round(performance.now() - start);
    await confirm(failing, r => r.file ?? files[0], async file => (await go([file])).results, policy.confirmRuns);
    // What was stopped halfway is not a result: a flaky test could be kept as a broken one.
    if (signal?.aborted) return;
    // Someone may have edited a file during the run. Then nobody knows which version was tested, so it is not reusable.
    const after = digester({ root, graph, repo }), still = new Set(files.filter(f => after(suite, f) === digestOf(suite.name, f)));
    const kept = found.map(r => {
      const file = r.file ?? (files.length === 1 ? files[0] : null);
      return { at, suite: suite.name, ...r, file, digest: still.has(file) ? digestOf(suite.name, file) : null };
    });
    results.push(...kept);
    state.add(kept);
    logFailures(failing, output, holding, log);
  };
  const chosen = new Set(choice.selected.map(w => fileKey(w.suite, w.file))), isChosen = x => chosen.has(fileKey(x.suite, x.file));
  await pool(batches(toRun.filter(isChosen), suites, policy), policy.parallelRuns, runBatch);
  await pool(batches(toRun.filter(w => !isChosen(w)), suites, policy), policy.parallelRuns, runBatch);

  const failed = results.filter(r => bad(r) && !holding.has(r.test));
  return {
    at, commit, tree: snapshotTree(root), base, scope, ms: Math.round(performance.now() - start), firstFailureMs,
    env: { os: process.platform, node: process.versions.node },
    selection: { changed: changed.length, all: choice.all, selected: choice.selected, left: choice.left.length, missed: failed.filter(r => r.outcome !== 'flaky' && !isChosen(r)).map(r => r.test) },
    results: results.map(r => ({ ...r, ...(holding.has(r.test) && { quarantined: holding.get(r.test) }) })),
    failed: failed.map(r => r.test), finished: !signal?.aborted
  };
}

/** One honest paragraph. What was not run, or passed earlier, is never called passed. */
export function summary(run) {
  const n = o => run.results.filter(r => !r.quarantined && r.outcome === o).length;
  const parts = [[n('passed'), 'passed'], [n('reused'), 'passed earlier on the same inputs'], [n('failed') + n('error'), 'FAILED'], [n('flaky'), 'FLAKY (failed, then passed)'], [n('skipped'), 'skipped'], [run.results.filter(r => r.quarantined).length, 'quarantined']];
  const lines = [`${parts.filter(([k]) => k).map(([k, w]) => `${k} ${w}`).join(', ') || 'No tests ran'}. ${(run.ms / 1000).toFixed(1)} s.`];
  if (run.scope !== 'full' && run.selection.left) lines.push(`${run.selection.left} test files not run: nothing they use differs from ${/^[0-9a-f]{40,}$/.test(run.base) ? run.base.slice(0, 8) : run.base}.`);
  if (run.selection.missed.length) lines.push(`Selection would have missed: ${run.selection.missed.join('; ')}`);
  if (!run.finished) lines.push('Stopped before the end, so this is not a full answer.');
  return lines.join('\n');
}
