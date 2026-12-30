/**
 * How test results are kept in a file. A run of a big suite says almost the same as the run before it, so each test
 * file's names are written once ("names"), and each run only refers to them and adds its times ("results"). Nothing
 * is lost: unpacking gives back every "result" record as it was.
 */
import { createHash } from 'node:crypto';
import { makeRecord } from './records.js';

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const OWN = new Set(['key', 'test', 'ms', 'file', 'digest']);

/** The part of a result's key that all results of one report share, or null for any other record. */
export const reportOf = r => (r.kind === 'result' && typeof r.test === 'string' && /\/\d+$/.test(r.key) ? r.key.slice(0, r.key.lastIndexOf('/') + 1) : null);

function packReport(prefix, results, names) {
  const byIndex = results.toSorted((a, b) => a.key.slice(prefix.length) - b.key.slice(prefix.length)), [first] = byIndex;
  // The place in the list is a test's number, so a list with gaps is left as it is.
  if (byIndex.some((r, i) => r.key !== `${prefix}${i}`)) return results;
  const shared = Object.fromEntries(Object.entries(first).filter(([k, v]) => !OWN.has(k) && byIndex.every(r => Object.hasOwn(r, k) && same(r[k], v))));
  const files = [];
  byIndex.forEach((r, i) => {
    const cut = r.test.indexOf(' > '), within = cut < 0 ? '' : r.test.slice(0, cut + 3), of = { within, ...('file' in r && { file: r.file }) }, given = 'digest' in r ? { digest: r.digest } : {};
    let last = files.at(-1);
    if (!last || !same(last.of, of) || !same(last.given, given)) files.push(last = { of, given, tests: [], ms: [], other: {} });
    const other = Object.fromEntries(Object.entries(r).filter(([k]) => !OWN.has(k) && !Object.hasOwn(shared, k)));
    if (Object.keys(other).length) last.other[last.tests.length] = other;
    last.tests.push(r.test.slice(within.length));
    last.ms.push(r.ms);
  });
  return [{
    ...shared, kind: 'results', key: prefix, files: files.map(({ of, given, tests, ms, other }) => {
      const id = createHash('sha256').update(JSON.stringify([of, tests])).digest('hex').slice(0, 16);
      // Like any record it has a key and a date, so a cici too old to know packing still keeps it when it writes.
      if (!names.has(id)) names.set(id, makeRecord('names', { repo: first.repo, at: first.at, id }, { id, ...of, tests }));
      return { names: id, ...given, ms, ...(Object.keys(other).length && { other }) };
    })
  }];
}

/** @param {object[]} records @param {Map<string, object>} names the lists that are known, to which new ones are added */
export function pack(records, names) {
  return [...Map.groupBy(records, r => reportOf(r) ?? r)].flatMap(([prefix, list]) => (typeof prefix === 'string' ? packReport(prefix, list, names) : list));
}

/** The results in one packed record, in the order of their keys. */
export function unpack(packed, names) {
  const { files, key: prefix, ...shared } = packed;
  let n = 0;
  return files.flatMap(({ names: id, ms, other = {}, ...given }) => {
    const list = names.get(id);
    if (!list) throw new Error(`The names of the tests in ${prefix} are missing`);
    const file = 'file' in list ? { file: list.file } : {};
    return list.tests.map((test, i) => ({ ...shared, kind: 'result', key: `${prefix}${n++}`, ...file, test: list.within + test, ms: ms[i], ...given, ...other[i] }));
  }).sort((a, b) => (a.key < b.key ? -1 : 1));
}
