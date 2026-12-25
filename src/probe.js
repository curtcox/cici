/**
 * Looks for tests that are defects: flaky, dependent on other tests, or slow. It runs them more ways than
 * normal testing does, so it works to a time limit and goes on next time where it stopped.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ADAPTERS, runFiles } from './adapters.js';
import { bad } from './local.js';
import { pool } from './run.js';

const title = test => test.split(' > ').slice(1).join(' > ').split(' > ').at(-1);
const outcomes = runs => Map.groupBy(runs.flat(), r => r.test);
const passed = r => r?.outcome === 'passed';

/** @returns {Promise<{at: string, probed: number, independent: number, files: number, left: number, findings: object[]}>} */
export async function probe({ config, state, minutes, files: onlyFiles, log = () => {}, now = Date.now() }) {
  const { root, suites, policy } = config, end = performance.now() + (minutes ?? policy.probeMinutes) * 60_000;
  const memory = join(state.dir, 'probed.json'), last = existsSync(memory) ? JSON.parse(readFileSync(memory, 'utf8')) : {};
  const all = suites.filter(s => !s.always).flatMap(suite => suite.files.map(file => ({ suite, file, key: `${suite.name}\n${file}` })))
    .filter(x => !onlyFiles || onlyFiles.includes(x.file)).sort((a, b) => ((last[a.key] ?? '') < (last[b.key] ?? '') ? -1 : 1));
  const findings = [], alone = new Map();
  const seen = { probed: new Set(), dependent: new Set() }, done = [], mixed = [];
  const add = f => { findings.push(f); log(`${f.finding}: ${f.test}\n  ${f.detail}${f.state?.length ? `. Perhaps through: ${f.state.join(', ')}` : ''}`); };

  await pool(all, policy.parallelRuns, async ({ suite, file, key }) => {
    if (performance.now() > end) return;
    const go = async options => (await runFiles({ root, suite, files: [file], timeout: policy.fileTimeoutMs, parallel: 1, ...options })).results;
    const runs = [];
    for (let i = 0; i < policy.probeRepeats; i++) runs.push(await go());
    const byTest = outcomes(runs), order = runs[0].map(r => r.test), steady = new Map();
    for (const [test, list] of byTest) {
      const failures = list.filter(bad).length, passes = list.filter(passed).length;
      seen.probed.add(test);
      if (failures && passes) { mixed.push({ suite, file, test, failures, runs: list.length }); continue; }
      if (passes || failures) steady.set(test, passes ? 'passed' : 'failed');
      const ms = list.map(r => r.ms ?? 0).sort((a, b) => a - b)[list.length >> 1];
      if (ms >= policy.slowTestMs) add({ finding: 'slow', suite: suite.name, file, test, ms, detail: `takes ${ms} ms` });
    }
    alone.set(key, steady);
    if (steady.size > 1) for (const f of await dependent({ go, suite, steady, order, policy })) {
      seen.dependent.add(f.test);
      add({ finding: 'order-dependent', suite: suite.name, file, ...f, state: sharedState(join(root, file), f.test, f.needs ?? f.brokenBy) });
    }
    last[key] = new Date(now).toISOString();
    done.push(file);
  });

  // The files above ran beside each other. With nothing else running, a flaky test still fails sometimes, and
  // one that only collides does not. Twice the repeats, because here passing is what has to be convincing.
  for (const { suite, file, tests } of [...Map.groupBy(mixed, m => m.file)].map(([file, tests]) => ({ suite: tests[0].suite, file, tests }))) {
    const quiet = new Map(tests.map(t => [t.test, 0])), times = 2 * policy.probeRepeats;
    for (let i = 0; i < times && [...quiet.values()].includes(0); i++) {
      for (const r of (await runFiles({ root, suite, files: [file], timeout: policy.fileTimeoutMs, parallel: 1 })).results) if (bad(r) && quiet.has(r.test)) quiet.set(r.test, quiet.get(r.test) + 1);
    }
    for (const t of tests) {
      const common = { suite: suite.name, file, test: t.test, failed: t.failures, runs: t.runs };
      if (quiet.get(t.test)) add({ finding: 'flaky', ...common, detail: `failed ${t.failures} of ${t.runs} runs of identical code, and again with nothing else running` });
      else { seen.dependent.add(t.test); add({ finding: 'collides', ...common, detail: `failed ${t.failures} of ${t.runs} runs beside other test files, and none of ${times} by itself`, state: sharedOutside(root, file, done) }); }
    }
  }

  // Files that pass by themselves but not beside each other share something outside their own process.
  if (performance.now() < end) {
    const together = await pool(suites.filter(s => !s.always).flatMap(suite => {
      const mine = all.filter(x => x.suite === suite && alone.has(x.key)).map(x => x.file);
      return ADAPTERS[suite.adapter].oneFileEach ? mine.map(f => ({ suite, files: [f] })) : mine.length ? [{ suite, files: mine }] : [];
    }), policy.parallelRuns * 2, async ({ suite, files }) => (await runFiles({ root, suite, files, timeout: policy.fileTimeoutMs })).results.map(r => ({ ...r, suite: suite.name })));
    for (const r of together.flat().filter(bad)) {
      if (alone.get(`${r.suite}\n${r.file}`)?.get(r.test) !== 'passed' || findings.some(f => f.test === r.test)) continue;
      seen.dependent.add(r.test);
      add({ finding: 'collides', suite: r.suite, file: r.file, test: r.test, detail: 'passes by itself and fails beside other test files', state: sharedOutside(root, r.file, done) });
    }
  }
  writeFileSync(memory, JSON.stringify(last));
  return { at: new Date(now).toISOString(), probed: seen.probed.size, independent: [...seen.probed].filter(t => !seen.dependent.has(t)).length, files: done, left: all.length - done.length, findings };
}

/** Tests whose result depends on which others ran first, and which one that is. */
async function dependent({ go, suite, steady, order, policy }) {
  const suspects = new Set([...steady].filter(([, o]) => o === 'failed').map(([t]) => t)), tests = order.filter(t => steady.has(t));
  if (ADAPTERS[suite.adapter].canShuffle) {
    for (let seed = 1; seed <= policy.probeShuffles; seed++) for (const r of await go({ seed })) if (steady.get(r.test) === 'passed' && bad(r)) suspects.add(r.test);
  } else tests.slice(1).forEach(t => suspects.add(t));
  const found = [];
  for (const test of suspects) {
    const outcome = async others => (await go({ only: [...others, test] })).find(r => r.test === test)?.outcome;
    const inFile = steady.get(test), single = await outcome([]);
    // Undefined means the name could not be selected by itself, which proves nothing.
    if (single === undefined || (single === 'passed') === (inFile === 'passed')) {
      if (single === 'passed' && inFile === 'passed' && ADAPTERS[suite.adapter].canShuffle) found.push({ test, detail: 'passes by itself and in the usual order, and fails in some others' });
      continue;
    }
    // Halve the tests that ran before it until one is left that makes the difference.
    let others = tests.slice(0, tests.indexOf(test));
    while (others.length > 1) {
      const half = others.slice(0, others.length >> 1), rest = others.slice(others.length >> 1);
      if (((await outcome(half)) === 'passed') === (inFile === 'passed')) others = half;
      else if (((await outcome(rest)) === 'passed') === (inFile === 'passed')) others = rest;
      else break;
    }
    const names = others.map(title).join('", "');
    found.push(inFile === 'passed'
      ? { test, needs: others, detail: `fails by itself; needs "${names}" to run first` }
      : { test, brokenBy: others, detail: `passes by itself; broken by "${names}" running first` });
  }
  return found;
}

/** The part of a test file that belongs to one test: from its title to the next test. */
function body(source, test) {
  const at = source.indexOf(title(test));
  if (at < 0) return '';
  const next = source.slice(at).search(/\n\s*(?:test|it|describe)(?:\.\w+)?\s*\(/);
  return next < 0 ? source.slice(at) : source.slice(at, at + next);
}
/** Names declared outside the tests that both of two tests use. A guess from the text, and reported as one. */
export function sharedState(path, test, others = []) {
  let source;
  try { source = readFileSync(path, 'utf8'); } catch { return []; }
  const names = [...source.matchAll(/^(?:export\s+)?(?:let|var|const)\s+(\w+)/gm)].map(m => m[1]);
  const uses = (text, name) => new RegExp(`\\b${name}\\b`).test(text), mine = body(source, test);
  return names.filter(n => uses(mine, n) && others.some(o => uses(body(source, o), n)));
}
/** Files, ports and environment names that this test file and another both mention. */
function sharedOutside(root, file, others) {
  const marks = f => {
    try { return new Set(readFileSync(join(root, f), 'utf8').match(/process\.env\.\w+|(?<=['"`])[^'"`\s]*\/[^'"`\s]+(?=['"`])|(?<=listen\(\s*)\d+|(?<=['"`])[\w-]+\.(?:txt|json|db|sqlite|lock|log)(?=['"`])/g) ?? []); } catch { return new Set(); }
  };
  const mine = [...marks(file)].filter(m => !/^(node:|\.{1,2}\/.*\.[cm]?[jt]sx?$)/.test(m));
  return others.filter(o => o !== file).flatMap(o => { const theirs = marks(o); return mine.filter(m => theirs.has(m)).map(m => `${m} (also in ${o})`); }).slice(0, 5);
}
