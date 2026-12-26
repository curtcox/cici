/** Names the judge that is running, so a verdict or a measurement can't be taken for another judge's. */
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { git } from './git.js';

export const HOME = fileURLToPath(new URL('..', import.meta.url));

/** Everything that decides what a reviewer reads and how replies are used: the wording, src/judge, and git, which reads the change. */
export function judgeFiles() {
  const inside = (dir, ending) => readdirSync(join(HOME, dir)).filter(f => f.endsWith(ending)).sort().map(f => `${dir}/${f}`);
  return [...inside('judge', '.md'), ...inside('src/judge', '.js'), 'src/git.js'];
}

/** Changes whenever one of those files does, so an old measurement cannot stand for a new judge. */
export function fingerprint() {
  const sum = createHash('sha256');
  for (const f of judgeFiles()) sum.update(`${f}\0${readFileSync(join(HOME, f))}\0`);
  return sum.digest('hex').slice(0, 16);
}

/** The settings that decide how much a reviewer is shown. The fingerprint is of files, so it doesn't notice these. */
export const limits = policy => Object.fromEntries(['judgeMaxChars', 'judgePartChars', 'judgeMaxParts', 'judgeDataChars'].map(name => [name, policy[name]]));

/** The commit of the judge's own code, with "+" when it has local changes. An installed copy has none, so its contents name it. */
export function judgeVersion() {
  try { if (git(HOME, 'rev-parse', '--show-prefix')) return fingerprint(); } catch { return fingerprint(); }
  return git(HOME, 'rev-parse', 'HEAD') + (git(HOME, 'status', '--porcelain', '--', 'judge', 'src') ? '+' : '');
}
