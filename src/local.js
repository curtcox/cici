/** What this checkout already knows: earlier results and the exact inputs they were for. Kept inside .git, never committed. */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { shared } from './select.js';

const git = (root, args, env) => execFileSync('git', args, { cwd: root, encoding: 'utf8', env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 28 }).trim();
const KEEP = 50_000;
export const bad = r => r.outcome === 'failed' || r.outcome === 'error' || r.outcome === 'flaky';

/** The tree git would commit now, with uncommitted and new files, without touching the user's index. */
export function snapshotTree(root) {
  const dir = stateDir(root), index = join(dir, `index-${process.pid}`);
  try {
    const own = resolve(root, git(root, ['rev-parse', '--git-path', 'index']));
    // Starting from the real index lets git skip files it already knows.
    if (existsSync(own)) writeFileSync(index, readFileSync(own));
    git(root, ['add', '-A'], { GIT_INDEX_FILE: index });
    return git(root, ['write-tree'], { GIT_INDEX_FILE: index });
  } finally { rmSync(index, { force: true }); }
}
export function stateDir(root) {
  const dir = resolve(root, git(root, ['rev-parse', '--git-path', 'cici']));
  mkdirSync(dir, { recursive: true });
  return dir;
}

/** @param {string} dir where results are kept */
export function localState(dir) {
  const file = join(dir, 'results.ndjson');
  const read = () => (existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).flatMap(line => {
    // Half-written lines are lost work, not lost evidence: the test just runs again.
    try { return [JSON.parse(line)]; } catch { return []; }
  }) : []);
  return {
    dir, read,
    add(results) {
      const all = [...read(), ...results].slice(-KEEP);
      const temporary = `${file}.${process.pid}`;
      writeFileSync(temporary, all.map(r => `${JSON.stringify(r)}\n`).join(''));
      renameSync(temporary, file);
    }
  };
}

/** Summaries by suite and file, for ordering and for reuse. */
export function history(results) {
  const byFile = new Map(), byDigest = new Map();
  for (const run of Map.groupBy(results, r => `${r.suite}\n${r.file}\n${r.at}`).values()) {
    const { suite, file, at, digest } = run[0], key = `${suite}\n${file}`, failing = run.some(bad);
    const seen = byFile.get(key) ?? {};
    byFile.set(key, { failing, lastFailed: failing ? at : seen.lastFailed, ms: run.reduce((s, r) => s + (r.ms ?? 0), 0) });
    if (!digest) continue;
    const same = byDigest.get(digest) ?? { passed: null, failed: null };
    if (failing) same.failed = at; else same.passed = { at, results: run };
    byDigest.set(digest, same);
  }
  return { byFile, byDigest };
}

/**
 * Names the exact inputs of a test file, or null when they cannot be known. Two equal digests mean the same test
 * code, the same code under it, the same dependencies and settings, and the same kind of machine.
 */
export function digester({ root, graph, repo }) {
  const hashes = new Map();
  const hash = file => {
    if (!hashes.has(file)) hashes.set(file, existsSync(join(root, file)) ? createHash('sha256').update(readFileSync(join(root, file))).digest('hex') : 'missing');
    return hashes.get(file);
  };
  const always = [...shared(graph, repo).keys()];
  return (suite, file) => {
    const reach = graph.closure(file);
    if (suite.always || reach.open) return null;
    const { files, ...settings } = suite, sum = createHash('sha256');
    sum.update(JSON.stringify([process.version, process.platform, process.arch, settings]));
    for (const f of [...new Set([...always, ...reach.files.keys()])].sort()) sum.update(`${f}\0${hash(f)}\n`);
    return `sha256:${sum.digest('hex')}`;
  };
}
