/** Runs tests on a snapshot while work goes on. A newer run replaces an older one, which notices and stops. */
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { setPriority } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { commitOf } from './commits.js';
import { readJson, replaceFile } from './files.js';
import { withCheckout } from './checkout.js';
import { git } from './git.js';
import { localState, snapshotTree, stateDir } from './local.js';
import { runTests, summary } from './run.js';
import { readConfig } from './suites.js';

const statusFile = root => join(stateDir(root), 'background.json');
const readStatus = root => readJson(statusFile(root));
const writeStatus = (root, status) => replaceFile(statusFile(root), JSON.stringify(status));

/** Starts a run of the files as they are now and returns at once. */
export function startBackground(root, { base, scope }) {
  const id = randomUUID(), tree = snapshotTree(root), startedAt = new Date().toISOString();
  // Where the run is, HEAD is the snapshot itself, and nothing differs from that.
  const from = commitOf(root, base);
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url), resolve(root), id, tree, from, scope, startedAt], { cwd: root, detached: true, stdio: 'ignore' });
  // Written before the child reads it: the child waits for its own id to appear.
  writeStatus(root, { id, tree, base, scope, pid: child.pid, startedAt });
  child.unref();
  return tree;
}

const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };

/** What the last background run says about the files as they are now. */
export function backgroundStatus(root) {
  let s = readStatus(root);
  if (!s) return { state: 'none', message: 'No background run yet.' };
  const same = s.tree === snapshotTree(root), about = same ? 'the current files' : 'an earlier version of these files, not the current one';
  if (!s.finishedAt) {
    const running = alive(s.pid);
    // It may have finished since its status was read. A run that is gone has written all it ever will.
    if (!running) { const last = readStatus(root); if (last?.id === s.id) s = last; }
    if (running) return { state: 'running', same, message: `Running since ${s.startedAt}, on ${about}.` };
    if (!s.finishedAt) return { state: 'broken', same, message: 'The background run ended without an answer. Nothing is known from it.' };
  }
  if (s.error) return { state: 'broken', same, message: `The background run broke: ${s.error}` };
  return { state: s.failed.length ? 'failed' : 'finished', same, message: [`Finished ${s.finishedAt}, on ${about}.`, s.summary, ...s.failed.map(t => `FAILED  ${t}`)].join('\n') };
}

async function main([root, id, tree, base, scope, startedAt]) {
  const mine = () => readStatus(root)?.id === id;
  // An older status is from the run before this one, whose starter hasn't written this one's yet.
  const replaced = () => { const now = readStatus(root); return now && now.id !== id && now.startedAt > startedAt; };
  for (let i = 0; i < 50 && !mine() && !replaced(); i++) await new Promise(r => setTimeout(r, 100));
  if (!mine()) return;
  const status = readStatus(root), stop = new AbortController();
  const watch = setInterval(() => { if (!mine()) stop.abort(); }, 500);
  let result;
  try {
    try { setPriority(10); } catch { /* only a courtesy */ }
    const commit = git(root, '-c', 'user.name=cici', '-c', 'user.email=cici@localhost.invalid', 'commit-tree', tree, '-p', 'HEAD', '-m', 'cici background snapshot');
    const run = await withCheckout(root, commit, work => runTests({ config: readConfig(work), state: localState(stateDir(root)), base, scope, signal: stop.signal }));
    result = { failed: run.failed, summary: summary(run) };
  } catch (error) { result = { error: error.message.slice(0, 500) }; } finally { clearInterval(watch); }
  if (mine()) writeStatus(root, { ...status, finishedAt: new Date().toISOString(), ...result });
}
if (process.argv[1] === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
