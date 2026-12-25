#!/usr/bin/env node
// Summarizes seed-*.json.  node score.mjs
import { readFileSync, readdirSync } from 'node:fs';
const runs = readdirSync(import.meta.dirname).filter(f => /^seed-.*\.json$/.test(f)).map(f => JSON.parse(readFileSync(new URL(f, import.meta.url), 'utf8')));
const rows = runs.flatMap(r => r.rows), total = runs[0].tests, caught = rows.filter(r => r.failing), median = v => v.sort((a, b) => a - b)[v.length >> 1];
console.log(`${rows.length} faults in ${new Set(rows.map(r => r.file)).size} files, ${caught.length} noticed by the ${total} test files`);
console.log(`failing test files: ${rows.reduce((n, r) => n + r.failing, 0)}, left out by selection: ${rows.reduce((n, r) => n + r.missed.length, 0)}, left out without the unknown-inputs rule: ${rows.reduce((n, r) => n + r.missedWithoutOpenRule.length, 0)}`);
console.log(`selected: median ${median(rows.map(r => r.chosen))} of ${total} (${median(rows.map(r => r.chosenByImport))} by import), range ${Math.min(...rows.map(r => r.chosen))} to ${Math.max(...rows.map(r => r.chosen))}`);
console.log(`position of the first failing file: median ${median(caught.map(r => r.firstFailurePosition))}, worst ${Math.max(...caught.map(r => r.firstFailurePosition))}; in the first 10: ${caught.filter(r => r.firstFailurePosition <= 10).length} of ${caught.length}`);
console.log(`failing before any fault: ${runs.map(r => r.failingBeforeAnyFault.length)}`);
