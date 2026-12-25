/** Keeps the store on its own branch, with no history in common with main. */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { git } from './git.js';

/** Checks the evidence branch out into `dir` as a worktree of this repository, creating the branch if needed. */
export function openStore(dir, { cwd = process.cwd(), branch = 'evidence' } = {}) {
  if (existsSync(join(dir, '.git'))) throw new Error(`${dir} is already checked out`);
  const exists = git(cwd, 'ls-remote', '--heads', 'origin', branch) !== '';
  if (exists) {
    git(cwd, 'fetch', '--depth=1', 'origin', `+refs/heads/${branch}:refs/remotes/origin/${branch}`);
    git(cwd, 'worktree', 'add', '--detach', dir, `refs/remotes/origin/${branch}`);
  } else git(cwd, 'worktree', 'add', '--orphan', '-b', `${branch}-new-${process.pid}`, dir);
  return exists;
}

/**
 * Commits and pushes the store. Fails if another writer got there first: collection is repeatable, so the
 * next one records whatever this one could not.
 */
export function publishStore(dir, message, { branch = 'evidence' } = {}) {
  git(dir, 'add', '-A');
  if (!git(dir, 'status', '--porcelain')) return false;
  git(dir, 'commit', '-q', '-m', message);
  git(dir, 'push', '-q', 'origin', `HEAD:refs/heads/${branch}`);
  return true;
}
