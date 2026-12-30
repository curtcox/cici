/** A throwaway git repository with its own tests, for running cici on. */
import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { localState, stateDir } from '../src/local.js';
import { readConfig } from '../src/suites.js';

/** An empty folder that is gone after the test. */
export function folder(t) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'cici-fixture-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** Waits until something holds, and says what it saw last. The test decides whether that is good enough. */
export async function until(look, holds, ms = 15_000) {
  const end = Date.now() + ms;
  let seen = look();
  while (!holds(seen) && Date.now() < end) { await new Promise(r => setTimeout(r, 50)); seen = look(); }
  return seen;
}

export function repository(t, files) {
  const root = folder(t);
  const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8', stdio: 'pipe' }).trim();
  const put = more => { for (const [name, body] of Object.entries(more)) { mkdirSync(dirname(join(root, name)), { recursive: true }); writeFileSync(join(root, name), body); } };
  const save = message => { git('add', '-A'); git('commit', '-qm', message, '--allow-empty'); };
  const commit = message => { save(message); return git('rev-parse', 'HEAD'); };
  git('init', '-q', '-b', 'main');
  // Written at once, and without the upkeep that git otherwise starts after each commit, because a suite makes hundreds of them.
  appendFileSync(join(root, '.git/config'), '[user]\n\tname = t\n\temail = t@example.invalid\n[commit]\n\tgpgsign = false\n[maintenance]\n\tauto = false\n');
  put({ 'package.json': '{"type":"module"}', ...files });
  save('start');
  const settings = (extra = {}) => put({ 'cici.json': JSON.stringify({ base: 'HEAD', tests: [{ name: 'unit', adapter: 'node-test', files: ['**/*.test.js'] }], ...extra }) });
  const config = extra => { settings(extra); return readConfig(root); };
  settings(); save('config');
  return { root, git, put, save, commit, config, state: () => localState(stateDir(root)) };
}
/** Source of a test file. */
export const tests = (bodies, head = '') => `import { test } from 'node:test'; import assert from 'node:assert/strict';\n${head}\n${Object.entries(bodies).map(([n, b]) => `test('${n}', () => { ${b} });`).join('\n')}\n`;
/** Two pieces of code, each with its own test. */
export const source = { 'src/a.js': 'export const a = 1;', 'src/b.js': 'export const b = 1;', 'a.test.js': tests({ a: 'assert.equal(a, 1);' }, `import { a } from './src/a.js';`), 'b.test.js': tests({ b: 'assert.equal(b, 1);' }, `import { b } from './src/b.js';`) };
export const outcomes = run => Object.fromEntries(run.results.map(r => [r.test, r.outcome]));
