import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ADAPTERS, runFiles } from '../src/adapters.js';
import { probe } from '../src/probe.js';
import { repository } from './fixture.js';

const argsOf = (adapter, options) => ADAPTERS[adapter].command({ root: '/r', files: ['sub/a.test.js'], report: '/tmp/r.xml', ...options }).args;
const after = (args, flag) => args[args.indexOf(flag) + 1];

/** Which of some names a runner would run, by the pattern it is given and the way it writes a name. */
const names = [['adds'], ['adds more'], ['group (a)', 'adds'], ['group (a)', 'adds 1+1 [x] a/b $1']];
const chosen = (pattern, write) => names.filter(n => new RegExp(pattern).test(write(n))).map(n => n.join(' > '));

// How each runner writes a name was seen by running Vitest 3.2.7, 4.0.18 and 5.1.2, and Playwright 1.66.1, on 2026-12-30.
test('a name filter picks the tests it names and no others, in every version of a runner', () => {
  const vitest = only => after(argsOf('vitest', { only: only.map(n => `sub/a.test.js > ${n}`) }), '-t');
  const playwright = only => after(argsOf('playwright', { only: only.map(n => `sub/a.test.js > ${n.replace(' > ', ' › ')}`) }), '--grep');
  for (const only of [['adds'], ['group (a) > adds'], ['group (a) > adds 1+1 [x] a/b $1'], ['adds more', 'group (a) > adds']]) {
    assert.deepEqual(chosen(vitest(only), n => n.join(' ')), only, 'Vitest before 5');
    assert.deepEqual(chosen(vitest(only), n => n.join(' > ')), only, 'Vitest 5');
    assert.deepEqual(chosen(playwright(only), n => ` sub/a.test.js ${n.join(' ')}`), only, 'Playwright');
    assert.deepEqual(chosen(playwright(only), n => ` sub/a.test.js ${n.join(' ')} @slow @x`), only, 'Playwright, with tags');
  }
});

test('no runner may retry, and order and width are passed on', () => {
  const vitest = argsOf('vitest', { seed: 7, parallel: 1 }), playwright = argsOf('playwright', { parallel: 1 });
  assert.ok(vitest.includes('--retry=0') && playwright.includes('--retries=0'));
  assert.ok(vitest.includes('--sequence.seed=7') && vitest.includes('--sequence.shuffle.tests') && vitest.includes('--no-file-parallelism'));
  assert.ok(playwright.includes('--workers=1'));
  assert.equal(argsOf('vitest', {}).some(a => /shuffle|seed|parallelism/.test(a)), false);
});

test('a test that a runner skips instead of selecting is not said to fail by itself', async t => {
  // Stands in for Vitest: "b" fails when shuffled, and a name filter matches nothing.
  const runner = `import { writeFileSync } from 'node:fs';
    const a = process.argv, has = s => a.some(x => x.startsWith(s)), out = a.find(x => x.startsWith('--outputFile=')).slice(13);
    const one = (name, inside) => '<testcase name="' + name + '">' + inside + '</testcase>', all = has('-t') ? '<skipped/>' : '';
    writeFileSync(out, '<testsuite>' + one('a', all) + one('b', all || (has('--sequence.seed') ? '<failure/>' : '')) + '</testsuite>');`;
  const repo = repository(t, { '.gitignore': 'node_modules', 'x.test.js': '', 'node_modules/vitest/vitest.mjs': runner });
  const config = repo.config({ tests: [{ name: 'unit', adapter: 'vitest', files: ['*.test.js'] }], policies: { probeRepeats: { value: 2, why: 'quick' }, probeShuffles: { value: 1, why: 'quick' } } });
  const found = await probe({ config, state: repo.state(), minutes: 1 });
  assert.deepEqual([found.probed, found.findings], [2, []]);
});

test('a test is not named after the folder that the repository is in', async t => {
  // Node writes whole paths like these from version 24 on.
  const xml = '<testcase name="adds" file="$PWD/a.test.js"/><testcase name="elsewhere" file="/usr/b.test.js"/>';
  const repo = repository(t, {}), { root, suites: [suite] } = repo.config({ tests: [{ name: 'all', adapter: 'command', run: `echo '${xml.replace('$PWD', `'"$PWD"'`)}' > "$CICI_JUNIT"` }] });
  const { results } = await runFiles({ root, suite, files: suite.files });
  assert.deepEqual(results.map(r => r.test), ['all > a.test.js > adds', 'all > /usr/b.test.js > elsewhere']);
});
