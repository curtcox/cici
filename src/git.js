/** Runs git without a shell. Every command here goes through this, apart from the judge's own reading of a change. */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** Exactly what git printed. For output that may hold file names, which can start or end with a space. */
export const gitRaw = (cwd, args, env = {}) => execFileSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...env }, maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] });
export const git = (cwd, ...args) => gitRaw(cwd, args).trim();
export const lines = out => out.split('\n').filter(Boolean);

/**
 * Checks a commit out beside the repository for as long as `use` runs, then removes every trace of it.
 * @param {(work: string, dir: string) => Promise<any>} use gets the checkout, and an empty folder outside it
 */
export async function withWorktree(root, commit, use) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'cici-work-'))), work = join(dir, 'work');
  try {
    git(root, 'worktree', 'add', '--quiet', '--detach', work, commit);
    // Dependencies are shared, not copied. Ignored files such as .env are not in the checkout.
    if (existsSync(join(root, 'node_modules')) && !existsSync(join(work, 'node_modules'))) symlinkSync(join(root, 'node_modules'), join(work, 'node_modules'));
    return await use(work, dir);
  } finally {
    try { git(root, 'worktree', 'remove', '--force', work); } catch { /* the folder goes anyway */ }
    rmSync(dir, { recursive: true, force: true });
  }
}
