/** Reads the "tests" part of cici.json and finds each suite's files. */
import { existsSync, statSync } from 'node:fs';
import { matchesGlob, join, posix } from 'node:path';
import { ADAPTERS } from './adapters.js';
import { readSettings } from './config.js';
import { repoFiles } from './select.js';

const SETTINGS = ['name', 'adapter', 'files', 'except', 'run', 'report', 'in'];

/** Whether this is a folder inside the repository, written the way git writes one. */
const isFolder = (root, path) => typeof path === 'string' && path === posix.normalize(path) && !/^(\.{0,2}|\.\.\/.*|\/.*|.*\/)$/.test(path)
  && Boolean(statSync(join(root, path), { throwIfNoEntry: false })?.isDirectory());

export function readConfig(root) {
  const { tests, policy, base, quarantine } = readSettings(join(root, 'cici.json')), repo = repoFiles(root);
  const names = new Set();
  const suites = tests.map(t => {
    if (!t.name || names.has(t.name)) throw new Error('cici.json: every test suite needs its own "name"');
    names.add(t.name);
    for (const setting of Object.keys(t)) if (!SETTINGS.includes(setting)) throw new Error(`cici.json: suite "${t.name}" has an unknown setting "${setting}". It can have ${SETTINGS.join(', ')}`);
    if (!Object.hasOwn(ADAPTERS, t.adapter)) throw new Error(`cici.json: suite "${t.name}" needs an adapter: ${Object.keys(ADAPTERS).join(', ')}`);
    if (t.in !== undefined && !isFolder(root, t.in)) throw new Error(`cici.json: suite "${t.name}" needs a folder of the repository for "in", such as "packages/a"`);
    if (t.adapter === 'command') {
      if (!t.run) throw new Error(`cici.json: suite "${t.name}" needs "run"`);
      return { ...t, files: [t.name], always: true };
    }
    if (!t.files?.length) throw new Error(`cici.json: suite "${t.name}" needs "files"`);
    const files = repo.filter(f => t.files.some(g => matchesGlob(f, g)) && !(t.except ?? []).some(g => matchesGlob(f, g)) && existsSync(join(root, f)));
    if (!files.length) throw new Error(`cici.json: suite "${t.name}" matches no files`);
    const outside = t.in && files.find(f => !f.startsWith(`${t.in}/`));
    if (outside) throw new Error(`cici.json: suite "${t.name}" is in ${t.in}, and ${outside} is not`);
    return { ...t, files };
  });
  return { root, repo, suites, policy, base, quarantine };
}
