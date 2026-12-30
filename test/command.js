/** Runs cici's commands as someone would, in a repository of their own. */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { store } from '../src/store.js';
import { repository } from './fixture.js';

export const CLI = fileURLToPath(new URL('../src/cli.js', import.meta.url));
/** Commands that read or write evidence. */
const KEEPS = new Set(['decide', 'judge', 'overturn', 'respond', 'tasks', 'answer', 'report', 'cost']);
/** A repository to run cici in. `cici(...)` gives what it printed and its exit code. */
export function setup(t, files = { 'src/a.js': 'export const a = 1;' }, config = {}) {
  const repo = repository(t, files);
  repo.put({ 'cici.json': JSON.stringify({ repos: ['o/r'], base: 'HEAD', tests: [{ name: 'unit', adapter: 'node-test', files: ['*.test.js'] }], ...config }) });
  repo.commit('Set up');
  const cici = (...args) => { const r = spawnSync(process.execPath, [CLI, ...args, ...(KEEPS.has(args[0]) ? ['--store', '.git/store'] : [])], { cwd: repo.root, encoding: 'utf8', env: { ...process.env, GITHUB_ACTIONS: '' } }); return { code: r.status, out: r.stdout, err: r.stderr }; };
  return { ...repo, cici, evidence: store(join(repo.root, '.git/store')), read: name => readFileSync(join(repo.root, name), 'utf8') };
}
