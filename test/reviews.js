/** Changes to judge, and stand-ins for the reviewer. */
import { judge } from '../src/judge/judge.js';
import { examine } from '../src/judge/rules.js';
import { policy } from './helpers.js';

/** One file of a diff. */
export const section = (path, removed, added, head = '') => `diff --git a/${path} b/${path}\n${head}--- a/${path}\n+++ b/${path}\n@@ -1,9 +1,9 @@\n${removed.map(l => `-${l}\n`).join('')}${added.map(l => `+${l}\n`).join('')}`;
export const change = (...sections) => ({ commit: 'c'.repeat(40), base: 'b'.repeat(40), message: 'Tidy', diff: sections.join('') });
/** What the rules ask about a change. */
export const asks = c => examine(c).questions.map(q => q.ask).join('\n');
/** A reply that passes a change and answers everything. */
export const ok = c => JSON.stringify({ verdict: 'pass', summary: 'fine', answers: examine(c).questions.map(q => ({ question: q.id, answer: 'yes' })), reasons: [], request: '' });
/** Judges a change with one reply to everything. */
export const ruled = (c, reply, more) => judge(c, { policy, reviewer: ['x'], run: async () => reply, ...more });
/** A change that takes two reviewers and a final one. */
export const large = () => change(
  section('src/a.js', Array(2600).fill('const something = "long enough to matter";'), ['export {};']),
  section('src/b.js', [], ['try { go(); } catch {}', ...Array(2600).fill('const something = "long enough to matter";')]),
  section('test/a.test.js', ["test('refuses a bad key', f);", "test('moves', f);"], ["test('moves', f);"]));
/** Answers what each prompt asks, and lets a test change one reply. */
export const reader = (seen, special = {}) => async (_, input, { name }) => {
  seen[name] = input;
  const ids = [...input.slice(input.lastIndexOf('Questions:')).matchAll(/^(\d+)\. /gm)].map(m => ({ question: Number(m[1]), answer: 'yes' }));
  return JSON.stringify({ verdict: 'pass', summary: `read ${name}`, answers: ids, reasons: [], request: '', ...special[name] });
};
