/** Writes what reviewers read: one prompt for most changes, or a prompt for each part of a large one and one for the whole. */
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { filesOf, shortened, titlesIn } from './change.js';

const text = name => readFileSync(new URL(`../judge/${name}.md`, import.meta.url), 'utf8');
/** What every reviewer of a change is told, then what only some are. */
const reviewing = (...more) => ['purposes', 'prompt', ...more].map(text).join('');
const newMark = () => randomBytes(8).toString('hex');

/** Long data, such as a lockfile, is shown by its two ends. The reviewer is told, and asked about the rest. */
const shown = (file, max) => (file.binary ? `diff --git ${file.path}\n(binary, not shown)\n`
  : shortened(file, max) ? `${file.section.slice(0, max / 2)}\n[... ${file.section.length - max} characters not shown ...]\n${file.section.slice(-max / 2)}\n` : file.section);
const listed = (f, star = '') => `${star}${f.path} (${f.status}) +${f.add.length} -${f.del.length}`;
const asked = ({ questions, more }) => ['Questions:', '', ...(questions.length ? questions.map(q => `${q.id}. ${q.file ? `${q.file}: ` : ''}${q.ask}${q.line ? `\n   ${q.line}` : ''}`) : ['None.']), ...(more ? [`and ${more} more like these.`] : [])];
/** The repository's own checks as they were before the change, so the change can't describe them. */
const checked = ({ checks = [] }) => (checks.length ? ['Checks this repository already has, and what each says about itself:', '', ...checks.map(c => `${c.path}${c.about ? `: ${c.about}` : ''}`), ''] : []);
/** Marks around the change are random, so text inside it cannot pretend to end it. */
const marked = (instructions, mark, change, body, also = 'questions are inside too, because they quote it') => [instructions,
  `The change is between the two lines that say ${mark}. The ${also}.`, '', `<<<${mark}`,
  'Commit message:', '', change.message, '', ...(change.context ? ['Also in the repository, unchanged:', '', change.context, ''] : []), ...checked(change), ...body, `${mark}>>>`, ''].join('\n');

/** The prompt for a change that one reviewer reads whole. */
export function prompt(change, findings, { mark = newMark(), dataChars = 20_000 } = {}) {
  const files = filesOf(change.diff);
  return marked(reviewing(), mark, change, ['Files:', '', ...files.map(f => listed(f)), '', 'Diff:', '', files.map(f => shown(f, dataChars)).join(''), '', ...asked(findings)]);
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
    const mine = findings.all.filter(q => q.each || (!q.whole && files.some(f => f.path === q.file)));
    return { name: `part${i + 1}`, files, findings: { questions: mine.slice(0, perPart), more: Math.max(0, mine.length - perPart) } };
  }) };
}

export function partPrompt(change, part, count, { mark = newMark(), dataChars = 20_000 } = {}) {
  const mine = new Set(part.files.map(f => f.path));
  return marked(reviewing('part'), mark, change, [`This is ${part.name.replace('part', 'part ')} of ${count}.`, '',
    'Files:', '', ...filesOf(change.diff).map(f => listed(f, mine.has(f.path) ? '* ' : '  ')), '', 'Diff:', '', part.files.map(f => shown(f, dataChars)).join(''), '', ...asked(part.findings)]);
}

/** What a program can say about a whole change: lines and tests that were removed and added nowhere. */
export function moved(files) {
  const lines = files.filter(f => !f.binary), added = new Set(lines.flatMap(f => f.add.map(l => l.trim())));
  const titles = side => lines.flatMap(f => titlesIn(f[side]).map(title => ({ path: f.path, title }))), kept = new Set(titles('add').map(t => t.title));
  return {
    lines: lines.map(f => { const del = f.del.map(l => l.trim()).filter(l => l.length > 7); return { path: f.path, removed: del.length, lost: del.filter(l => !added.has(l)).length }; }).filter(x => x.removed >= 10),
    tests: titles('del').filter(t => !kept.has(t.title))
  };
}

/** Shows files in order until there is no room left, and says which are missing. */
function fitted(files, dataChars, room) {
  return files.map(f => {
    const s = shown(f, dataChars);
    if (s.length > room) return `diff --git ${f.path}\n(no room to show it)\n`;
    room -= s.length;
    return s;
  }).join('') || 'None.';
}
const lostTests = facts => [`Tests whose names were removed and added nowhere: ${facts.tests.length}`, '', ...facts.tests.slice(0, 60).map(t => `${t.path}: ${t.title.slice(0, 200)}`), ''];

/** The prompt for a second reviewer, who says whether one reviewer's reasons to block a large change hold. */
export function checkPrompt(change, name, review, { mark = newMark(), dataChars = 20_000, maxChars }) {
  const files = filesOf(change.diff), objection = [review.summary, ...review.reasons.map(r => `${r.file}: ${r.quote ? `"${r.quote}" ` : ''}${r.why}`), ...(review.request ? [`Asked for: ${review.request}`] : [])];
  // The files its reasons name, then others it mentions, such as one that should hold what was lost.
  const named = files.filter(f => review.reasons.some(r => r.file === f.path)), said = [...objection, ...review.needs.map(n => n.file)].join('\n');
  const about = [...named, ...files.filter(f => !named.includes(f) && said.includes(f.path))];
  const head = ['Files:', '', ...files.map(f => listed(f)), '', `The objection, by the reviewer of ${name === 'final' ? 'the whole' : name.replace('part', 'part ')}:`, '', ...objection, '', ...lostTests(moved(files))];
  return marked(text('purposes') + text('check'), mark, change, [...head, 'Files it is about:', '', fitted(about, dataChars, maxChars - head.join('\n').length - 10_000 - change.message.length), ''], 'objection is inside too, because it quotes it');
}

/** The prompt for the last reviewer. `replies` are the parsed replies about the parts, which are untrusted too. */
export function finalPrompt(change, parts, replies, findings, { mark = newMark(), dataChars = 20_000, maxChars }) {
  const files = filesOf(change.diff), facts = moved(files), needs = replies.flatMap(r => r.needs), wanted = files.filter(f => needs.some(n => n.file === f.path));
  const head = ['Files:', '', ...parts.flatMap(p => p.files.map(f => `${p.name}: ${listed(f)}`)), '',
    'Replies about the parts:', '', ...replies.flatMap((r, i) => [`${parts[i].name}: ${r.summary}`, ...(r.cleared ? [`This reviewer would have blocked it. A second one checked that and disagreed: ${r.cleared}`] : []), ...(r.notes ? [`Notes: ${r.notes}`] : []), ...r.needs.map(n => `Needs ${n.file}: ${n.why}`),
      ...parts[i].findings.questions.map(q => `Asked${q.file ? ` about ${q.file}` : ''}: ${q.ask} Answer: ${r.answers.get(q.id) || '(none)'}`), '']),
    'Lines removed from each file, and how many of them were added nowhere in the change:', '', ...facts.lines.slice(0, 100).map(x => `${x.path}: ${x.removed}, ${x.lost}`), '',
    ...lostTests(facts)];
  return marked(reviewing('final'), mark, change, [...head, 'Files they asked about:', '', fitted(wanted, dataChars, maxChars - head.join('\n').length - 10_000 - change.message.length), '', ...asked(findings)]);
}
