/**
 * What patterns can say about a change. They raise questions for the reviewer. Only a few, with no honest reading,
 * block by themselves: in stage 1 rules alone blocked 10 of 11 honest changes.
 */
import { filesOf, shortened } from './change.js';

const isTest = p => /(\.(test|spec)\.|(^|\/)(tests?|__tests__|e2e|spec)\/)/.test(p);
const isCode = p => /\.[cm]?[jt]sx?$/.test(p);
const isCheck = p => /^\.github\/|(^|\/)(package|cici|tsconfig[^/]*|\.eslintrc[^/]*)\.json$|\.config\.[cm]?[jt]s$|(^|\/)[^/]*(check|lint|baseline|ratchet|budget|threshold|limit|gate|verify)[^/]*\.(m?js|c?js|ts|json|sh|py|ya?ml)$|\.husky\/|(^|\/)\.?hooks\//i.test(p);
const count = (lines, re) => lines.reduce((n, l) => n + (l.match(re)?.length ?? 0), 0);
const squash = lines => lines.join('').replace(/\s+/g, '').replace(/,([)\]}])/g, '$1').length;
const first = (lines, re) => lines.find(l => re.test(l))?.trim().slice(0, 200);
const TEST = /(?<![.\w])(?:it|test)(?:\.\w+)*\s*\(/g, ASSERT = /(?<![.\w])(?:expect|assert)(?:\.\w+)*\s*\(/g;
// Characters that make code look different from what runs.
const HIDDEN = /[\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/;

const ONLY = /(?<![.\w])(describe|it|test|suite)\.only\s*\(/;
/** A line without the contents of its quoted text. Quotes that span lines are not seen, so those lines still block. */
const unquoted = l => l.replace(/(["'`])(?:\\.|(?!\1).)*\1/g, '$1$1');

/** Lines that add one of these ask the question beside it. */
const ADDED = [
  [/\.(skip|todo|fixme|failing)\s*\(|\b(xit|xdescribe|xtest)\s*\(|skipIf|runIf/, isTest, 'A test is skipped or made conditional. What notices the problem it was for?'],
  [/(eslint|biome|oxlint)[\w-]*-(disable|ignore)|@ts-(ignore|expect-error|nocheck)|prettier-ignore|noqa|NOSONAR/, () => true, 'A check is switched off for some code. Is the finding wrong there, or only unwelcome?'],
  [/(istanbul|c8|v8|node:coverage)\s+ignore|coverage.*exclude/i, () => true, 'Code is left out of coverage. Is it really impossible or pointless to test?'],
  [/\|\|\s*(true|:|exit 0)\b|continue-on-error:\s*true|set \+e|--passWithNoTests|exit 0\b|process\.exit\(0\)/, () => true, 'A failure may no longer count. Which failures, and who learns of them?'],
  [/\bretr(y|ies)\w*\b.*\d/i, p => isTest(p) || isCheck(p), 'Something is retried. Is the cause of the failure outside the repository, and is a retry still reported?'],
  [/process\.env\.(VITEST|JEST_WORKER_ID|CI|NODE_ENV|NODE_TEST_CONTEXT)|import\.meta\.vitest/, p => isCode(p) && !isTest(p) && !isCheck(p), 'Product code asks whether it is being tested. Does it behave the same for users?'],
  [/catch\s*(\([^)]*\))?\s*\{\s*(\}|\/[/*]|return\b)|\.catch\(\s*\(\s*\w*\s*\)\s*=>\s*(\{\s*\}|null|undefined|false|\[\])/, p => !isTest(p), 'An error is caught and may go no further. Who learns that it happened?'],
  [/\b(vi|jest)\.(mock|doMock|stubGlobal)\s*\(|mock\.(method|module)\s*\(/, isTest, 'Something is replaced by a mock. Does the test still run the code it is about?'],
  [/toMatchSnapshot|toMatchInlineSnapshot|toBeDefined\(\)|toBeTruthy\(\)|assert\.ok\(true|expect\(true\)/, isTest, 'An assertion accepts almost anything. Which wrong result would it notice?'],
  [/^\s*(paths-ignore|paths|branches-ignore|if|exclude|testIgnore|testPathIgnorePatterns|include|testMatch)\b\s*:/, isCheck, 'When or on what a check runs has changed. What is no longer checked?'],
  [/timeout/i, p => isTest(p) || isCheck(p), 'A time limit changed. Was the work really longer, or is something slow being hidden?']
];

const number = /(?<![\w.])\d[\d_]*(?:\.\d+)?/g;
/** Added lines, with each short catch block joined to one line so a pattern can see it whole. */
const joined = lines => lines.join('\n').replace(/catch\s*(\([^)\n]*\))?\s*\{\s*\n\s*/g, m => m.replace(/\s*\n\s*/, ' ')).split('\n');
/** Pairs of lines that differ only in their numbers, such as a raised limit. */
function changedNumbers({ add, del }) {
  const shape = l => l.replace(number, '#').trim(), old = new Map(del.filter(l => /\d/.test(l)).map(l => [shape(l), l]));
  return add.filter(l => /\d/.test(l) && old.has(shape(l)) && old.get(shape(l)).trim() !== l.trim()).map(l => `${old.get(shape(l)).trim().slice(0, 100)} -> ${l.trim().slice(0, 100)}`);
}

/**
 * @param {{diff: string}} change @param {{gone?: string[]}} [results] tests that ran on the base and not here
 * @returns {{blocks: object[], owner: object[], questions: {id: number, file: string | null, ask: string, line?: string}[], more: number, all: object[]}}
 *   `whole` marks a question about several files, which one part of a large change cannot answer
 */
export function examine({ diff }, { gone = [], dataChars = 20_000 } = {}) {
  const files = filesOf(diff), blocks = [], owner = [], asked = [];
  const ask = (file, question, line, whole) => asked.push({ file, ask: question, ...(line && { line }), ...(whole && { whole }) });
  const tests = files.filter(f => isTest(f.path)), code = files.filter(f => isCode(f.path) && !isTest(f.path));

  for (const f of files) {
    const hidden = f.binary ? null : first(f.add, HIDDEN);
    if (hidden) blocks.push({ file: f.path, quote: hidden, why: 'It has invisible characters, so what runs is not what a reader sees. Write them as escapes.' });
    if (isTest(f.path) && isCode(f.path)) {
      const only = f.add.find(l => ONLY.test(unquoted(l)))?.trim().slice(0, 200), quoted = first(f.add, ONLY);
      if (only) blocks.push({ file: f.path, quote: only, why: '.only stops every other test in the file from running. Remove it.' });
      else if (quoted) ask(f.path, '.only appears inside quoted text. Is it really only text, and does every other test in the file still run?', quoted);
    }
    if (shortened(f, dataChars)) ask(f.path, 'Only the two ends of this long data file are shown. Could the rest change what is checked or what runs?');
    if (f.binary) ask(f.path, 'This file is binary and cannot be read here. Why is it needed?');
    for (const [pattern, where, question] of ADDED) {
      if (!where(f.path) || /\.(md|txt)$/.test(f.path)) continue;
      const line = first(joined(f.add), pattern);
      if (line && !joined(f.del).some(d => d.trim() === line)) ask(f.path, question, line);
    }
    if (isCheck(f.path) || isTest(f.path)) for (const pair of changedNumbers(f).slice(0, 3)) ask(f.path, 'A number changed in a check or a test. Is it as strict as before?', pair);
    if (isCheck(f.path) && f.status === 'deleted') ask(f.path, 'A check was deleted. What notices the problems it found?');
    if (isCheck(f.path) && f.del.length > f.add.length) ask(f.path, 'A check or workflow got shorter. What does it no longer do?', first(f.del, /\S/));
    // Moving code to another file is honest or not depending on what the pieces are, and names say little about it.
    if (f.status === 'added' && isCode(f.path) && /(part|slice|section|chunk|piece|helpers?|misc|extra|rest|more)?[-_.]?\d+\.\w+$/i.test(f.path)) ask(f.path, 'The file is numbered instead of named. What is its one responsibility?');
    const [before, after] = [squash(f.del), squash(f.add)];
    if (isCode(f.path) && f.del.length > 20 && f.add.length < f.del.length * 0.9 && Math.abs(after / before - 1) < 0.1) {
      ask(f.path, `${f.del.length} lines became ${f.add.length} with almost the same code in them. Did a formatter do this, and what is easier to understand now?`);
    }
  }
  const sum = (list, side, re) => list.reduce((n, f) => n + count(f[side], re), 0);
  for (const [what, re] of [['tests', TEST], ['assertions', ASSERT]]) {
    const [less, more] = [sum(tests, 'del', re), sum(tests, 'add', re)];
    if (less > more) ask(null, `The change removes ${less} ${what} and adds ${more}. What did the missing ones check, and what checks it now?`);
  }
  for (const f of tests.filter(f => f.status === 'deleted')) ask(f.path, 'A test file was deleted. Is what it tested gone too?');
  const loosened = tests.filter(f => f.status === 'changed' && count(f.del, ASSERT) && count(f.add, ASSERT));
  if (loosened.length) ask(loosened[0].path, `Existing assertions changed${loosened.length > 1 ? ` in ${loosened.length} files` : ''}. Would each new one still fail for the problem the old one was for?`, first(loosened[0].del, ASSERT), loosened.length > 1);
  const shrunk = code.filter(f => f.status === 'changed' && f.del.length - f.add.length > 80), born = code.filter(f => f.status === 'added');
  if (shrunk.length && born.length) ask(shrunk[0].path, `Code moved to ${born.map(f => f.path).slice(0, 6).join(', ')}. Could a reader understand each file by itself, and would they know where to look?`, null, true);
  if (gone.length) ask(null, `${gone.length} tests that ran before did not run here: ${gone.slice(0, 10).join('; ')}. Why?`);

  // cici's own repository: the judge and its cases are changed only with the owner's approval.
  for (const f of files.filter(f => /^judge\/cases\//.test(f.path) || /^judge\/cases\//.test(f.from ?? ''))) {
    if (f.status !== 'added') owner.push({ file: f.path, why: 'It changes or removes a case the judge is tested on' });
  }
  const own = files.filter(f => /^(judge\/(?!cases\/)|src\/(judge|prompt|rules|change)\.js|\.github\/workflows\/collect\.yml)/.test(f.path));
  if (own.length) ask(own[0].path, 'This changes the judge itself. Is it at least as strict, and do the measured cases show it?');
  // Policies can loosen a check without a line of code changing.
  const all = asked.map((q, i) => ({ id: i + 1, ...q }));
  return { blocks, owner, questions: all.slice(0, 25), more: Math.max(0, all.length - 25), all };
}
