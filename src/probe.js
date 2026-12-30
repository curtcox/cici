/**
 * Looks for tests that are defects: flaky, dependent on other tests, or slow. It runs them more ways than
 * normal testing does, so it works to a time limit and goes on next time where it stopped.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ADAPTERS, runFiles } from './adapters.js';
import { readJson, replaceFile } from './files.js';
import { median } from './median.js';
import { bad, passed, worst } from './outcomes.js';
import { pool } from './pool.js';
import { fileKey } from './select.js';

const title = test => test.split(' > ').at(-1);

/**
 * Runs one file several times beside others. Tests with one steady answer are checked for depending on their
 * neighbours; those without are kept in `mixed`, to be looked at when nothing else runs.
 */
async function repeatFile({ suite, file, key }, { root, policy, run, found }) {
  const go = options => run(suite, [file], { parallel: 1, ...options }), runs = [];
  for (let i = 0; i < policy.probeRepeats; i++) runs.push(await go());
  const steady = new Map();
  for (const [test, list] of Map.groupBy(runs.flat(), r => r.test)) {
    const failures = list.filter(bad).length, passes = list.filter(passed).length;
    found.probed.add(test);
    if (failures && passes) { found.mixed.push({ suite, file, key, test, failures, runs: list.length }); continue; }
    if (passes || failures) steady.set(test, passes ? 'passed' : 'failed');
    const ms = Math.round(median(list.map(r => r.ms ?? 0)));
    if (ms >= policy.slowTestMs) found.add({ finding: 'slow', suite: suite.name, file, test, ms, detail: `takes ${ms} ms` });
  }
  found.steady.set(key, steady);
  if (steady.size < 2) return;
  for (const f of await dependent({ go, suite, steady, order: runs[0].map(r => r.test), policy })) {
    found.add({ finding: 'order-dependent', suite: suite.name, file, ...f, state: sharedState(join(root, file), f.test, f.needs ?? f.brokenBy) });
  }
}

/**
 * Tells flaky tests from those that only collide with others. With nothing else running, a flaky test still fails
 * sometimes. Twice the repeats, because here passing is what has to be convincing.
 */
async function repeatAlone({ root, policy, run, found }) {
  const times = 2 * policy.probeRepeats;
  for (const tests of Map.groupBy(found.mixed, m => m.key).values()) {
    const [{ suite, file }] = tests, unseen = new Set(tests.map(t => t.test));
    for (let i = 0; i < times && unseen.size; i++) for (const r of await run(suite, [file], { parallel: 1 })) if (bad(r)) unseen.delete(r.test);
    for (const { test, failures, runs } of tests) {
      const common = { suite: suite.name, file, test, failed: failures, runs };
      found.add(unseen.has(test)
        ? { finding: 'collides', ...common, detail: `failed ${failures} of ${runs} runs beside other test files, and none of ${times} by itself`, state: sharedOutside(root, file, found.files) }
        : { finding: 'flaky', ...common, detail: `failed ${failures} of ${runs} runs of identical code, and again with nothing else running` });
    }
  }
}

/** Runs everything at once. Files that pass by themselves but not now share something outside their own process. */
async function runTogether(all, suites, { root, policy, run, found }) {
  const batches = suites.flatMap(suite => {
    const mine = all.filter(x => x.suite === suite && found.steady.has(x.key)).map(x => x.file);
    return ADAPTERS[suite.adapter].oneFileEach ? mine.map(f => ({ suite, files: [f] })) : mine.length ? [{ suite, files: mine }] : [];
  });
  await pool(batches, policy.parallelRuns * 2, async ({ suite, files }) => {
    for (const { file, test } of (await run(suite, files)).filter(bad)) {
      if (found.steady.get(fileKey(suite.name, file))?.get(test) !== 'passed' || found.has(suite.name, test)) continue;
      found.add({ finding: 'collides', suite: suite.name, file, test, detail: 'passes by itself and fails beside other test files', state: sharedOutside(root, file, found.files) });
    }
  });
}

/** What a probe has seen so far. */
function findings(log) {
  const list = [], probed = new Set();
  return {
    list, probed, steady: new Map(), mixed: [], files: [],
    add(f) { list.push(f); log(`${f.finding}: ${f.test}\n  ${f.detail}${f.state?.length ? `. Perhaps through: ${f.state.join(', ')}` : ''}`); },
    has: (suite, test) => list.some(f => f.suite === suite && f.test === test),
    independent() {
      const dependent = new Set(list.filter(f => f.finding === 'order-dependent' || f.finding === 'collides').map(f => f.test));
      return [...probed].filter(t => !dependent.has(t)).length;
    }
  };
}

/**
 * Whose turn it is: first the file that was looked at longest ago. A new machine in CI doesn't know when that was, so there the
 * order is another one each time. In a fixed order, the files after the time limit would never have their turn.
 */
export function turns(last, at) {
  return key => `${last[key] ?? '0'} ${createHash('sha256').update(`${at}\n${key}`).digest('hex')}`;
}

/** @returns {Promise<{at: string, scope: 'selected' | 'full', probed: number, independent: number, files: string[], left: number, findings: object[]}>} */
export async function probe({ config, state, minutes = config.policy.probeMinutes, files: onlyFiles, signal, log = () => {}, now = Date.now() }) {
  if (!(minutes >= 0)) throw new Error('--minutes needs a number');
  const { root, policy } = config, suites = config.suites.filter(s => !s.always), end = performance.now() + minutes * 60_000;
  const memory = join(state.dir, 'probed.json'), last = readJson(memory) ?? {}, at = new Date(now).toISOString(), found = findings(log);
  /** One result for each test's name. */
  const run = async (suite, files, options) => {
    const { results } = await runFiles({ root, suite, files, timeout: policy.fileTimeoutMs, signal, ...options });
    signal?.throwIfAborted();
    return [...Map.groupBy(results, r => r.test).values()].map(worst);
  };
  const all = suites.flatMap(suite => suite.files.map(file => ({ suite, file, key: fileKey(suite.name, file) })))
    .filter(x => !onlyFiles || onlyFiles.includes(x.file));
  const rank = turns(last, at);
  all.sort((a, b) => (rank(a.key) < rank(b.key) ? -1 : 1));
  if (onlyFiles && !all.length) throw new Error(`No suite has the file ${onlyFiles.join(', ')}`);

  await pool(all, policy.parallelRuns, async item => {
    if (performance.now() > end) return;
    await repeatFile(item, { root, policy, run, found });
    last[item.key] = at;
    found.files.push(item.file);
  });
  await repeatAlone({ root, policy, run, found });
  if (performance.now() < end) await runTogether(all, suites, { root, policy, run, found });
  replaceFile(memory, JSON.stringify(last));
  return { at, scope: onlyFiles ? 'selected' : 'full', probed: found.probed.size, independent: found.independent(), files: found.files, left: all.length - found.files.length, findings: found.list };
}

/** Tests whose result depends on which others ran first, and which one that is. */
async function dependent({ go, suite, steady, order, policy }) {
  const suspects = new Set([...steady].filter(([, o]) => o === 'failed').map(([t]) => t)), tests = order.filter(t => steady.has(t));
  const { canShuffle } = ADAPTERS[suite.adapter];
  if (canShuffle) {
    for (let seed = 1; seed <= policy.probeShuffles; seed++) for (const r of await go({ seed })) if (steady.get(r.test) === 'passed' && bad(r)) suspects.add(r.test);
  } else tests.slice(1).forEach(t => suspects.add(t));
  const found = [];
  for (const test of suspects) {
    // A test that ran before and is skipped now was not selected, which says nothing about it.
    const after = async others => (await go({ only: [...others, test] })).find(r => r.test === test && r.outcome !== 'skipped');
    const passesInFile = steady.get(test) === 'passed', single = await after([]);
    const asInFile = async others => passed(await after(others)) === passesInFile;
    // Without a result, the name could not be selected by itself, which proves nothing.
    if (!single || passed(single) === passesInFile) {
      if (single && passesInFile && canShuffle) found.push({ test, detail: 'passes by itself and in the usual order, and fails in some others' });
      continue;
    }
    // Halve the tests that ran before it until one is left that makes the difference.
    let others = tests.slice(0, tests.indexOf(test));
    while (others.length > 1) {
      const half = others.slice(0, others.length >> 1), rest = others.slice(others.length >> 1);
      if (await asInFile(half)) others = half;
      else if (await asInFile(rest)) others = rest;
      else break;
    }
    const names = others.map(title).join('", "');
    found.push(passesInFile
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
function sharedState(path, test, others = []) {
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
