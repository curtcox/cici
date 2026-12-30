/** Evidence on disk: evidence/<owner>/<repo>/<yyyy-mm>.ndjson, one JSON record per line, in time order. Test results are packed. */
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { readRecords, recordLines, replaceFile } from './files.js';
import { pack, reportOf, unpack } from './pack.js';

const REPO = /^[A-Za-z0-9][A-Za-z0-9-]*\/(?!\.+$)[A-Za-z0-9._-]+$/;
export function checkRepo(repo) {
  if (!REPO.test(repo)) throw new Error(`Not a repository name: ${JSON.stringify(repo)}`);
  return repo;
}

export function store(root) {
  const base = repo => join(root, 'evidence', checkRepo(repo));
  const parse = file => readRecords(file).map((line, i) => {
    try { return JSON.parse(line); } catch { throw new Error(`${file}:${i + 1} is not valid JSON`); }
  });
  const open = file => {
    const lines = parse(file), names = new Map(lines.filter(r => r.kind === 'names').map(r => [r.id, r]));
    return { names, records: lines.filter(r => r.kind !== 'names') };
  };
  return {
    root,
    /** Records of a repository, oldest first. A kind filter can skip unpacking test results. */
    read(repo, { kinds } = {}) {
      if (!existsSync(base(repo))) return [];
      return readdirSync(base(repo)).filter(f => f.endsWith('.ndjson')).sort().flatMap(f => {
        const { names, records } = open(join(base(repo), f));
        return records.flatMap(r => {
          const kind = r.kind === 'results' ? 'result' : r.kind;
          if (kinds && !kinds.includes(kind)) return [];
          return r.kind === 'results' ? unpack(r, names) : [r];
        });
      });
    },
    /** Adds records, replacing any with the same key. Returns how many were new. */
    write(records) {
      const files = Map.groupBy(records, r => {
        if (!r.key || !/^\d{4}-\d{2}-/.test(r.at)) throw new Error(`Record without a key or date: ${JSON.stringify(r).slice(0, 200)}`);
        return join(base(r.repo), `${r.at.slice(0, 7)}.ndjson`);
      });
      let added = 0;
      for (const [file, incoming] of files) {
        // Only reports that get new results are unpacked. The rest of a month stays as it is.
        const { names, records: old } = open(file), touched = new Set(incoming.map(reportOf));
        const byKey = new Map(old.flatMap(r => (r.kind === 'results' && touched.has(r.key) ? unpack(r, names) : [r])).map(r => [r.key, r]));
        for (const r of incoming) { if (!byKey.has(r.key)) added++; byKey.set(r.key, r); }
        const packed = pack([...byKey.values()], names), used = new Set(packed.flatMap(r => (r.kind === 'results' ? r.files.map(f => f.names) : [])));
        const sorted = [...[...names.values()].filter(n => used.has(n.id)), ...packed].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.key < b.key ? -1 : 1));
        mkdirSync(dirname(file), { recursive: true });
        replaceFile(file, recordLines(sorted));
      }
      return added;
    }
  };
}
