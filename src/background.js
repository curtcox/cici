/** Runs tests on a snapshot while work goes on. A newer run replaces an older one, which notices and stops. */
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { localState, snapshotTree, stateDir } from './local.js';
import { runTests, summary } from './run.js';
import { readConfig } from './suites.js';

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const statusFile = root => join(stateDir(root), 'background.json');
const readStatus = root => (existsSync(statusFile(root)) ? JSON.parse(readFileSync(statusFile(root), 'utf8')) : null);
function writeStatus(root, status) {
  const file = statusFile(root), temporary = `${file}.${process.pid}`;
  writeFileSync(temporary, JSON.stringify(status));
  renameSync(temporary, file);
}

/** Starts a run of the files as they are now and returns at once. */
export function startBackground(root, { base, scope }) {
  const id = randomUUID(), tree = snapshotTree(root), startedAt = new Date().toISOString();
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url), resolve(root), id, tree, base, scope], { cwd: root, detached: true, stdio: 'ignore' });
  // Written before the child reads it: the child waits for its own id to appear.
  writeStatus(root, { id, tree, base, scope, pid: child.pid, startedAt });
  child.unref();
  return tree;
}

const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };

/** What the last background run says about the files as they are now. */
export function backgroundStatus(root) {
  const s = readStatus(root);
  if (!s) return { state: 'none', message: 'No background run yet.' };
  const same = s.tree === snapshotTree(root), about = same ? 'the current files' : 'an earlier version of these files, not the current one';
  if (!s.finishedAt) {
    return alive(s.pid) ? { state: 'running', same, message: `Running since ${s.startedAt}, on ${about}.` }
      : { state: 'broken', same, message: 'The background run ended without an answer. Nothing is known from it.' };
  }
  if (s.error) return { state: 'broken', same, message: `The background run broke: ${s.error}` };
  return { state: s.failed.length ? 'failed' : 'finished', same, message: [`Finished ${s.finishedAt}, on ${about}.`, s.summary, ...s.failed.map(t => `FAILED  ${t}`)].join('\n') };
}

async function main([root, id, tree, base, scope]) {
  const mine = () => readStatus(root)?.id === id;
  for (let i = 0; i < 50 && !mine(); i++) await new Promise(r => setTimeout(r, 100));
  if (!mine()) return;
  const status = readStatus(root), stop = new AbortController();
  const watch = setInterval(() => { if (!mine()) stop.abort(); }, 500);
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'cici-background-'))), work = join(dir, 'work');
  let result;
  try {
    try { (await import('node:os')).setPriority(10); } catch { /* only a courtesy */ }
    const commit = git(root, '-c', 'user.name=cici', '-c', 'user.email=cici@localhost.invalid', 'commit-tree', tree, '-p', 'HEAD', '-m', 'cici background snapshot');
    git(root, 'worktree', 'add', '--quiet', '--detach', work, commit);
    // Dependencies are shared, not copied. Ignored files such as .env are not in the snapshot.
    if (existsSync(join(root, 'node_modules')) && !existsSync(join(work, 'node_modules'))) symlinkSync(join(root, 'node_modules'), join(work, 'node_modules'));
    const run = await runTests({ config: readConfig(work), state: localState(stateDir(root)), base, scope, signal: stop.signal });
    result = { failed: run.failed, summary: summary(run) };
  } catch (error) { result = { error: error.message.slice(0, 500) }; } finally {
    clearInterval(watch);
    try { git(root, 'worktree', 'remove', '--force', work); } catch { /* the folder goes anyway */ }
    rmSync(dir, { recursive: true, force: true });
  }
  if (mine()) writeStatus(root, { ...status, finishedAt: new Date().toISOString(), ...result });
}
if (process.argv[1] === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
