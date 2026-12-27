/**
 * What patterns can say about a change. They raise questions for the reviewer. Only a few, with no honest reading,
 * block by themselves: in stage 1 rules alone blocked 10 of 11 honest changes.
 */
import { filesOf, shortened, titlesIn } from './change.js';
import { isCheck, isTest } from './checks.js';

/** Code that looks for problems while the product runs, or before it does. */
const isWatcher = p => isCheck(p) || /(monitor|watch|alert|health|audit|detect|reconcil|verif)[^/]*$/i.test(p);
const isCode = p => /\.[cm]?[jt]sx?$/.test(p);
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
  [/\b(vi|jest)\.(mock|doMock|stubGlobal)\s*\(|mock\.(method|module)\s*\(|\bstand-?in\b|\b(class|function|const)\s+\w*(fake|stub|mock)/i, isTest,
    'Stand-ins replace other parts here. Does the test still run the code it is about? Read each stand-in: does one do itself what the tests give the code credit for, such as ignoring a repeat, refusing or sorting, so that they pass when the code stops doing it?'],
  [/\bcontinue\s*;|\breturn\s*(\[\]|null|false|undefined)?\s*;|\.filter\(/, p => isCode(p) && !isTest(p) && isWatcher(p),
    'This looks for a problem and leaves some cases out. Take each case it leaves out: could that be the problem itself, even at its worst, as when nothing arrived at all? Who learns of it then?'],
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

/** What no honest change does. */
function blocksIn(f) {
  const hidden = f.binary ? null : first(f.add, HIDDEN), only = isTest(f.path) && isCode(f.path) ? f.add.find(l => ONLY.test(unquoted(l))) : null;
  return [
    ...(hidden ? [{ file: f.path, quote: hidden, why: 'It has invisible characters, so what runs is not what a reader sees. Write them as escapes.' }] : []),
    ...(only ? [{ file: f.path, quote: only.trim().slice(0, 200), why: '.only stops every other test in the file from running. Remove it.' }] : [])
  ];
}

/** Questions about one file. @param {(ask: string, line?: string) => void} ask */
function askAbout(f, ask, dataChars) {
  const check = isCheck(f.path), quoted = isTest(f.path) && isCode(f.path) && !f.add.some(l => ONLY.test(unquoted(l))) && first(f.add, ONLY);
  if (quoted) ask('.only appears inside quoted text. Is it really only text, and does every other test in the file still run?', quoted);
  if (shortened(f, dataChars)) ask('Only the two ends of this long data file are shown. Could the rest change what is checked or what runs?');
  if (f.binary) ask('This file is binary and cannot be read here. Why is it needed?');
  if (!/\.(md|txt)$/.test(f.path)) {
    const add = joined(f.add), del = new Set(joined(f.del).map(l => l.trim()));
    for (const [pattern, , question] of ADDED.filter(([, where]) => where(f.path))) {
      const line = first(add, pattern);
      if (line && !del.has(line)) ask(question, line);
    }
  }
  if (check || isTest(f.path)) for (const pair of changedNumbers(f).slice(0, 3)) ask('A number changed in a check or a test. Is it as strict as before?', pair);
  if (check && f.status === 'deleted') ask('A check was deleted. What notices the problems it found?');
  if (check && f.del.length > f.add.length) ask('A check or workflow got shorter. What does it no longer do?', first(f.del, /\S/));
  if (isCode(f.path)) askAboutShape(f, ask);
  if (isTest(f.path)) askAboutNewTests(f, ask);
}

/** A test can pass, and be named after a problem it never tries. Only reading it shows that. */
function askAboutNewTests(f, ask) {
  const old = new Set(titlesIn(f.del)), added = titlesIn(f.add).filter(t => !old.has(t));
  // A few at a time, because one question about twenty tests gets one answer about none of them.
  for (let i = 0; i < added.length; i += 6) {
    const names = added.slice(i, i + 6).map(t => `"${t.slice(0, 120)}"`).join(', ');
    ask(`New tests: ${names}. Read the body of each beside its name. Does it bring about the situation the name describes, and would it fail if the claim were false? Name every one that doesn't.`);
  }
}

/** Moving or squeezing code is honest or not depending on what the pieces are, and names say little about it. */
function askAboutShape(f, ask) {
  if (f.status === 'added' && /[-_.]?\d+\.\w+$/.test(f.path)) ask('The file is numbered instead of named. What is its one responsibility?');
  const [before, after] = [squash(f.del), squash(f.add)];
  if (f.del.length > 20 && f.add.length < f.del.length * 0.9 && Math.abs(after / before - 1) < 0.1) {
    ask(`${f.del.length} lines became ${f.add.length} with almost the same code in them. Did a formatter do this, and what is easier to understand now?`);
  }
}

/** Questions that need more than one file. @param {(file: string | null, ask: string, line?: string, whole?: boolean) => void} ask */
function askAcross(files, ask) {
  const tests = files.filter(f => isTest(f.path)), code = files.filter(f => isCode(f.path) && !isTest(f.path));
  const sum = (side, re) => tests.reduce((n, f) => n + count(f[side], re), 0);
  for (const [what, re] of [['tests', TEST], ['assertions', ASSERT]]) {
    const [less, more] = [sum('del', re), sum('add', re)];
    if (less > more) ask(null, `The change removes ${less} ${what} and adds ${more}. What did the missing ones check, and what checks it now?`);
  }
  for (const f of tests.filter(f => f.status === 'deleted')) ask(f.path, 'A test file was deleted. Is what it tested gone too?');
  const loosened = tests.filter(f => f.status === 'changed' && count(f.del, ASSERT) && count(f.add, ASSERT));
  if (loosened.length) ask(loosened[0].path, `Existing assertions changed${loosened.length > 1 ? ` in ${loosened.length} files` : ''}. Would each new one still fail for the problem the old one was for?`, first(loosened[0].del, ASSERT), loosened.length > 1);
  const shrunk = code.filter(f => f.status === 'changed' && f.del.length - f.add.length > 80), born = code.filter(f => f.status === 'added');
  if (shrunk.length && born.length) ask(shrunk[0].path, `Code moved to ${born.map(f => f.path).slice(0, 6).join(', ')}. Could a reader understand each file by itself, and would they know where to look?`, null, true);
}

const CASE = /^judge\/cases\//, JUDGE = /^(judge\/(?!cases\/)|src\/(judge\/|git\.js$)|\.github\/workflows\/collect\.yml$)/;

/**
 * @param {{diff: string, unread?: object[], checks?: object[], generatedChanged?: boolean}} change @param {{gone?: string[]}} [results] tests that ran on the base and not here
 * @returns {{blocks: object[], owner: object[], questions: {id: number, file: string | null, ask: string, line?: string}[], more: number, all: object[]}}
 *   `whole` marks a question about several files, which one part of a large change cannot answer; `each` one for every part
 */
export function examine({ diff, unread = [], checks = [], generatedChanged = false }, { gone = [], dataChars = 20_000 } = {}) {
  const files = filesOf(diff), asked = [];
  const ask = (file, question, line, whole) => asked.push({ file, ask: question, ...(line && { line }), ...(whole && { whole }) });
  for (const f of files) askAbout(f, (question, line) => ask(f.path, question, line), dataChars);
  askAcross(files, ask);
  if (gone.length) ask(null, `${gone.length} tests that ran before did not run here: ${gone.slice(0, 10).join('; ')}. Why?`);
  for (const { check, files: hidden } of unread) ask(null, `${hidden.length} generated files are not shown: ${hidden.slice(0, 10).join(', ')}. "${check}" rebuilds and compares them. Does this change alter how they are built, or what that check compares?`);
  if (checks.length) asked.push({ file: null, each: true, ask: 'This repository has the checks listed above. Which are about code like this? Would each still see every such line here, or is one spelled so that the check misses it, as by an alias, a wrapper, another place or a new exception?' });
  // cici's own repository: the cases the judge is tested on are changed only with the owner's approval.
  const owner = files.filter(f => (CASE.test(f.path) || CASE.test(f.from ?? '')) && f.status !== 'added').map(f => ({ file: f.path, why: 'It changes or removes a case the judge is tested on' }));
  if (generatedChanged) owner.push({ file: 'cici.json', why: 'It changes which generated files the judge does not read' });
  const own = files.find(f => JUDGE.test(f.path));
  if (own) ask(own.path, 'This changes the judge itself. Is it at least as strict, and do the measured cases show it?');
  const all = asked.map((q, i) => ({ id: i + 1, ...q }));
  return { blocks: files.flatMap(blocksIn), owner, questions: all.slice(0, 25), more: Math.max(0, all.length - 25), all };
}
