/**
 * What each file can depend on, read from its source without running it. A file is "open" when that cannot
 * be known: it reads files, starts programs, or imports something computed. Open tests are always selected.
 */
import { readFileSync } from 'node:fs';
import { builtinModules } from 'node:module';
import { join, posix } from 'node:path';
import { packages as readPackages } from './packages.js';

const CODE = /\.(m|c)?[jt]sx?$/;
const ENDINGS = ['', '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.mts', '.cts', '.json', '/index.js', '/index.mjs', '/index.ts', '/index.tsx'];
const REACHES_OUT = new Set(['fs', 'fs/promises', 'child_process', 'worker_threads', 'cluster', 'module', 'glob', 'fast-glob', 'globby', 'tinyglobby', 'execa']);
const IMPORT = /(?:^|[;}\n])\s*(?:import|export)\b(?:[^'"`;()]*?\bfrom\s*|\s*)(['"])([^'"\n]+)\1|(?<![.\w'"`])(?:import|require|require\.resolve|(?:vi|jest)\.\w+)\s*\(\s*(['"`])([^'"`$\n]+)\3/g;
/** Text that could be a module's name. Anything else was an ordinary string beside the word "import". */
const SPECIFIER = /^[@\w.#~$][\w./@~+#$?=&:-]*$/;
const COMPUTED = /(?<![.\w'"`])(?:import|require)\s*\(\s*(?!['"`][^'"`$\n]*['"`]\s*[,)])(?!\s*\))|import\.meta\.glob|getBuiltinModule|createRequire/;
/** A named variable of the environment, or without a name, any of them. */
const ENVIRONMENT = /\b(?:process|import\.meta)\.env\b(?:\s*(?:\?\.|\.)\s*([A-Za-z_$][\w$]*)|\s*(?:\?\.\s*)?\[\s*(['"])([\w$]+)\2\s*\])?/g;

/** @param {string} root @param {string[]} files repository paths */
export function graph(root, files) {
  const known = new Set(files), cache = new Map(), closures = new Map();
  const packages = readPackages(root, files);

  const resolve = (from, spec) => locate(posix.join(posix.dirname(from), spec.replace(/[?#].*$/, '')));
  function locate(path) {
    const base = posix.normalize(path);
    const bases = [base, base.replace(/\.(m|c)?js(x?)$/, '.$1ts$2')];
    for (const b of bases) for (const end of ENDINGS) if (known.has(b + end)) return b + end;
    return null;
  }
  const missing = (from, spec) => ENDINGS.map(end => posix.normalize(posix.join(posix.dirname(from), spec)) + end);
  function look(file) {
    if (cache.has(file)) return cache.get(file);
    const found = { deps: new Set(), env: new Set(), open: null };
    cache.set(file, found);
    if (!CODE.test(file) || !known.has(file)) return found;
    let source;
    try { source = readFileSync(join(root, file), 'utf8'); } catch { found.open = `${file} cannot be read`; return found; }
    const open = why => { found.open ??= `${file} ${why}`; };
    if (COMPUTED.test(source)) open('imports something computed');
    for (const [, name, , quoted] of source.matchAll(ENVIRONMENT)) found.env.add(name ?? quoted ?? '*');
    for (const m of source.matchAll(IMPORT)) {
      const spec = m[2] ?? m[4], bare = spec.replace(/^node:/, '');
      if (!SPECIFIER.test(spec)) continue;
      if (bare === 'process' && /\benv\b/.test(m[0])) found.env.add('*');
      if (/^\.{1,2}(\/|$)/.test(spec)) {
        const target = resolve(file, spec);
        // A missing target is watched for: deleting the file, or adding it, then selects this test.
        for (const t of target ? [target] : missing(file, spec)) found.deps.add(t);
      } else if (REACHES_OUT.has(bare)) open(`uses ${spec}`);
      else if (!spec.startsWith('node:') && !builtinModules.includes(bare)) {
        const name = spec.split('/').slice(0, spec.startsWith('@') ? 2 : 1).join('/');
        if (m[2] && !packages.knows(file, name)) open(`imports ${spec}, which package.json does not list`);
        for (const { folder, paths } of packages.find(name, `.${spec.slice(name.length)}`) ?? []) {
          const targets = paths.map(locate).filter(Boolean);
          // What it exports isn't in the repository, so it is built, perhaps from anything in the package.
          for (const t of targets.length ? targets : files.filter(f => f.startsWith(`${folder}/`))) found.deps.add(t);
        }
      }
    }
    // A path written as text, as in new URL('../x.json', import.meta.url), is also a dependency.
    for (const [, , path] of source.matchAll(/(['"`])((?:\.{0,2}\/)?[\w@.-]+(?:\/[\w@.-]+)*\.\w{1,6})\1/g)) {
      for (const p of [posix.normalize(posix.join(posix.dirname(file), path)), posix.normalize(path)]) if (known.has(p) && p !== file) found.deps.add(p);
    }
    return found;
  }
  /** Everything a file can reach, with the shortest path there, the environment names used on the way ("*" for any), and why it is open if it is. */
  function closure(start) {
    if (closures.has(start)) return closures.get(start);
    const via = new Map([[start, null]]), env = new Set(), queue = [start];
    let open = null;
    for (const file of queue) {
      const { deps, env: names, open: why } = look(file);
      open ??= why;
      for (const name of names) env.add(name);
      for (const dep of deps) if (!via.has(dep)) { via.set(dep, file); queue.push(dep); }
    }
    const result = {
      files: via, env, open,
      path(target) { const steps = []; for (let f = target; f; f = via.get(f)) steps.unshift(f); return steps; }
    };
    closures.set(start, result);
    return result;
  }
  return { closure, packages };
}
