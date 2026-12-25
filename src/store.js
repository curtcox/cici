/** Evidence on disk: evidence/<owner>/<repo>/<yyyy-mm>.ndjson, one JSON record per line, in time order. */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const REPO = /^[A-Za-z0-9][A-Za-z0-9-]*\/(?!\.+$)[A-Za-z0-9._-]+$/;
export function checkRepo(repo) {
  if (!REPO.test(repo)) throw new Error(`Not a repository name: ${JSON.stringify(repo)}`);
  return repo;
}

export function store(root) {
  const base = repo => join(root, 'evidence', checkRepo(repo));
  const parse = file => existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).map((line, i) => {
    try { return JSON.parse(line); } catch { throw new Error(`${file}:${i + 1} is not valid JSON`); }
  }) : [];
  return {
    root,
    /** Every record of a repository, oldest first. */
    read(repo) {
      if (!existsSync(base(repo))) return [];
      return readdirSync(base(repo)).filter(f => f.endsWith('.ndjson')).sort().flatMap(f => parse(join(base(repo), f)));
    },
    /** Adds records, replacing any with the same key. Returns how many were new. */
    write(records) {
      const files = Map.groupBy(records, r => {
        if (!r.key || !/^\d{4}-\d{2}-/.test(r.at)) throw new Error(`Record without a key or date: ${JSON.stringify(r).slice(0, 200)}`);
        return join(base(r.repo), `${r.at.slice(0, 7)}.ndjson`);
      });
      let added = 0;
      for (const [file, incoming] of files) {
        const byKey = new Map(parse(file).map(r => [r.key, r]));
        for (const r of incoming) { if (!byKey.has(r.key)) added++; byKey.set(r.key, r); }
        const sorted = [...byKey.values()].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.key < b.key ? -1 : 1));
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, sorted.map(r => `${JSON.stringify(r)}\n`).join(''));
      }
      return added;
    }
  };
}
