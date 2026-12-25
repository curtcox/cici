/** Keeps the store on its own branch, with no history in common with main. */
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const run = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

/** Checks the evidence branch out into `dir` as a worktree of this repository, creating the branch if needed. */
export function openStore(dir, { cwd = process.cwd(), branch = 'evidence' } = {}) {
  if (existsSync(join(dir, '.git'))) throw new Error(`${dir} is already checked out`);
  const exists = run(cwd, 'ls-remote', '--heads', 'origin', branch) !== '';
  if (exists) {
    run(cwd, 'fetch', '--depth=1', 'origin', `+refs/heads/${branch}:refs/remotes/origin/${branch}`);
    run(cwd, 'worktree', 'add', '--detach', dir, `refs/remotes/origin/${branch}`);
  } else run(cwd, 'worktree', 'add', '--orphan', '-b', `${branch}-new-${process.pid}`, dir);
  return exists;
}

/**
 * Commits and pushes the store. Fails if another writer got there first: collection is repeatable, so the
 * next one records whatever this one could not.
 */
export function publishStore(dir, message, { branch = 'evidence' } = {}) {
  run(dir, 'add', '-A');
  if (!run(dir, 'status', '--porcelain')) return false;
  run(dir, 'commit', '-q', '-m', message);
  run(dir, 'push', '-q', 'origin', `HEAD:refs/heads/${branch}`);
  return true;
}
