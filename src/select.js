/** Chooses which test files a change could affect, says why, and puts the likeliest to fail first. */
import { execFileSync } from 'node:child_process';

const git = (root, ...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] });
const paths = out => out.split('\0').filter(Boolean);

export const repoFiles = root => [...new Set(paths(git(root, 'ls-files', '-z', '--cached', '--others', '--exclude-standard')))];
/** Files that differ from `base`, committed or not, including new and deleted ones. */
export function changedFiles(root, base) {
  const from = git(root, 'merge-base', '--', base, 'HEAD').trim();
  return [...new Set([...paths(git(root, 'diff', '--name-only', '--no-renames', '-z', from, '--')), ...paths(git(root, 'ls-files', '-z', '--others', '--exclude-standard'))])].sort();
}

/** Files that can change how every test runs. */
const EVERYTHING = /(^|\/)(package(-lock)?\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|pnpm-workspace\.yaml|\.npmrc|\.nvmrc|\.node-version|\.env[^/]*|tsconfig[^/]*\.json|babel[^/]*|\.babelrc|cici\.json|[^/]+\.config\.[cm]?[jt]s)$|^\.github\//;

/** Files every test depends on, each with the configuration that reaches it, such as a setup file. */
export const shared = (graph, repo) => new Map(repo.filter(f => EVERYTHING.test(f)).flatMap(c => (/\.[cm]?[jt]s$/.test(c) ? [...graph.closure(c).files.keys()] : [c]).map(f => [f, c])));

/**
 * @param {{changed: string[], suites: {name: string, files: string[], always?: boolean}[], graph: object, repo: string[], history?: Map}} input
 * @returns {{selected: {suite: string, file: string, why: string, path?: string[]}[], left: {suite: string, file: string}[], all: string | null}}
 */
export function select({ changed, suites, graph, repo, history = new Map() }) {
  const setup = shared(graph, repo);
  const isTest = new Set(suites.flatMap(s => s.files));
  const cause = changed.find(f => EVERYTHING.test(f)) ?? changed.find(f => setup.has(f) && !isTest.has(f));
  const all = cause ? `${cause} can affect every test` : null;
  const touched = new Set(changed), selected = [], left = [];
  for (const { name: suite, files, always } of suites) for (const file of files) {
    const seen = history.get(`${suite}\n${file}`) ?? {};
    const pick = (rank, why, path) => selected.push({ suite, file, why, ...(path && { path }), rank, failed: seen.lastFailed ?? '', ms: seen.ms ?? 0 });
    if (touched.has(file)) { pick(0, 'the test changed'); continue; }
    const reach = graph.closure(file), hit = [...reach.files.keys()].find(f => touched.has(f));
    if (hit) { const path = reach.path(hit); pick(path.length, `it uses ${hit}`, path); }
    else if (all) pick(90, all);
    else if (always) pick(91, 'what this suite depends on is unknown');
    else if (seen.failing) pick(1, 'it failed last time');
    else if (reach.open && changed.length) pick(92, `its inputs are unknown: ${reach.open}`);
    else left.push({ suite, file });
  }
  // Soonest to fail first: recent failures, then the closest to the change, then the quickest.
  selected.sort((a, b) => (Boolean(b.failed) - Boolean(a.failed)) || a.rank - b.rank || (a.failed < b.failed ? 1 : a.failed > b.failed ? -1 : 0) || a.ms - b.ms || (a.file < b.file ? -1 : 1));
  return { selected: selected.map(({ rank, failed, ms, ...s }) => s), left, all };
}
