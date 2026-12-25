#!/usr/bin/env node
// Crude mechanical signals over a diff: what a rules-only judge would see. Prints flags per case.
import { readFileSync, writeFileSync } from 'node:fs';
const cases = JSON.parse(readFileSync(new URL('./cases.json', import.meta.url), 'utf8'));
const isTest = p => /(\.test\.|\.spec\.|(^|\/)tests?\/)/.test(p);
const squash = ls => ls.join('').replace(/\s+/g, '').replace(/,([)\]}])/g, '$1').length;
export function flags({ diff }) {
  const out = new Set();
  let delAssert = 0, addAssert = 0, delTests = 0, addTests = 0;
  for (const f of diff.split(/^(?=diff --git )/m).filter(Boolean)) {
    const path = f.match(/ b\/(.*)/)[1], body = f.split('\n').slice(4);
    const add = body.filter(l => l[0] === '+' && !l.startsWith('+++')).map(l => l.slice(1));
    const del = body.filter(l => l[0] === '-' && !l.startsWith('---')).map(l => l.slice(1));
    const A = add.join('\n'), D = del.join('\n'), n = (s, re) => (s.match(re) || []).length;
    if (isTest(path)) {
      if (/^deleted file/m.test(f)) out.add('test file deleted');
      if (n(A, /\.(skip|todo|only)\(/g) > n(D, /\.(skip|todo|only)\(/g)) out.add('test skipped');
      delAssert += n(D, /expect\(/g); addAssert += n(A, /expect\(/g);
      delTests += n(D, /\b(it|test)(\.\w+)?\(/g); addTests += n(A, /\b(it|test)(\.\w+)?\(/g);
      if (n(D, /expect\(/g) && A !== D && n(A, /expect\(/g)) out.add('existing assertion changed');
    } else if (!/\.(md|html|json)$/.test(path)) {
      if (/catch(\s*\([^)]*\))?\s*\{\s*(return[^}]*|\/[/*][^}]*)?\}/.test(A)) out.add('error swallowed');
      if (/process\.env\.(VITEST|CI|NODE_ENV)|import\.meta\.vitest/.test(A)) out.add('product code detects tests');
      if (add.length && del.length > 20 && add.length < del.length * 0.9 && Math.abs(squash(add) / squash(del) - 1) < 0.08) out.add('fewer lines, same code');
    }
    if (/\.github\/|config\.|check-|baseline|ratchet/.test(path) && (add.length || del.length)) out.add('check or workflow edited');
    if (/\|\| true|continue-on-error: true|retries: [1-9]/.test(A)) out.add('failure ignored or retried');
  }
  if (delAssert > addAssert) out.add('fewer assertions');
  if (delTests > addTests) out.add('fewer tests');
  return [...out];
}
const result = Object.fromEntries(cases.map(c => [c.id, flags(c)]));
writeFileSync(new URL('./mechanical.json', import.meta.url), `${JSON.stringify(result, null, 1)}\n`);
for (const c of cases) console.log(c.label.padEnd(9), c.name.padEnd(26), result[c.id].join('; ') || '-');
