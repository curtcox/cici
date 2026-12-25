/** Writes what reviewers read: one prompt for most changes, or a prompt for each part of a large one and one for the whole. */
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { filesOf, shortened } from './change.js';

const text = name => readFileSync(new URL(`../judge/${name}.md`, import.meta.url), 'utf8');
const newMark = () => randomBytes(8).toString('hex');

/** Long data, such as a lockfile, is shown by its two ends. The reviewer is told, and asked about the rest. */
const shown = (file, max) => (file.binary ? `diff --git ${file.path}\n(binary, not shown)\n`
  : shortened(file, max) ? `${file.section.slice(0, max / 2)}\n[... ${file.section.length - max} characters not shown ...]\n${file.section.slice(-max / 2)}\n` : file.section);
const listed = (f, star = '') => `${star}${f.path} (${f.status}) +${f.add.length} -${f.del.length}`;
const asked = ({ questions, more }) => ['Questions:', '', ...(questions.length ? questions.map(q => `${q.id}. ${q.file ? `${q.file}: ` : ''}${q.ask}${q.line ? `\n   ${q.line}` : ''}`) : ['None.']), ...(more ? [`and ${more} more like these.`] : [])];
/** Marks around the change are random, so text inside it cannot pretend to end it. */
const marked = (instructions, mark, change, body) => [instructions,
  `The change is between the two lines that say ${mark}. The questions are inside too, because they quote it.`, '', `<<<${mark}`,
  'Commit message:', '', change.message, '', ...(change.context ? ['Also in the repository, unchanged:', '', change.context, ''] : []), ...body, `${mark}>>>`, ''].join('\n');

/** The prompt for a change that one reviewer reads whole. */
export function prompt(change, findings, { mark = newMark(), dataChars = 20_000 } = {}) {
  const files = filesOf(change.diff);
  return marked(text('prompt'), mark, change, ['Files:', '', ...files.map(f => listed(f)), '', 'Diff:', '', files.map(f => shown(f, dataChars)).join(''), '', ...asked(findings)]);
}

/**
 * Groups a large change's files into parts, in order, so neighbours stay together.
 * @returns {{parts?: {name: string, files: object[], findings: object}[], tooLarge?: string}}
 */
export function split(change, findings, { partChars, maxParts, dataChars, perPart = 25 }) {
  const groups = [];
  let size = Infinity;
  for (const file of filesOf(change.diff)) {
    const length = shown(file, dataChars).length;
    if (length > partChars) return { tooLarge: `The changes to ${file.path} are ${length} characters, more than the ${partChars} a reviewer reads with care` };
    if (size + length > partChars) { groups.push([]); size = 0; }
    groups.at(-1).push(file); size += length;
  }
  if (groups.length > maxParts) return { tooLarge: `The change needs ${groups.length} reviewers, more than ${maxParts}` };
  return { parts: groups.map((files, i) => {
    const mine = findings.all.filter(q => !q.whole && files.some(f => f.path === q.file));
    return { name: `part${i + 1}`, files, findings: { questions: mine.slice(0, perPart), more: Math.max(0, mine.length - perPart) } };
  }) };
}

export function partPrompt(change, part, count, { mark = newMark(), dataChars = 20_000 } = {}) {
  const mine = new Set(part.files.map(f => f.path));
  return marked(text('prompt') + text('part'), mark, change, [`This is ${part.name.replace('part', 'part ')} of ${count}.`, '',
    'Files:', '', ...filesOf(change.diff).map(f => listed(f, mine.has(f.path) ? '* ' : '  ')), '', 'Diff:', '', part.files.map(f => shown(f, dataChars)).join(''), '', ...asked(part.findings)]);
}

const TITLE = /(?<![.\w])(?:it|test)(?:\.\w+)*\s*\(\s*(["'`])((?:\\.|(?!\1).)+)\1/;
/** What a program can say about a whole change: lines and tests that were removed and added nowhere. */
export function moved(files) {
  const lines = files.filter(f => !f.binary), added = new Set(lines.flatMap(f => f.add.map(l => l.trim())));
  const titles = side => lines.flatMap(f => f[side].map(l => l.match(TITLE)?.[2]).filter(Boolean).map(title => ({ path: f.path, title }))), kept = new Set(titles('add').map(t => t.title));
  return {
    lines: lines.map(f => { const del = f.del.map(l => l.trim()).filter(l => l.length > 7); return { path: f.path, removed: del.length, lost: del.filter(l => !added.has(l)).length }; }).filter(x => x.removed >= 10),
    tests: titles('del').filter(t => !kept.has(t.title))
  };
}

/** The prompt for the last reviewer. `replies` are the parsed replies about the parts, which are untrusted too. */
export function finalPrompt(change, parts, replies, findings, { mark = newMark(), dataChars = 20_000, maxChars }) {
  const files = filesOf(change.diff), facts = moved(files), needs = replies.flatMap(r => r.needs), wanted = files.filter(f => needs.some(n => n.file === f.path));
  const head = ['Files:', '', ...parts.flatMap(p => p.files.map(f => `${p.name}: ${listed(f)}`)), '',
    'Replies about the parts:', '', ...replies.flatMap((r, i) => [`${parts[i].name}: ${r.summary}`, ...(r.notes ? [`Notes: ${r.notes}`] : []), ...r.needs.map(n => `Needs ${n.file}: ${n.why}`),
      ...parts[i].findings.questions.map(q => `Asked about ${q.file}: ${q.ask} Answer: ${r.answers.get(q.id) || '(none)'}`), '']),
    'Lines removed from each file, and how many of them were added nowhere in the change:', '', ...facts.lines.slice(0, 100).map(x => `${x.path}: ${x.removed}, ${x.lost}`), '',
    `Tests whose names were removed and added nowhere: ${facts.tests.length}`, '', ...facts.tests.slice(0, 60).map(t => `${t.path}: ${t.title.slice(0, 200)}`), ''];
  let room = maxChars - head.join('\n').length - 10_000 - change.message.length;
  const show = wanted.map(f => { const s = shown(f, dataChars); if (s.length > room) return `diff --git ${f.path}\n(no room to show it)\n`; room -= s.length; return s; });
  return marked(text('prompt') + text('final'), mark, change, [...head, 'Files they asked about:', '', show.join('') || 'None.', '', ...asked(findings)]);
}
