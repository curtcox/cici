import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { parseJUnit } from '../src/junit.js';

test('reads what node --test really writes', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cici-junit-'));
  try {
    writeFileSync(join(dir, 'a.test.mjs'), `import { test, describe } from 'node:test'; import assert from 'node:assert';
      test('good', () => {}); test('bad <&> one', () => assert.equal(1, 2)); test.skip('left out', () => {});
      describe('group', () => { test('inner', () => {}); });`);
    const env = { ...process.env }; delete env.NODE_TEST_CONTEXT;
    let xml;
    try { xml = execFileSync(process.execPath, ['--test', '--test-reporter=junit', join(dir, 'a.test.mjs')], { env, encoding: 'utf8' }); } catch (error) { xml = error.stdout; }
    const found = Object.fromEntries(parseJUnit(xml).map(t => [t.name.split(' > ').at(-1), t.outcome]));
    assert.deepEqual(found, { good: 'passed', 'bad <&> one': 'failed', 'left out': 'skipped', inner: 'passed' });
  } finally { rmSync(dir, { recursive: true }); }
});

test('reads Vitest and Playwright shapes, and never calls a retried pass a pass', () => {
  const xml = `<?xml version="1.0"?><testsuites><testsuite name="src/a.test.js">
    <testcase classname="src/a.test.js" name="adds &gt; two" time="0.25"/>
    <testcase classname="src/a.test.js" name="breaks" time="1"><failure message="a > b"><![CDATA[<testcase name="fake"/>]]></failure></testcase>
    <testcase name="retried" time="1"><flakyFailure/></testcase>
    <testcase name="threw" time="oops"><error/></testcase></testsuite></testsuites>`;
  assert.deepEqual(parseJUnit(xml), [
    { name: 'src/a.test.js > adds > two', outcome: 'passed', ms: 250 }, { name: 'src/a.test.js > breaks', outcome: 'failed', ms: 1000, why: 'a > b' },
    { name: 'src/a.test.js > retried', outcome: 'flaky', ms: 1000 }, { name: 'src/a.test.js > threw', outcome: 'error', ms: null }]);
});

test('does not expand custom entities', () => {
  assert.equal(parseJUnit('<!DOCTYPE x [<!ENTITY a "boom">]><testcase name="&a; &#65; &#x110000;"/>')[0].name, '&a; A \ufffd');
});
