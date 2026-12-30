/** The commands of src/commands/evidence.js. */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { test } from 'node:test';
import { CLI, setup } from './command.js';
import { fromTrial } from '../src/uploads.js';
import { apiJob, apiRun, at, run } from './helpers.js';

test('respond, tasks, answer and report follow a missed problem to its answer', t => {
  const { cici, evidence, read } = setup(t), today = new Date(), start = n => new Date(today - n * 3_600_000).toISOString();
  evidence.write([run(1, { unit: 'success' }, { start: start(3) }), run(2, { unit: 'failure' }, { start: start(2) })]);
  assert.match(cici('respond').out, /o\/r: 2 responses opened or updated, 0 closed, 1 missed problems recorded/);
  assert.match(cici('tasks').out, /- \[ \] \(A\) o\/r: missed: commit c2\n[^]*- \[ \] \(A\) o\/r: red: CI: unit\n/);
  assert.equal(cici('tasks', '--repo', 'o/other').out, '');
  assert.match(cici('answer', 'commit c2').err, /Say --check/);
  assert.match(cici('answer', 'commit c9', '--check', 'x').err, /No open missed problem/);
  assert.equal(cici('answer', 'commit c2', '--check', 'a unit test').out, 'Answered 1\n');
  assert.match(cici('respond').out, /1 closed, 0 missed/);
  assert.equal(cici('cost', 'review', '--repo', 'o/r', '--model', 'm', '--tokens', '12').code, 0);
  cici('report');
  assert.match(read('.git/store/README.md'), /\*\*1 of 1 workflow red\.\*\*[^]*\| review \| m \| 12 \| unknown \|/);
  assert.match(cici('report', '--at', at(1)).out, /No runs in the period/);
  assert.match(cici('report', '--at', 'soon').err, /Not a date/);
  assert.match(cici('policy').out, /^trendDays = 14\n  why: .+\n  wrong if: /m);
});

test('a tried change is kept only if it helped, and the report says what became of it', t => {
  const { cici, evidence, read } = setup(t), tried = c => c.repeat(40);
  const trial = (c, verdict, change) => fromTrial(run(1, {}, { start: new Date().toISOString() }), 'c', { commit: tried(c), base: tried('0'), subject: `Change ${c}`, why: 'w', measure: 'time of all tests', expected: -0.2, change, luck: 0.01, before: [1000], after: [900], missing: [], failing: [], verdict });
  evidence.write([...trial('a', 'better', -0.1), ...trial('b', 'too small', -0.01)]);
  const decide = (...args) => cici('decide', ...args, '--why', 'its trial');
  assert.match(cici('decide', tried('a'), '--to', 'kept').err, /and --why/);
  assert.match(decide('aaaa', '--to', 'kept').err, /Not one tried change/);
  assert.match(decide(tried('b'), '--to', 'kept').err, /says "too small", so it can't be kept/);
  assert.deepEqual([decide(tried('a'), '--to', 'kept').code, decide(tried('b').slice(0, 8), '--to', 'undone').code], [0, 0]);
  cici('report');
  assert.match(read('.git/store/README.md'), /Change a \| time of all tests \| -20% \| -10% \| 1 s \| 0\.9 s \| better \| \*\*kept\*\*: its trial \|\n[^\n]*Change b [^\n]*\*\*undone\*\*/);
});

test('a scheduled collection goes from GitHub to the evidence branch, and fails only when it could read nothing', async t => {
  const start = new Date(Date.now() - 3_600_000).toISOString(), end = new Date(Date.now() - 3_540_000).toISOString(), readable = new Set(['o/r']);
  const answers = [[/\/jobs/, { jobs: [apiJob({ name: 'unit', conclusion: 'failure', start, end })] }], [/\/artifacts/, { artifacts: [] }], [/\/runs\?/, { workflow_runs: [apiRun({ conclusion: 'failure', start, end })] }], [/./, { default_branch: 'main' }]];
  const server = createServer(({ url }, response) => {
    const known = readable.has(url.split('/').slice(2, 4).join('/').replace(/\?.*/, ''));
    response.writeHead(known ? 200 : 404).end(JSON.stringify(known ? answers.find(([path]) => path.test(url))[1] : {}));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const { root, git } = setup(t, undefined, { repos: ['o/r', 'o/gone'] });
  git('init', '-q', '--bare', '.git/origin.git'); git('remote', 'add', 'origin', join(root, '.git/origin.git'));
  // Not spawnSync, because this process has to answer the requests.
  const cici = (...args) => new Promise(resolve => execFile(process.execPath, [CLI, ...args, '--store', '.git/evidence-branch'], { cwd: root, env: { ...process.env, GITHUB_API_URL: `http://127.0.0.1:${server.address().port}` } }, (error, out, err) => resolve({ code: error?.code ?? 0, out, err })));

  assert.match((await cici('open')).out, /Started a new evidence branch/);
  const collected = await cici('collect');
  assert.match(collected.out, /o\/r: 1 new runs, \d+ requests\no\/gone: 0 new runs, 1 requests, problems: 404 for/);
  assert.equal(collected.code, 0, 'one repository of two could be read');
  for (const command of ['respond', 'report']) assert.equal((await cici(command)).code, 0, command);
  assert.equal((await cici('publish')).out, 'Published\n');
  assert.equal((await cici('publish')).out, 'Nothing new\n');
  const page = git('--git-dir=.git/origin.git', 'show', 'evidence:README.md');
  assert.match(page, /o\/r, red\. Fix it before other work:\n {2}- CI: unit/);
  assert.match(page, /o\/gone: 404 for/, 'what could not be read is in the report');

  readable.clear();
  const nothing = await cici('collect');
  assert.deepEqual([nothing.code, nothing.err], [1, 'cici: No repository was collected without problems\n']);
});
