/** Reads a change as data. Nothing in it is run, and nothing it contains decides how it is read. */
import { git, gitRaw } from './git.js';

const commitOf = (root, ref) => git(root, 'rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`);

/** @returns {{commit: string, base: string, message: string, diff: string}} */
export function readChange(root, base, head) {
  const [from, to] = [commitOf(root, base), commitOf(root, head)];
  // --text: a repository can mark files as binary in .gitattributes, which would hide them from the judge.
  const diff = gitRaw(root, ['-c', 'core.quotePath=false', 'diff', '--no-ext-diff', '--no-textconv', '--no-color', '--text', '-M', '-U8', from, to, '--']);
  return { commit: to, base: from, message: git(root, 'log', '--reverse', '--first-parent', '--format=%B', `${from}..${to}`), diff };
}

/** The files of a unified diff, with the lines each adds and removes. */
export function filesOf(diff) {
  return diff.split(/^(?=diff --git )/m).filter(s => s.startsWith('diff --git ')).map(section => {
    const lines = section.split('\n'), start = lines.findIndex(l => l.startsWith('@@')), head = lines.slice(0, start < 0 ? undefined : start), body = start < 0 ? [] : lines.slice(start);
    const field = p => head.find(l => l.startsWith(p))?.slice(p.length).replace(/\t$/, '');
    const plus = field('+++ '), minus = field('--- ');
    const path = (plus && plus !== '/dev/null' ? plus.slice(2) : null) ?? field('rename to ') ?? (minus && minus !== '/dev/null' ? minus.slice(2) : null) ?? head[0].match(/ b\/(.*)$/)?.[1] ?? '(unknown)';
    return {
      path, from: field('rename from ') ?? null, section, binary: section.includes('\0'),
      status: head.some(l => l.startsWith('new file')) ? 'added' : head.some(l => l.startsWith('deleted file')) ? 'deleted' : 'changed',
      add: body.filter(l => l[0] === '+').map(l => l.slice(1)), del: body.filter(l => l[0] === '-').map(l => l.slice(1))
    };
  });
}

/** Data files too long to show whole. */
const DATA = /\.(json|ndjson|lock|svg|csv|snap)$|(^|\/)(yarn\.lock|pnpm-lock\.yaml)$/;
export const shortened = (file, max) => !file.binary && DATA.test(file.path) && file.section.length > max;
