/** Chooses which test files a change could affect, says why, and puts the likeliest to fail first. */
import { posix } from 'node:path';
import { git, gitRaw } from './git.js';

/** What a test file is known by. Two suites can run the same file. */
export const fileKey = (suite, file) => `${suite}\n${file}`;

const paths = (root, ...args) => gitRaw(root, args).split('\0').filter(Boolean);

export const repoFiles = root => [...new Set(paths(root, 'ls-files', '-z', '--cached', '--others', '--exclude-standard'))];
/** Files that differ from `base`, committed or not, including new and deleted ones. */
export function changedFiles(root, base) {
  const from = git(root, 'merge-base', '--', base, 'HEAD');
  return [...new Set([...paths(root, 'diff', '--name-only', '--no-renames', '-z', from, '--'), ...paths(root, 'ls-files', '-z', '--others', '--exclude-standard')])].sort();
}

/** Files that can change how every test runs. */
const EVERYTHING = /(^|\/)(package(-lock)?\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|pnpm-workspace\.yaml|\.npmrc|\.nvmrc|\.node-version|\.env[^/]*|tsconfig[^/]*\.json|babel[^/]*|\.babelrc|cici\.json|[^/]+\.config\.[cm]?[jt]s)$|^\.github\//;

/** A linter's settings change no test but one that uses them, and that one depends on them like on any other file. They can import half the repository. */
const LINTER = /(^|\/)(eslint|prettier|stylelint|commitlint|knip|lint-staged)\.config\.\w+$/;
const isSettings = f => EVERYTHING.test(f) && !LINTER.test(f);

/**
 * Inputs from the settings that apply to each test file. Settings in a package count for its own tests and those
 * that need the package. The top package's tests can depend on any.
 */
export function shared(graph, repo) {
  const { owner, needs } = graph.packages, byFolders = new Map(), byFile = new Map();
  const settings = repo.filter(isSettings).map(config => {
    const reach = /\.[cm]?[jt]s$/.test(config) ? graph.closure(config) : null;
    return { config, files: reach ? [...reach.files.keys()] : [config], env: reach ? [...reach.env] : [], open: reach?.open };
  });
  const look = file => {
    const home = owner(file), folders = home === '' ? null : new Set(['', ...needs(home), ...[...graph.closure(file).files.keys()].map(owner)]);
    const id = folders && [...folders].sort().join('\n'), counts = f => isSettings(f) && (!folders || folders.has(owner(f)));
    if (!byFolders.has(id)) {
      const applicable = settings.filter(s => counts(s.config));
      byFolders.set(id, {
        counts, files: new Map(applicable.flatMap(s => s.files.map(f => [f, s.config]))),
        env: new Set(applicable.flatMap(s => s.env)), open: applicable.some(s => s.open)
      });
    }
    return byFolders.get(id);
  };
  return file => { if (!byFile.has(file)) byFile.set(file, look(file)); return byFile.get(file); };
}

/**
 * @param {{changed: string[] | null, suites: {name: string, files: string[], always?: boolean, in?: string}[], graph: object, repo: string[], history?: Map}} input
 *   `changed` is null when there is nothing to compare with
 * @returns {{selected: {suite: string, file: string, why: string, path?: string[]}[], left: {suite: string, file: string}[], all: string | null}}
 */
export function select({ changed, suites, graph, repo, history = new Map() }) {
  const setup = shared(graph, repo), isTest = new Set(suites.flatMap(s => s.files)), touched = new Set(changed), causes = new Map(), selected = [], left = [];
  /** The change to settings, or to what they reach, that could affect a test file in any way. */
  const settingsFor = (suite, file) => {
    // A command has no file. It stands for whatever is in its folder.
    const mine = setup(suite.always ? posix.join(suite.in ?? '', 'any') : file);
    if (!causes.has(mine)) {
      const direct = changed.filter(mine.counts), cause = direct.find(f => !graph.packages.owner(f)) ?? direct[0] ?? changed.find(f => mine.files.has(f) && !isTest.has(f));
      const folder = cause && graph.packages.owner(cause);
      causes.set(mine, cause ? `${cause} can affect every test${folder && ` that needs ${folder}`}` : null);
    }
    return causes.get(mine);
  };
  /** Why a test file should run, with a rank that is low for the likeliest to fail, or null. */
  const reason = (suite, file) => {
    if (!changed) return { rank: 0, why: 'there is nothing to compare with' };
    if (touched.has(file)) return { rank: 0, why: 'the test changed' };
    const reach = graph.closure(file), hit = [...reach.files.keys()].find(f => touched.has(f));
    if (hit) { const path = reach.path(hit); return { rank: path.length, why: `it uses ${hit}`, path }; }
    const settings = settingsFor(suite, file);
    if (settings) return { rank: 90, why: settings };
    if (history.get(fileKey(suite.name, file))?.failing) return { rank: 1, why: 'it failed last time' };
    if (suite.always) return { rank: 91, why: 'what this suite depends on is unknown' };
    return reach.open && changed.length ? { rank: 92, why: `its inputs are unknown: ${reach.open}` } : null;
  };
  for (const suite of suites) for (const file of suite.files) {
    const found = reason(suite, file), seen = history.get(fileKey(suite.name, file));
    if (found) selected.push({ suite: suite.name, file, ...found, failed: seen?.lastFailed ?? '', ms: seen?.ms ?? 0 });
    else left.push({ suite: suite.name, file });
  }
  const reasons = new Set(changed ? suites.flatMap(s => s.files.map(f => settingsFor(s, f))) : ['there is nothing to compare with']), all = reasons.size === 1 ? [...reasons][0] : null;
  // Soonest to fail first: recent failures, then the closest to the change, then the quickest.
  selected.sort((a, b) => (Boolean(b.failed) - Boolean(a.failed)) || a.rank - b.rank || (a.failed < b.failed ? 1 : a.failed > b.failed ? -1 : 0) || a.ms - b.ms || (a.file < b.file ? -1 : 1));
  return { selected: selected.map(({ rank, failed, ms, ...s }) => s), left, all };
}
