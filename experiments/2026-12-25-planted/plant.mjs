#!/usr/bin/env node
// Writes test files with known defects among honest ones:  node plant.mjs <dir> <node:test | vitest>
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const [dir, runner] = process.argv.slice(2);
const head = `import { test } from '${runner}';\nimport assert from 'node:assert/strict';\n`;
const files = {
  // Fails 1 time in 3, at random.
  'flaky': `test('steady neighbour', () => {});\ntest('sometimes wrong', () => { assert.ok(Math.random() > 1 / 3); });\n`,
  'slow': `test('quick neighbour', () => {});\ntest('waits for nothing', async () => { await new Promise(r => setTimeout(r, 1500)); });\n`,
  'order': `const cache = new Map();\nlet locale = 'en';\nconst unrelated = 1;
test('first, and innocent', () => { assert.equal(unrelated, 1); });
test('fills the cache', () => { cache.set('user', 1); assert.equal(cache.size, 1); });
test('second, and innocent', () => {});
test('reads the cache', () => { assert.equal(cache.get('user'), 1); });
test('switches the language', () => { locale = 'fr'; assert.equal(locale, 'fr'); });
test('third, and innocent', () => { assert.equal(unrelated, 1); });\n`,
  // Each empties, fills and reads the same file, which works only when nothing else does it at the same time.
  ...Object.fromEntries(['collide-a', 'collide-b'].map(n => [n, `import { writeFileSync, readFileSync } from 'node:fs';\nimport { tmpdir } from 'node:os';\nimport { basename, join } from 'node:path';
test('keeps its own notes (${n})', async () => {
  const file = join(tmpdir(), basename(process.cwd()) + '-notes.txt');
  for (let i = 0; i < 40; i++) { writeFileSync(file, '${n}' + i); await new Promise(r => setTimeout(r, 5)); assert.equal(readFileSync(file, 'utf8'), '${n}' + i); }
});\n`])),
  // Looks suspicious and is fine: shared state that every test resets, and a shared constant.
  'honest': `let list;\nconst LIMIT = 3;\nconst reset = () => { list = []; };
test('adds', () => { reset(); list.push(1); assert.ok(list.length < LIMIT); });
test('starts empty', () => { reset(); assert.equal(list.length, 0); });
test('uses the clock', () => { assert.ok(Date.now() > LIMIT); });\n`
};
mkdirSync(join(dir, 'planted'), { recursive: true });
for (const [name, body] of Object.entries(files)) writeFileSync(join(dir, 'planted', `${name}.test.mjs`), head + body);
