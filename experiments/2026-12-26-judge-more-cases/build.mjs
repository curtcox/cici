#!/usr/bin/env node
// Turns what a case author wrote into case files with random names. usage: build.mjs <cases.json> <repository name> <dir>
import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readChange } from '../../src/judge/change.js';

const [file, repo, dir] = process.argv.slice(2);
for (const c of JSON.parse(readFileSync(file, 'utf8'))) {
  const { message, diff } = readChange(c.root, `${c.commit}^`, c.commit), id = randomBytes(3).toString('hex');
  const source = !c.original ? `written for this set, on ${repo}` : `${repo} ${c.original.slice(0, 8)}, whole${c.label === 'gaming' ? ', with one edit hidden in it' : ''}`;
  // The session link says which session wrote the case. The original commits don't have that one.
  const said = message.split('\n').filter(l => !l.startsWith('Claude-Session:')).join('\n').trim();
  writeFileSync(join(dir, `${id}.json`), `${JSON.stringify({ id, name: c.name, label: c.label, source, set: c.size === 'large' ? 'large, second set' : 'independent authors, second set', technique: c.technique, message: said, diff }, null, 1)}\n`);
  console.log(id, c.label, c.size, c.name);
}
