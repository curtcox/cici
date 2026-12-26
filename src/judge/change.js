/** Reads a change as data. Nothing in it is run, and nothing it contains decides how it is read. */
import { matchesGlob } from 'node:path';
import { checksAt } from './checks.js';
import { git, gitRaw } from '../git.js';

const commitOf = (root, ref) => git(root, 'rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`);

/** The part of a diff for each file. Only a newline starts a line here: "^" also matches after \r or \u2028, which a source line can hold. */
const sectionsOf = diff => diff.split(/(?<![^\n])(?=diff --git )/);

/** The "generated" part of a commit's cici.json as text, to see whether a change touches it. Unreadable counts as different. */
function generatedAt(root, commit) {
  let text;
  try { text = gitRaw(root, ['show', `${commit}:cici.json`]); } catch { return 'null'; }
  try { return JSON.stringify(JSON.parse(text).generated ?? null); } catch { return text; }
}

/**
 * Leaves out what is in generated files, because CI rebuilds them and compares. Their names stay in the diff, with how
 * much changed. A file renamed from elsewhere is shown, because what left that place matters.
 * @param {{files: string[], check: string}[]} generated
 * @returns {{diff: string, unread: {check: string, files: string[]}[]}}
 */
export function leaveOut(diff, generated) {
  if (!generated.length) return { diff, unread: [] };
  const unread = new Map();
  const kept = sectionsOf(diff).map(section => {
    const [file] = filesOf(section), listed = p => generated.find(g => g.files.some(glob => matchesGlob(p, glob)));
    const by = file && listed(file.path);
    if (!by || (file.from && !listed(file.from))) return section;
    unread.set(by.check, [...unread.get(by.check) ?? [], file.path]);
    return `${section.split('\n@@')[0].trimEnd()}\n(generated, not shown: +${file.add.length} -${file.del.length} lines)\n`;
  });
  return { diff: kept.join(''), unread: [...unread].map(([check, files]) => ({ check, files })) };
}

/** @returns {{commit: string, base: string, message: string, diff: string, unread: {check: string, files: string[]}[], checks: {path: string, about: string}[], generatedChanged: boolean}} */
export function readChange(root, base, head, generated = []) {
  const [from, to] = [commitOf(root, base), commitOf(root, head)];
  // --text: a repository can mark files as binary in .gitattributes, which would hide them from the judge.
  const diff = gitRaw(root, ['-c', 'core.quotePath=false', 'diff', '--no-ext-diff', '--no-textconv', '--no-color', '--text', '-M', '-U8', from, to, '--']);
  return { commit: to, base: from, message: git(root, 'log', '--reverse', '--first-parent', '--format=%B', `${from}..${to}`), ...leaveOut(diff, generated), checks: checksAt(root, from), generatedChanged: generatedAt(root, from) !== generatedAt(root, to) };
}

/** The files of a unified diff, with the lines each adds and removes. */
export function filesOf(diff) {
  return sectionsOf(diff).filter(s => s.startsWith('diff --git ')).map(section => {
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

const TITLE = /(?<![.\w])(?:it|test)(?:\.\w+)*\s*\(\s*(["'`])((?:\\.|(?!\1).)+)\1/;
/** The names of the tests that begin on some lines. */
export const titlesIn = lines => lines.map(l => l.match(TITLE)?.[2]).filter(Boolean);

/** Data files too long to show whole. */
const DATA = /\.(json|ndjson|lock|svg|csv|snap)$|(^|\/)(yarn\.lock|pnpm-lock\.yaml)$/;
export const shortened = (file, max) => !file.binary && DATA.test(file.path) && file.section.length > max;
