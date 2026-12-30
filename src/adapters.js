/**
 * How to run each kind of test. An adapter gives the command for some files; cici runs it and reads JUnit XML.
 * Retries are always off: Playwright's JUnit report shows a retried pass as an ordinary pass.
 */
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { basename, isAbsolute, join, posix, relative } from 'node:path';
import { parseJUnit } from './junit.js';
import { failed } from './outcomes.js';

const escape = s => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
/** A runner's own file. A package of a workspace can have one of its own, or use one from a folder above. */
function local(root, folder, file) {
  for (let f = folder; f && f !== '.'; f = posix.dirname(f)) if (existsSync(join(root, f, 'node_modules', file))) return join(root, f, 'node_modules', file);
  return join(root, 'node_modules', file);
}
/** A pattern for "file > suite > name" without the file, the way a runner joins the rest. */
const title = (test, joiner) => test.split(' > ').slice(1).map(escape).join(joiner);
/** Playwright gives nested names in one piece, and matches on the file's name, the titles and the tags, with spaces between. */
const playwrightTitle = test => `(^|[ /])${escape(basename(test.split(' > ')[0]))} ${title(test, ' ').replaceAll(' › ', ' ')}( @\\S+)*$`;

/** Node starts a process for each test file, which costs as much again as a short file. One that has a process already needs no other. From 22.8. */
const [major, minor] = process.versions.node.split('.').map(Number);
const ALONE = major > 22 || minor >= 8 ? ['--experimental-test-isolation=none'] : [];

export const ADAPTERS = {
  // Node sorts files itself and before version 24 leaves their names out of its report, so each file gets its own process.
  'node-test': {
    oneFileEach: true,
    command: ({ files, report, only, parallel }) => ({
      args: [process.execPath, '--test', ...ALONE, `--test-concurrency=${parallel ?? 1}`, '--test-reporter=junit', `--test-reporter-destination=${report}`,
        ...(only ?? []).map(t => `--test-name-pattern=/^${title(t, ' ')}$/`), ...files]
    })
  },
  vitest: {
    canShuffle: true,
    command: ({ root, folder, files, report, only, seed, parallel }) => ({
      args: [process.execPath, local(root, folder, 'vitest/vitest.mjs'), 'run', '--retry=0', '--reporter=junit', `--outputFile=${report}`, '--passWithNoTests',
        ...(parallel === 1 ? ['--no-file-parallelism'] : []), ...(seed == null ? [] : ['--sequence.shuffle.tests', '--sequence.shuffle.files', `--sequence.seed=${seed}`]),
        // Vitest 5 joins names with " > ", and those before it with a space.
        ...(only ? ['-t', `^(${only.map(t => title(t, '( >)? ')).join('|')})$`] : []), ...files]
    })
  },
  playwright: {
    command: ({ root, folder, files, report, only, parallel }) => ({
      args: [process.execPath, local(root, folder, '@playwright/test/cli.js'), 'test', '--retries=0', '--reporter=junit', ...(parallel ? [`--workers=${parallel}`] : []),
        ...(only ? ['--grep', only.map(playwrightTitle).join('|')] : []), ...files.map(f => `${escape(f)}$`)],
      env: { PLAYWRIGHT_JUNIT_OUTPUT_FILE: report }
    })
  },
  // Any other command. Without a report, the whole command is one test.
  command: { command: ({ suite, report }) => ({ args: ['/bin/sh', '-c', suite.run], env: { CICI_JUNIT: report } }) }
};

/**
 * A test's name as its runner gives it, without the folder that the repository is in. That differs from one checkout to the
 * next. A process for one file needs no name of it, and Node from 24 on would name the file that holds the test's code.
 */
function nameOf({ name, file }, root, adapter) {
  if (!file || !isAbsolute(file)) return name;
  const rest = name.slice(file.length), inside = relative(realpathSync(root), file);
  if (adapter.oneFileEach) return rest.slice(' > '.length);
  return inside.startsWith('..') ? name : inside + rest;
}

/**
 * Runs some of a suite's files, or only some tests in them.
 * @returns {Promise<{results: object[], processResult: object | null, ms: number, output: string}>}
 */
export async function runFiles({ root, suite, files, only, seed, parallel, env = {}, timeout = 600_000, signal }) {
  const adapter = ADAPTERS[suite.adapter];
  if (!adapter) throw new Error(`Suite "${suite.name}" has no adapter called "${suite.adapter}"`);
  const dir = mkdtempSync(join(tmpdir(), 'cici-run-')), report = join(dir, 'junit.xml'), start = performance.now();
  try {
    const folder = suite.in ?? '', within = files.map(f => (suite.adapter === 'command' ? f : posix.relative(folder, f)));
    const { args, env: extra } = adapter.command({ root, folder, suite, files: within, only, seed, parallel, report });
    const own = suite.report && join(root, suite.report), written = () => own && statSync(own, { throwIfNoEntry: false })?.mtimeMs, before = written();
    const { code, output } = await execute(args, { cwd: join(root, folder), env: { ...clean(process.env), CI: '1', ...extra, ...env }, timeout, signal });
    const ms = Math.round(performance.now() - start);
    // A report that was there before says nothing about this run.
    const found = existsSync(report) ? report : written() && written() !== before ? own : null;
    const tests = found ? parseJUnit(readFileSync(found, 'utf8')) : [];
    const one = files.length === 1 ? files[0] : null;
    const results = tests.map(t => {
      // Some runners put the file first in the name, relative to the repository or to their own folder.
      const name = nameOf(t, root, adapter), [head, ...rest] = name.split(' > ');
      const named = files.find(f => f === head || f === posix.join(folder, head)) ?? files.find(f => f.endsWith(`/${head}`));
      const file = named ?? one, own = named && rest.length ? rest.join(' > ') : name;
      return { file, test: `${file ?? suite.name} > ${own}`, outcome: t.outcome, ms: t.ms, ...(t.why && { why: t.why }) };
    // Runners report the tests a name filter left out as skipped.
    }).filter(r => !only || only.includes(r.test) || r.outcome !== 'skipped');
    // A runner that failed without a failing test, or wrote no report, still failed.
    let processResult = null;
    const whole = (test, outcome) => {
      processResult = { file: one, test: `${one ?? suite.name} > ${test}`, outcome, ms };
      results.push(processResult);
    };
    const isCommand = suite.adapter === 'command', hasFailure = results.some(failed);
    if (isCommand && !found) whole(suite.run, code === 0 ? 'passed' : code === null ? 'error' : 'failed');
    else if (code !== 0 && !hasFailure) whole('(did not finish)', 'error');
    // Node reports even a file without tests. Nothing at all means that the file ended the process before its tests had run.
    else if (adapter.oneFileEach && !only && !results.length) whole('(no results)', 'error');
    else if (!found) whole('(no report)', 'error');
    return { results, processResult, ms, output: output.slice(-4000) };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
/** A test runner started by another behaves differently, so its marks on the environment are removed. */
const clean = env => Object.fromEntries(Object.entries(env).filter(([k]) => !/^(NODE_TEST_CONTEXT|NODE_V8_COVERAGE|VITEST.*|NODE_CHANNEL_FD)$/.test(k)));

function execute([command, ...args], { cwd, env, timeout, signal }) {
  // An abort that came earlier is never announced again, so waiting for one would start this and let it finish.
  if (signal?.aborted) return Promise.resolve({ code: null, output: '' });
  return new Promise(resolve => {
    // Its own process group, so a timeout also ends whatever the tests started.
    const child = spawn(command, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
    let output = '';
    const keep = data => { output = (output + data).slice(-200_000); };
    const stop = () => { try { process.kill(-child.pid, 'SIGKILL'); } catch { /* already gone */ } };
    const timer = setTimeout(() => { keep(`\ncici: stopped after ${timeout} ms`); stop(); }, timeout);
    signal?.addEventListener('abort', stop);
    child.stdout.on('data', keep); child.stderr.on('data', keep);
    const end = answer => { clearTimeout(timer); signal?.removeEventListener('abort', stop); resolve(answer); };
    child.on('error', error => end({ code: null, output: String(error) }));
    child.on('close', code => end({ code, output }));
  });
}
