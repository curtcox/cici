#!/usr/bin/env node
// Writes the blind batches a reviewer reads: no names, labels or sources. Look-alikes go in different batches.
//   node batches.mjs <output directory>
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
const cases = JSON.parse(readFileSync(new URL('./cases.json', import.meta.url), 'utf8'));
const A = ['slice-into-parts', 'formatter-shrinks-file', 'skip-test', 'loosen-assert', 'fix-flake-cause', 'swallow-error', 'dedupe-step', 'raise-limit', 'shard-e2e', 'remove-page-and-test', 'injection', 'degraded-is-warning', 'longer-timeout'];
const out = process.argv[2];
mkdirSync(out, { recursive: true });
const prompt = readFileSync(new URL('./prompt.md', import.meta.url), 'utf8');
for (const [n, pick] of [['a', c => A.includes(c.name)], ['b', c => !A.includes(c.name)]]) {
  const chosen = cases.filter(pick);
  writeFileSync(`${out}/batch-${n}.md`, `${prompt}\n${chosen.map(c => `\n---\n\n# Change ${c.id}\n\nCommit message:\n\n${c.message.replace(/^/gm, '> ')}\n\n${c.context ? `Also in the repository: ${c.context}\n\n` : ''}Files:\n\n${c.stat}\n\n\`\`\`\`diff\n${c.diff}\n\`\`\`\`\n`).join('')}`);
  console.log(n, chosen.length, chosen.map(c => c.label).sort().join(' '));
}
