#!/usr/bin/env node
// Does selection leave out tests that would have failed? Breaks one source file at a time in a throwaway
// Vitest repository, runs every test, and compares the failing files with the ones cici would have chosen.
//   node misses.mjs <clone with dependencies installed> <mutants> <seed> <output.json>
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { graph } from '../../src/graph.js';
import { repoFiles, select } from '../../src/select.js';
const [root, count, seed, out] = process.argv.slice(2);
let state = Number(seed); const random = n => { state = (state * 1103515245 + 12345) % 2147483648; return Math.floor((state / 2147483648) * n); };
const files = repoFiles(root), tests = files.filter(f => /\.test\.js$/.test(f) && /^(src|scripts|spec)\//.test(f));
const sources = files.filter(f => /^src\/.*\.js$/.test(f) && !/\.test\.js$|vendor/.test(f));
// Small faults of the kinds people make.
const FAULTS = [[/ === /g, ' !== '], [/ && /g, ' || '], [/ < /g, ' >= '], [/ > /g, ' <= '], [/return (?=[\w(])/g, 'return !'], [/\btrue\b/g, 'false'], [/ \+ /g, ' - ']];
const run = () => {
  const report = join(root, 'node_modules/.cici-run.json');
  spawnSync(process.execPath, ['node_modules/vitest/vitest.mjs', 'run', '--reporter=json', `--outputFile=${report}`], { cwd: root, env: { ...process.env, CI: '1' }, stdio: 'ignore', timeout: 120_000 });
  return JSON.parse(readFileSync(report, 'utf8')).testResults.filter(t => t.status === 'failed').map(t => relative(root, t.name));
};
const clean = run();
const rows = [];
while (rows.length < Number(count)) {
  const file = sources[random(sources.length)], path = join(root, file), before = readFileSync(path, 'utf8');
  const [from, to] = FAULTS[random(FAULTS.length)], spots = [...before.matchAll(from)].filter(m => !/^\s*(\*|\/\/|\/\*|import)/.test(before.slice(before.lastIndexOf('\n', m.index) + 1)));
  if (!spots.length) continue;
  const at = spots[random(spots.length)];
  writeFileSync(path, before.slice(0, at.index) + to + before.slice(at.index + at[0].length));
  try {
    const failing = run().filter(f => !clean.includes(f));
    const choice = select({ changed: [file], suites: [{ name: 'unit', files: tests }], graph: graph(root, files), repo: files });
    const chosen = choice.selected.map(s => s.file), known = choice.selected.filter(s => !s.why.startsWith('its inputs are unknown')).map(s => s.file);
    const first = chosen.findIndex(f => failing.includes(f));
    rows.push({ file, line: before.slice(0, at.index).split('\n').length, fault: `${at[0].trim()} -> ${to.trim()}`, failing: failing.length, chosen: chosen.length, chosenByImport: known.length, missed: failing.filter(f => !chosen.includes(f)), missedWithoutOpenRule: failing.filter(f => !known.includes(f)), firstFailurePosition: first + 1 });
    console.log(JSON.stringify(rows.at(-1)));
  } finally { writeFileSync(path, before); }
}
writeFileSync(out, `${JSON.stringify({ root: 'curtcox/cronly', commit: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(), seed: Number(seed), tests: tests.length, failingBeforeAnyFault: clean, rows }, null, 1)}\n`);
