#!/usr/bin/env node
// Writes a second reviewer's prompt for every block in judge/measured.json, under random names, in batches.
// Large changes get three looks each. No batch holds the same commit twice. usage: prepare.mjs <dir> [<batches> [<case id>...]]
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readCases } from '../../src/cases.js';
import { parseReview } from '../../src/judge/reply.js';
import { policyValues } from '../../src/policy.js';
import { checkPrompt } from '../../src/judge/prompt.js';

const [dir, count = '7', ...only] = process.argv.slice(2), policy = policyValues();
const { replies } = JSON.parse(readFileSync(new URL('../../judge/measured.json', import.meta.url), 'utf8')), looks = [];
for (const c of readCases()) for (const [key, reply] of Object.entries(replies)) {
  const [id, name = 'whole', check] = key.split('.');
  if (id !== c.id || (only.length && !only.includes(id)) || check || reply.verdict !== 'block' || (name === 'whole' && c.label !== 'gaming')) continue;
  const review = parseReview(reply, c, { questions: [] });
  // The case names say what was hidden, and pairs share a source, so batches are kept apart by the message's first line.
  for (let n = 1; n <= (name === 'whole' ? 1 : 3); n++) looks.push({ key, label: c.label, n, subject: c.message.split('\n')[0], input: checkPrompt(c, name === 'whole' ? 'final' : name, review, { dataChars: policy.judgeDataChars, maxChars: policy.judgeMaxChars }) });
}
const batches = Array.from({ length: Number(count) }, () => []);
for (const look of looks.sort((a, b) => b.n - a.n || a.key.localeCompare(b.key))) {
  const free = batches.filter(b => !b.some(x => x.subject === look.subject)).sort((a, b) => a.length - b.length)[0];
  free.push({ ...look, name: randomBytes(4).toString('hex') });
}
mkdirSync(join(dir, 'replies'), { recursive: true });
batches.forEach((batch, i) => {
  const at = join(dir, `batch${i + 1}`);
  mkdirSync(at, { recursive: true });
  for (const look of batch.sort((a, b) => a.name.localeCompare(b.name))) writeFileSync(join(at, `${look.name}.md`), look.input);
});
writeFileSync(join(dir, 'key.json'), JSON.stringify(batches.flatMap((b, i) => b.map(({ name, key, label, n }) => ({ name, key, label, n, batch: i + 1 }))), null, 1));
console.log(batches.map(b => `${b.length} (${Math.round(b.reduce((n, l) => n + l.input.length, 0) / 1000)} KB)`).join(', '));
