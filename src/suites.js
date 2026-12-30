/** Reads the "tests" part of cici.json and finds each suite's files. */
import { existsSync } from 'node:fs';
import { matchesGlob, join } from 'node:path';
import { ADAPTERS } from './adapters.js';
import { readSettings } from './config.js';
import { repoFiles } from './select.js';

const SETTINGS = ['name', 'adapter', 'files', 'except', 'run', 'report'];

export function readConfig(root) {
  const { tests, policy, base, quarantine } = readSettings(join(root, 'cici.json')), repo = repoFiles(root);
  const names = new Set();
  const suites = tests.map(t => {
    if (!t.name || names.has(t.name)) throw new Error('cici.json: every test suite needs its own "name"');
    names.add(t.name);
    for (const setting of Object.keys(t)) if (!SETTINGS.includes(setting)) throw new Error(`cici.json: suite "${t.name}" has an unknown setting "${setting}". It can have ${SETTINGS.join(', ')}`);
    if (!Object.hasOwn(ADAPTERS, t.adapter)) throw new Error(`cici.json: suite "${t.name}" needs an adapter: ${Object.keys(ADAPTERS).join(', ')}`);
    if (t.adapter === 'command') {
      if (!t.run) throw new Error(`cici.json: suite "${t.name}" needs "run"`);
      return { ...t, files: [t.name], always: true };
    }
    if (!t.files?.length) throw new Error(`cici.json: suite "${t.name}" needs "files"`);
    const files = repo.filter(f => t.files.some(g => matchesGlob(f, g)) && !(t.except ?? []).some(g => matchesGlob(f, g)) && existsSync(join(root, f)));
    if (!files.length) throw new Error(`cici.json: suite "${t.name}" matches no files`);
    return { ...t, files };
  });
  return { root, repo, suites, policy, base, quarantine };
}
