/** Commands that run tests in this checkout. */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { backgroundStatus, startBackground } from '../background.js';
import { bisect as findCommit } from '../bisect.js';
import { graph as readGraph } from '../graph.js';
import { git } from '../git.js';
import { interrupted } from '../interrupt.js';
import { history, localState, stateDir } from '../local.js';
import { plural } from '../plural.js';
import { probe as findDefects } from '../probe.js';
import { runTests, summary } from '../run.js';
import { changedFiles, select } from '../select.js';
import { readConfig } from '../suites.js';
import { describeTrial, tryChange } from '../trial.js';

const here = () => { const root = process.cwd(), tests = readConfig(root); return { root, tests, state: localState(stateDir(root)) }; };
const save = (dir, name, value) => { if (dir) { mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, name), JSON.stringify(value)); } };

function explain({ root, tests, state }, base) {
  const choice = select({ changed: changedFiles(root, base), suites: tests.suites, graph: readGraph(root, tests.repo), repo: tests.repo, history: history(state.read()).byFile });
  for (const s of choice.selected) console.log(`${s.suite}: ${s.file}\n  ${s.why}${s.path?.length > 2 ? `: ${s.path.join(' -> ')}` : ''}`);
  console.log(`${plural(choice.selected.length, 'test file')} would run, ${choice.left.length} would not.`);
}

/** Options that a way of running tests has no use for. */
const UNUSED = { explain: ['background', 'full', 'fresh', 'out'], background: ['fresh', 'out'] };

/** What to compare with. A full run needs nothing: without a base, as in a checkout of one commit, everything is chosen. */
function baseFor({ root, tests }, { base, full, background }) {
  if (base || !full || background) return base ?? tests.base;
  try { git(root, 'merge-base', '--', tests.base, 'HEAD'); return tests.base; } catch { return null; }
}

export async function test({ values }) {
  for (const [way, others] of Object.entries(UNUSED)) for (const other of others) if (values[way] && values[other]) throw new Error(`--${way} can't be used with --${other}`);
  const at = here(), base = baseFor(at, values), scope = values.full ? 'full' : 'selected';
  if (values.explain) return explain(at, base);
  if (values.background) { startBackground(at.root, { base, scope }); return console.log('Testing a snapshot of these files. See: cici status'); }
  const run = await runTests({ config: at.tests, state: at.state, base, scope, fresh: values.fresh, commit: process.env.GITHUB_SHA ?? null, signal: interrupted(), log: console.log });
  save(values.out, 'run.json', run);
  console.log(summary(run));
  if (run.failed.length) process.exitCode ||= 1;
}

export function status() {
  const { state, same, message } = backgroundStatus(process.cwd());
  console.log(message);
  // Only a finished run of exactly these files, without failures, is a yes.
  process.exitCode = state === 'finished' && same ? 0 : state === 'failed' ? 1 : 3;
}

export async function probe({ values, argument }) {
  const { tests, state } = here(), found = await findDefects({ config: tests, state, minutes: values.minutes === undefined ? undefined : Number(values.minutes), files: argument && [argument], signal: interrupted(), log: console.log });
  save(values.out, 'probe.json', found);
  console.log(`${found.independent} of ${found.probed} tests are independent. ${plural(found.findings.length, 'finding')} in ${plural(found.files.length, 'file')}${found.left ? `; ${plural(found.left, 'file')} left for next time` : ''}.`);
}

async function tryOut({ values, argument }) {
  const { root, tests } = here(), pairs = values.pairs === undefined ? undefined : Number(values.pairs);
  const trial = await tryChange({ root, commit: argument, expected: parseFloat(values.expect), why: values.why, policy: tests.policy, pairs, signal: interrupted(), log: console.log });
  save(values.out, 'trial.json', trial);
  console.log(describeTrial(trial));
}
// "try" is a word of the language, so no function can have that name.
export { tryOut as try };

export async function bisect({ values, argument }) {
  if (!argument || !values.good) throw new Error('Which test, and --good <a commit where it passes>?');
  const found = await findCommit({ config: here().tests, test: argument, good: values.good, bad: values.bad, signal: interrupted(), log: console.log });
  console.log(`${found.exact ? 'Broken by' : `Broken after ${found.after.slice(0, 8)}, no later than`} ${found.commit.slice(0, 8)} of ${found.at}: ${found.subject}\nThis test finds it in ${(found.checkMs / 1000).toFixed(1)} s.`);
}
