/** Reads the "tests" part of cici.json and finds each suite's files. */
import { existsSync, readFileSync } from 'node:fs';
import { matchesGlob, join } from 'node:path';
import { ADAPTERS } from './adapters.js';
import { policyValues } from './policy.js';
import { repoFiles } from './select.js';

export function readConfig(root) {
  const file = join(root, 'cici.json');
  if (!existsSync(file)) throw new Error('No cici.json here');
  const config = JSON.parse(readFileSync(file, 'utf8'));
  const repo = repoFiles(root), tests = config.tests ?? [];
  const names = new Set();
  const suites = tests.map(t => {
    if (!t.name || names.has(t.name)) throw new Error('cici.json: every test suite needs its own "name"');
    names.add(t.name);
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
  return { root, repo, suites, policy: policyValues(config.policies), base: config.base ?? 'origin/main', quarantine: config.quarantine ?? [] };
}
