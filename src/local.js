/** What this checkout already knows: earlier results and the exact inputs they were for. Kept inside .git, never committed. */
import { createHash } from 'node:crypto';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, utimesSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { readRecords, recordLines, replaceFile } from './files.js';
import { git, gitRaw } from './git.js';
import { bad } from './outcomes.js';
import { fileKey, shared } from './select.js';

const MAX_BYTES = 32 * 1024 * 1024;

/** The tree git would commit now, with uncommitted and new files, without touching the user's index. */
export function snapshotTree(root) {
  const dir = stateDir(root), index = join(dir, `index-${process.pid}`);
  try {
    const own = resolve(root, git(root, 'rev-parse', '--git-path', 'index'));
    // Starting from the real index lets git skip files it already knows.
    if (existsSync(own)) {
      copyFileSync(own, index);
      // Git compares files by the second, and looks closer at those as new as its index. A copy that seems newer hides their last edit.
      const second = Math.floor(statSync(own).mtimeMs / 1000);
      utimesSync(index, second, second);
    }
    gitRaw(root, ['add', '-A'], { GIT_INDEX_FILE: index });
    return gitRaw(root, ['write-tree'], { GIT_INDEX_FILE: index }).trim();
  } finally { rmSync(index, { force: true }); }
}
export function stateDir(root) {
  const dir = resolve(root, git(root, 'rev-parse', '--git-path', 'cici'));
  mkdirSync(dir, { recursive: true });
  return dir;
}

/** @param {string} dir where results are kept */
export function localState(dir, { maxBytes = MAX_BYTES } = {}) {
  const file = join(dir, 'results.ndjson');
  const read = () => readRecords(file).flatMap(line => {
    // Damaged lines are lost work, not lost evidence: the test just runs again.
    try { return [JSON.parse(line)]; } catch { return []; }
  });
  /** Added at the end, so two runs at the same time, or one that is stopped, can't undo what the other wrote. */
  const add = results => {
    appendFileSync(file, recordLines(results));
    if (statSync(file).size <= maxBytes) return;
    const all = read();
    replaceFile(file, recordLines(all.slice(all.length >> 1)));
  };
  return { dir, read, add };
}

/** Summaries by suite and file, for ordering and for reuse. */
export function history(results) {
  const byFile = new Map(), byDigest = new Map();
  for (const run of Map.groupBy(results, r => `${fileKey(r.suite, r.file)}\n${r.at}`).values()) {
    const { suite, file, at, digest } = run[0], key = fileKey(suite, file), failing = run.some(bad);
    const seen = byFile.get(key) ?? {};
    byFile.set(key, { failing, lastFailed: failing ? at : seen.lastFailed, ms: run.reduce((s, r) => s + (r.ms ?? 0), 0) });
    if (!digest) continue;
    const same = byDigest.get(digest) ?? { passed: null, failed: null };
    if (failing) same.failed = at; else same.passed = { at, results: run };
    byDigest.set(digest, same);
  }
  return { byFile, byDigest };
}

/** Variables that change how a program runs without its code naming them. None of them holds a secret. */
const AMBIENT = ['NODE_ENV', 'NODE_OPTIONS', 'TZ', 'LANG', 'LC_ALL'];
/** Adapters set this one, always to the same. */
const FIXED = 'CI';

/**
 * Names the exact inputs of a test file, or null when they cannot be known. Two equal digests mean the same test
 * code, the same code under it, the same dependencies and settings, and the same kind of machine. Digests are
 * published, and any other variable could be a secret, so a test that uses one that is set has no digest.
 */
export function digester({ root, graph, repo }) {
  const hashes = new Map();
  const hash = file => {
    if (!hashes.has(file)) hashes.set(file, existsSync(join(root, file)) ? createHash('sha256').update(readFileSync(join(root, file))).digest('hex') : 'missing');
    return hashes.get(file);
  };
  const setup = shared(graph, repo);
  return (suite, file) => {
    const reach = graph.closure(file), configured = setup(file);
    const outsideDigest = name => name !== FIXED && !AMBIENT.includes(name);
    const settingsEnv = [...configured.env].filter(outsideDigest);
    const setHere = [...reach.env, ...settingsEnv].some(name => name === '*' || (outsideDigest(name) && process.env[name] !== undefined));
    if (suite.always || reach.open || configured.open || setHere) return null;
    const { files, ...settings } = suite, sum = createHash('sha256');
    sum.update(JSON.stringify([process.version, process.platform, process.arch, settings, AMBIENT.map(name => process.env[name] ?? null)]));
    // Earlier digests could have been written with one of these variables set.
    if (settingsEnv.length) sum.update(`settings environment: ${JSON.stringify(settingsEnv.sort())}\n`);
    for (const f of [...new Set([...configured.files.keys(), ...reach.files.keys()])].sort()) sum.update(`${f}\0${hash(f)}\n`);
    return `sha256:${sum.digest('hex')}`;
  };
}
