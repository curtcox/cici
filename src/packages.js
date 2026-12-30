/** The packages in one repository: which one a file belongs to, what each needs, and which files an import of one means. */
import { readFileSync } from 'node:fs';
import { join, posix } from 'node:path';

const MANIFEST = /(^|\/)package\.json$/, SECTIONS = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'];
/** The folder a file is in. The top one is "". */
const folderOf = file => { const dir = posix.dirname(file); return dir === '.' ? '' : dir; };

/** Every file that an entry of "exports" can mean, whatever the conditions. */
const targets = x => (typeof x === 'string' ? [x] : x && typeof x === 'object' ? Object.values(x).flatMap(targets) : []);

function exported({ exports, main, module, types }, path) {
  if (exports == null) return path === '.' ? [main, module, types, 'index'].filter(Boolean) : [path];
  const map = typeof exports === 'object' && Object.keys(exports).some(k => k.startsWith('.')) ? exports : { '.': exports };
  if (Object.hasOwn(map, path)) return targets(map[path]);
  return Object.entries(map).flatMap(([key, value]) => {
    const [before, after] = key.split('*');
    if (after === undefined || !path.startsWith(before) || !path.endsWith(after) || path.length < key.length) return [];
    return targets(value).map(t => t.replaceAll('*', path.slice(before.length, path.length - after.length)));
  });
}

export const packageFolders = files => files.filter(f => MANIFEST.test(f)).map(folderOf);

/** @param {string} root @param {string[]} files repository paths */
export function packages(root, files) {
  const all = new Map([['', {}]]), byName = new Map();
  for (const folder of packageFolders(files)) {
    // A broken manifest is a problem for the package manager, or part of a test.
    try { all.set(folder, JSON.parse(readFileSync(join(root, folder, 'package.json'), 'utf8')) ?? {}); } catch { all.set(folder, {}); }
  }
  for (const [folder, { name }] of all) if (name) byName.set(name, [...(byName.get(name) ?? []), folder]);
  const listed = folder => Object.keys(Object.assign({}, ...SECTIONS.map(s => all.get(folder)[s])));
  /** The folder of the package that a file is in. */
  const owner = file => { let dir = folderOf(file); while (!all.has(dir)) dir = folderOf(dir); return dir; };
  return {
    owner,
    /** Whether a file may import a package by this name: its own, or one that its package or the top one lists. */
    knows: (file, name) => [owner(file), ''].some(f => all.get(f).name === name || listed(f).includes(name)),
    /** Where in the repository an import of a package can lead, without endings. Null when the package isn't here. */
    find(name, path) {
      const folders = byName.get(name);
      return folders ? folders.map(folder => ({ folder, paths: exported(all.get(folder), path).map(p => posix.join(folder, p)) })) : null;
    },
    /** A package and all the others here that it needs. */
    needs(folder) {
      const found = new Set([folder]);
      for (const f of found) for (const name of listed(f)) for (const other of byName.get(name) ?? []) found.add(other);
      return found;
    }
  };
}
