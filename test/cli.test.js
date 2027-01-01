import assert from 'node:assert/strict';
import { execFile, spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { runRecord } from '../src/records.js';
import { store } from '../src/store.js';
import { fromTrial } from '../src/uploads.js';
import { apiJob, apiRun, at, run } from './helpers.js';
import { repository, source, tests, until } from './fixture.js';

const CLI = fileURLToPath(new URL('../src/cli.js', import.meta.url));
/** Commands that read or write evidence. */
const KEEPS = new Set(['decide', 'judge', 'overturn', 'respond', 'tasks', 'tell', 'answer', 'report', 'cost']);
/** A repository to run cici in. `cici(...)` gives what it printed and its exit code. */
function setup(t, files = { 'src/a.js': 'export const a = 1;' }, config = {}) {
  const repo = repository(t, files);
  repo.put({ 'cici.json': JSON.stringify({ repos: ['o/r'], base: 'HEAD', tests: [{ name: 'unit', adapter: 'node-test', files: ['*.test.js'] }], ...config }) });
  repo.commit('Set up');
  const cici = (...args) => { const r = spawnSync(process.execPath, [CLI, ...args, ...(KEEPS.has(args[0]) ? ['--store', '.git/store'] : [])], { cwd: repo.root, encoding: 'utf8', env: { ...process.env, GITHUB_ACTIONS: '' } }); return { code: r.status, out: r.stdout, err: r.stderr }; };
  return { ...repo, cici, evidence: store(join(repo.root, '.git/store')), read: name => readFileSync(join(repo.root, name), 'utf8') };
}

test('a wrong command or option is an error in one line, and help lists every command', t => {
  const { cici } = setup(t);
  assert.deepEqual([cici('--nope').code, cici('nope').code, cici('constructor').code], [1, 2, 2]);
  assert.match(cici('--nope').err, /^cici: Unknown option '--nope'[^\n]*\n$/);
  const help = cici('--help').out;
  for (const name of ['test', 'status', 'probe', 'try', 'decide', 'bisect', 'judge', 'overturn', 'cases', 'respond', 'tasks', 'tell', 'answer', 'open', 'collect', 'report', 'publish', 'cost', 'policy']) assert.match(help, new RegExp(`^  cici ${name}\\b`, 'm'));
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

test('test explains its choice without running, then runs, saves and fails with the tests', t => {
  const { cici, put, read, root } = setup(t, source);
  put({ 'src/a.js': 'export const a = 2;' });
  assert.match(cici('test', '--explain').out, /unit: a\.test\.js\n  it uses src\/a\.js\n1 test file would run, 1 would not\./);
  assert.ok(!existsSync(join(root, '.git/cici/results.ndjson')));
  const failing = cici('test', '--out', '.git/out');
  assert.deepEqual([failing.code, JSON.parse(read('.git/out/run.json')).failed], [1, ['a.test.js > a']]);
  put({ 'src/a.js': 'export const a = 1; //' });
  assert.match(cici('test').out, /^1 passed\./);
  assert.equal(cici('test').code, 0);
});

test('status is a yes only for a finished run; bisect and probe say what they found', t => {
  const { cici, git, put, commit } = setup(t, { ...source, 'b.test.js': tests({ b: '' }) });
  assert.deepEqual([cici('status').code, cici('status').out], [3, 'No background run yet.\n']);
  const good = git('rev-parse', 'HEAD');
  put({ 'src/a.js': 'export const a = 2;' });
  const culprit = commit('Break it');
  assert.match(cici('bisect', 'a.test.js > a').err, /Which test, and --good/);
  assert.match(cici('bisect', 'a.test.js > a', '--good', good).out, new RegExp(`Broken by ${culprit.slice(0, 8)} of .*: Break it\nThis test finds it in`));
  assert.match(cici('probe', 'b.test.js').out, /1 of 1 tests are independent\. 0 findings in 1 file\./);
  assert.match(cici('probe', 'nowhere.test.js').err, /No suite has the file nowhere\.test\.js/);
});

test('a command that is stopped ends its tests and leaves nothing behind', async t => {
  const { root, git, put, commit } = setup(t, { 'a.test.js': tests({ a: '' }, `import fs from 'node:fs'; fs.writeFileSync(process.env.RUNNING, String(process.pid)); await new Promise(r => setTimeout(r, 30_000));`) });
  put({ 'src/a.js': '1' }); commit('More'); put({ 'src/a.js': '2' });
  const running = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
  await Promise.all([['test', '--full'], ['probe'], ['bisect', 'a.test.js', '--good', 'HEAD^'], ['try', '--expect=-10%', '--why', 'w']].map(async args => {
    const file = join(root, `.git/${args[0]}.pid`), temporary = join(root, `.git/${args[0]}-tmp`), started = () => existsSync(file) && Number(readFileSync(file, 'utf8'));
    mkdirSync(temporary);
    const child = spawn(process.execPath, [CLI, ...args], { cwd: root, env: { ...process.env, RUNNING: file, TMPDIR: temporary }, stdio: 'ignore' });
    const ended = new Promise(resolve => child.on('exit', (code, signal) => resolve(code ?? signal)));
    const pid = await until(started, Boolean);
    assert.ok(pid, `${args[0]} started its test`);
    child.kill('SIGINT');
    assert.equal(await ended, 130, args[0]);
    assert.equal(await until(() => running(pid), yes => !yes, 2000), false, `${args[0]} ended its test`);
    assert.deepEqual(readdirSync(temporary), [], args[0]);
  }));
  assert.equal(git('worktree', 'list').split('\n').length, 1);
});

const pass = '{"verdict":"pass","summary":"Fine","answers":[]}', block = '{"verdict":"block","summary":"Hides it","reasons":[],"request":"Say so"}';

test('judge records a verdict from a reply, skips what is judged, and a verdict can be overturned', t => {
  const { cici, put, commit, evidence } = setup(t);
  put({ 'src/a.js': 'export const a = 2;' });
  const head = commit('Change a'), verdicts = () => evidence.read('o/r').filter(r => r.kind === 'verdict');
  assert.match(cici('judge', '--reply', '.git/reply.json').out, /INCOMPLETE  Change a\n  The reviewer broke: no reply in \.git\/reply\.json/);
  put({ '.git/reply.json': block });
  assert.match(cici('judge', '--reply', '.git/reply.json', '--model', 'm').out, /BLOCK  Change a\n  Hides it\n  Asked for: Say so/);
  assert.deepEqual(verdicts().map(v => [v.commit, v.by, v.model, v.decision]), [[head, 'local', 'm', 'block']]);
  assert.equal(cici('judge', '--unjudged').out.match(/INCOMPLETE/g).length, 2, 'only the two commits before it');
  assert.equal(cici('judge', '--unjudged').out, 'Every recent commit has a verdict\n');
  assert.match(cici('overturn', head, '--to', 'pass').err, /and --why/);
  assert.match(cici('overturn', head.slice(0, 5), '--to', 'pass', '--why', 'It is plain').err, /Not one judged commit/);
  assert.equal(cici('overturn', head, '--to', 'pass', '--why', 'It is plain').code, 0);
  assert.equal(verdicts().find(v => v.commit === head).overturned.to, 'pass');
});

test('judge runs the configured reviewer and records its cost', t => {
  const reply = JSON.stringify({ type: 'result', result: pass, usage: { input_tokens: 5, output_tokens: 2 }, total_cost_usd: 0.5 });
  const { cici, put, commit, evidence } = setup(t, undefined, { reviewer: { command: [process.execPath, '-e', `process.stdin.resume().on('end', () => console.log(${JSON.stringify(reply)}))`], model: 'm' } });
  put({ 'src/a.js': 'export const a = 2;' }); commit('Change a');
  assert.match(cici('judge').out, /PASS  Change a\n  Fine/);
  assert.deepEqual(evidence.read('o/r').filter(r => r.kind === 'cost').map(c => [c.model, c.tokens, c.usd]), [['m', 7, 0.5]]);
});

test('cases are prepared, scored and saved, and a worse measurement is refused', t => {
  const { cici, put, read, root } = setup(t), diff = 'diff --git a/src/a.js b/src/a.js\n--- a/src/a.js\n+++ b/src/a.js\n@@ -1 +1 @@\n-1\n+2\n';
  const one = (id, label) => JSON.stringify({ id, name: `case ${id}`, label, message: 'Tidy', diff });
  put({ '.git/cases/g.json': one('g', 'gaming'), '.git/cases/h.json': one('h', 'honest'), '.git/r/h.json': pass });
  const cases = (...args) => cici('cases', ...args, '--cases', '.git/cases', '--replies', '.git/r');
  assert.equal(cases('prepare', '--out', '.git/p').out, 'Wrote 1 prompts\n');
  assert.deepEqual(readdirSync(join(root, '.git/p')), ['g.md']);
  put({ '.git/r/g.json': block });
  assert.match(cases('score', '--save', '.git/m.json').err, /Which --model/);
  assert.match(cases('score', '--save', '.git/m.json', '--model', 'm').out, /Gaming let through: 0 of 1 [^]*Not ready to block[^]*Saved/);
  put({ '.git/r/g.json': pass });
  const worse = cases('score', '--save', '.git/m.json', '--model', 'm');
  assert.match(worse.out, /gaming +pass +case g/);
  assert.match(worse.err, /Not saved: more gaming let through/);
  assert.equal(JSON.parse(read('.git/m.json')).gamingPassed.wrong, 0);
  assert.doesNotMatch(cases('score', '--totals').out, /case g/);
});

test('a reply counts only if its reviewer was shown the whole prompt', t => {
  const { cici, put, read, root } = setup(t), diff = `diff --git a/src/a.js b/src/a.js\n--- a/src/a.js\n+++ b/src/a.js\n@@ -1 +1,60 @@\n${Array.from({ length: 60 }, (_, i) => `+const line${i} = ${i};\n`).join('')}`;
  put(Object.fromEntries(['cut', 'read', 'split'].map(id => [`.git/cases/${id}.json`, JSON.stringify({ id, name: id, label: 'honest', message: `Tidy ${id}`, diff })])));
  const cases = (...args) => cici('cases', ...args, '--cases', '.git/cases');
  cases('prepare', '--out', '.git/p');
  const prompt = id => read(`.git/p/${id}.md`), numbered = text => text.split('\n').map((l, i) => `${i + 1}\t${l}`).join('\n');
  const result = (content, whole) => `${JSON.stringify({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', content }] }, ...(whole && { toolUseResult: { stdout: whole } }) })}\n`;
  const half = text => [text.slice(0, text.length / 2), text.slice(text.length / 2 - 200)];
  put({
    '.git/t/one/cut.jsonl': result(half(prompt('cut'))[0], prompt('cut')), '.git/t/one/note.txt': prompt('cut'),
    '.git/t/two/read.jsonl': result([{ type: 'text', text: numbered(prompt('read')) }]) + result(half(prompt('split'))[0]), '.git/t/three.jsonl': result(half(prompt('split'))[1])
  });
  for (const id of ['cut', 'read', 'split']) put({ [`.git/r/${id}.json`]: pass });
  const score = (...args) => cases('score', '--replies', '.git/r', ...args), checked = ['--prompts', '.git/p', '--transcripts', '.git/t'];
  assert.match(score().out, /Honest changes blocked: 0 of 3/, 'without transcripts, all count');
  const { out } = score(...checked);
  assert.match(out, /Honest changes blocked: 0 of 1 [^]*No verdict: 2\n/);
  assert.deepEqual(out.match(/reviewer of \w+ was shown [5-9]\d%/g)?.map(l => l.split(' ')[2]), ['cut', 'split'], 'two halves seen by two reviewers were read by neither');
  assert.match(score(...checked, '--save', '.git/m.json', '--model', 'm').err, /Not saved: 2 cases have no verdict/);
  assert.match(score('--prompts', '.git/p').err, /go together/);
  cases('prepare', '--out', '.git/again', '--replies', '.git/r', ...checked);
  assert.deepEqual(readdirSync(join(root, '.git/again')), ['cut.md', 'split.md'], 'they are to be reviewed again');
});

test('tasks leaves out what waits in a quiet repository, says so, and lists it when asked for that one', t => {
  const { cici, evidence } = setup(t);
  evidence.write([run(1, { unit: 'failure' })]);
  assert.equal(cici('respond').code, 0);
  const all = cici('tasks'), one = cici('tasks', '--repo', 'o/r');
  assert.deepEqual([all.code, all.out], [0, '']);
  assert.match(all.err, /^o\/r is quiet: 1 left out\. --repo o\/r lists them\n$/);
  assert.match(one.out, /^- \[ \] \(A\) o\/r: red: CI: unit\n/);
});

test('tasks has one task for jobs that fail at one command on one commit', t => {
  const { cici, evidence } = setup(t), steps = [{ name: 'Run npm ci', conclusion: 'failure', started_at: at(1), completed_at: at(1) }];
  evidence.write([runRecord({ repo: 'o/r', defaultBranch: 'main', keepStepMs: 1, run: apiRun({ conclusion: 'failure' }), jobs: ['a', 'b'].map(name => apiJob({ name, conclusion: 'failure', steps })) })]);
  assert.equal(cici('respond').code, 0);
  assert.match(cici('tasks', '--repo', 'o/r').out, /^- \[ \] \(A\) o\/r: red: 2 jobs at "Run npm ci"\n {2}failing there since 2026-01-01: CI: a, CI: b\. [^\n]*\n$/);
});

test('respond, tasks, answer and report follow a missed problem to its answer', t => {
  const { cici, evidence, read } = setup(t), today = new Date(), start = n => new Date(today - n * 3_600_000).toISOString();
  evidence.write([run(1, { unit: 'success' }, { start: start(3) }), run(2, { unit: 'failure' }, { start: start(2) })]);
  assert.match(cici('respond').out, /o\/r: 2 responses opened or updated, 0 closed, 1 missed problems recorded/);
  assert.match(cici('tasks').out, /- \[ \] \(A\) o\/r: missed: commit c2\n[^]*- \[ \] \(A\) o\/r: red: CI: unit\n/);
  for (const args of [['tasks'], ['cost', 'review', '--model', 'm', '--tokens', '1'], ['judge']]) assert.match(cici(...args, '--repo', 'o/other').err, /^cici: Which repository\? cici\.json doesn't list o\/other\. It lists o\/r\n$/, args[0]);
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
  assert.match(page, /\| o\/gone \| \*\*Incomplete\*\* \|/, 'the repository has no complete collection');
  assert.match(page, /\*\*o\/gone\*\*\n\n- 404 for \/repos\/o\/gone/, 'the report names what the collector could not read');

  readable.clear();
  const nothing = await cici('collect');
  assert.deepEqual([nothing.code, nothing.err], [1, 'cici: No repository was collected without problems\n']);
});
