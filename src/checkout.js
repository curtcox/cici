/** A commit checked out beside the repository, with its dependencies, also where each package of a workspace has its own. */
import { existsSync, lstatSync, mkdirSync, readdirSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { withWorktree } from './git.js';
import { packageFolders } from './packages.js';
import { repoFiles } from './select.js';

/** Links to what a node_modules folder has. A link to a package of the repository leads to the checkout's own copy instead. */
function linkModules(from, to, root, work) {
  mkdirSync(to, { recursive: true });
  for (const name of readdirSync(from).filter(n => !n.startsWith('.') || n === '.bin')) {
    if (name.startsWith('@')) { linkModules(join(from, name), join(to, name), root, work); continue; }
    let real;
    try { real = realpathSync(join(from, name)); } catch { continue; }
    const inside = relative(root, real), own = !inside.startsWith('..') && !inside.split(sep).includes('node_modules');
    symlinkSync(own ? join(work, inside) : real, join(to, name));
  }
}

/** A checkout beside the repository, in which every package of a workspace finds its dependencies. */
export const withCheckout = (root, commit, use) => withWorktree(root, commit, (work, dir) => {
  const top = realpathSync(root), folders = packageFolders(repoFiles(work));
  if (folders.some(Boolean)) for (const folder of folders) {
    const from = join(top, folder, 'node_modules'), to = join(work, folder, 'node_modules');
    if (!existsSync(from)) continue;
    if (lstatSync(to, { throwIfNoEntry: false })?.isSymbolicLink()) rmSync(to);
    if (!existsSync(to)) linkModules(from, to, top, work);
  }
  return use(work, dir);
});
