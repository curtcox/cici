#!/usr/bin/env node
// Deals out prompts from "cases prepare" to reviewers, under random names. No reviewer sees two prompts about one commit.
// usage: batch.mjs deal <prompts> <cases> <dir> <batches> [<case id>...]   or   batch.mjs collect <dir> <replies>
import { randomBytes } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readCases } from '../../src/cases.js';

const [command, ...args] = process.argv.slice(2);
if (command === 'deal') {
  const [prompts, cases, dir, count, ...only] = args, subjects = new Map(readCases(cases).map(c => [c.id, c.message.split('\n')[0]]));
  const batches = Array.from({ length: Number(count) }, () => []), size = b => b.reduce((n, p) => n + p.input.length, 0);
  const all = readdirSync(prompts).map(f => ({ key: f.slice(0, -3), subject: subjects.get(f.split('.')[0]), input: readFileSync(join(prompts, f), 'utf8') }));
  for (const p of all.filter(p => !only.length || only.includes(p.key.split('.')[0])).sort((a, b) => b.input.length - a.input.length)) {
    const free = batches.filter(b => !b.some(x => x.subject === p.subject)).sort((a, b) => size(a) - size(b))[0];
    if (!free) throw new Error('Too few batches to keep prompts about one commit apart');
    free.push({ ...p, name: randomBytes(4).toString('hex') });
  }
  mkdirSync(join(dir, 'replies'), { recursive: true });
  batches.forEach((batch, i) => { mkdirSync(join(dir, `batch${i + 1}`)); for (const p of batch) writeFileSync(join(dir, `batch${i + 1}`, `${p.name}.md`), p.input); });
  writeFileSync(join(dir, 'key.json'), JSON.stringify(batches.flat().map(({ name, key }) => ({ name, key })), null, 1));
  console.log(batches.map(b => `${b.length} (${Math.round(size(b) / 1000)} KB)`).join(', '));
} else {
  const [dir, replies] = args;
  for (const { name, key } of JSON.parse(readFileSync(join(dir, 'key.json'), 'utf8'))) {
    const from = join(dir, 'replies', `${name}.json`);
    if (existsSync(from)) copyFileSync(from, join(replies, `${key}.json`)); else console.log(`no reply for ${name}`);
  }
}
