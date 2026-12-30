import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { setup } from './command.js';
import { source } from './fixture.js';

test('a wrong command or option is an error in one line, and help lists every command', t => {
  const { cici } = setup(t);
  assert.deepEqual([cici('--nope').code, cici('nope').code, cici('constructor').code], [1, 2, 2]);
  assert.match(cici('--nope').err, /^cici: Unknown option '--nope'[^\n]*\n$/);
  const help = cici('--help').out;
  for (const name of ['test', 'status', 'probe', 'try', 'decide', 'bisect', 'judge', 'overturn', 'cases', 'respond', 'tasks', 'answer', 'open', 'collect', 'report', 'publish', 'cost', 'policy']) assert.match(help, new RegExp(`^  cici ${name}\\b`, 'm'));
});

test('an option or argument that a command has no use for is refused, and nothing runs', t => {
  const { cici, root } = setup(t, source);
  for (const [args, message] of [
    [['test', 'a.test.js'], /cici test doesn't take "a\.test\.js"/], [['test', '--pairs', '9', '--config', 'x'], /cici test doesn't take --pairs or --config/],
    [['judge', 'HEAD', 'HEAD^'], /cici judge doesn't take "HEAD\^"/], [['test', '--background', '--fresh'], /--background can't be used with --fresh/], [['test', '--explain', '--out', 'x'], /--explain can't be used with --out/]
  ]) { const { code, out, err } = cici(...args); assert.deepEqual([code, out], [1, ''], args.join(' ')); assert.match(err, message); }
  assert.ok(!existsSync(join(root, '.git/cici/results.ndjson')));
});

test('a misspelled or missing configuration is an error, whichever command reads it', t => {
  const { cici, put } = setup(t, source);
  assert.match(cici('policy', '--config', 'nowhere.json').err, /^cici: There is no nowhere\.json\n$/);
  put({ 'cici.json': '{"repos":["o/r"],"polices":{}}' });
  for (const command of ['policy', 'test']) assert.match(cici(command).err, /unknown section "polices"/, command);
  put({ 'cici.json': '{"tests":[{"name":"unit","adapter":"node-test","files":["*.test.js"],"excpet":["b.test.js"]}]}' });
  assert.match(cici('test').err, /suite "unit" has an unknown setting "excpet"/);
});
