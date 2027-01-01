import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { analyze } from '../src/analyze.js';
import { todospaceSettings } from '../src/config.js';
import { currentFindings, respond, responsePolicy } from '../src/respond.js';
import { findMisses } from '../src/misses.js';
import { tell, todospace } from '../src/todospace.js';
import { at, policy, run } from './helpers.js';

const repo = 'o/r', responses = responsePolicy(), settings = { url: 'http://localhost', report: 'https://example.com/report', repos: { [repo]: { queue: 'ci', needs: ['js'] } } };

/** An instance that keeps tasks, and a repository's evidence. `next(now)` is what one collection does after it has read the runs. */
function setup(records) {
  const tasks = new Map(), calls = [], all = new Map();
  const keep = changed => { for (const r of changed) all.set(r.key, r); };
  keep(records);
  const call = async (method, path, body) => {
    calls.push(`${method} ${path}`);
    const [, id, more] = path.split(/[/?]/);
    if (path === 'tasks') return { created: body.tasks.map(t => {
      const known = [...tasks.values()].find(one => one.external.id === t.external.id), task = known ?? { id: `tsk_${tasks.size + 1}`, state: 'open', attempts: [], ...t };
      tasks.set(task.id, task);
      return { id: task.id, existing: Boolean(known), state: task.state };
    }) };
    const task = tasks.get(id);
    if (method === 'GET') return more === 'attempts' ? { attempts: task.attempts } : task;
    if (task.state !== 'open') throw Object.assign(new Error('finished'), { reason: 'finished' });
    if (task.asks && !body.result) throw new Error('it asks something');
    finish(task, body);
    return { finished: id };
  };
  const finish = (task, { result = null, notes = null }) => { task.state = 'done'; task.attempts = [{ outcome: 'done', result, notes, ended_at: at(3, 8) }]; };
  const next = async (now, options = {}) => {
    const read = () => [...all.values()], look = () => analyze(read(), { policy, now });
    keep(findMisses(repo, read()).filter(m => !all.has(m.key)));
    keep(respond({ repo, records: read(), findings: currentFindings(look(), { policy, now }), responses, now }));
    const told = await tell({ repo, records: read(), analysis: look(), settings, responses, policy, now, call, ...options });
    keep(told.records);
    return told;
  };
  return { tasks, calls, keep, next, finish, all };
}
const broken = () => [run(1, { unit: 'success' }), run(2, { unit: 'failure' })];
const named = (tasks, text) => [...tasks.values()].filter(t => t.title.startsWith(text));

test('a finding becomes one task, which is finished when the problem is gone', async () => {
  const { tasks, next, keep, calls } = setup(broken());
  await next(Date.parse(at(3)));
  const [red] = named(tasks, 'red: CI: unit');
  assert.deepEqual([red.queue, red.needs, red.importance, red.asks, red.external.source], ['ci', ['js'], 4, undefined, 'https://github.com/o/r']);
  assert.match(red.body, /Fix it before other work\.[^]*https:\/\/example\.com\/report/);
  const count = tasks.size;
  await next(Date.parse(at(3, 6)));
  assert.equal(tasks.size, count);
  assert.equal(calls.filter(c => c === 'POST tasks').length, 1, 'nothing new, so nothing is sent');
  keep([run(4, { unit: 'success' })]);
  await next(Date.parse(at(4, 6)));
  assert.equal(red.state, 'done');
  const before = calls.length;
  await next(Date.parse(at(4, 12)));
  assert.deepEqual(calls.slice(before).filter(c => c.startsWith('POST')), [], 'and it is finished once');
});

test('a missed problem asks for a check, and its answer comes back as cici answer keeps one', async () => {
  for (const [choice, kind] of [['A check was added', 'check'], ['No check is worth adding', 'whyNot'], [undefined, 'check']]) {
    const { tasks, next, finish, all } = setup(broken()), miss = () => [...all.values()].find(r => r.kind === 'miss');
    await next(Date.parse(at(3)));
    const [asked] = named(tasks, 'missed: commit c2');
    assert.deepEqual(asked.asks.choices, ['A check was added', 'No check is worth adding']);
    assert.match(asked.body, /https:\/\/github\.com\/o\/r\/commit\/c2 broke CI: unit/);
    await next(Date.parse(at(3, 6)));
    assert.equal(miss().answer, null, 'not answered yet');
    finish(asked, { result: { choice, text: 'because' } });
    await next(Date.parse(at(3, 12)));
    assert.deepEqual(miss().answer, { [kind]: 'because', at: at(3, 8) });
    await next(Date.parse(at(3, 18)));
    assert.ok(![...all.values()].some(r => r.kind === 'response' && r.finding === 'missed' && !r.closedAt), 'the finding closes');
  }
});

test('an answer given to cici finishes the question, and a cancelled one is not asked about again', async () => {
  const mine = setup(broken());
  await mine.next(Date.parse(at(3)));
  const miss = [...mine.all.values()].find(r => r.kind === 'miss');
  mine.keep([{ ...miss, answer: { whyNot: 'too rare', at: at(3) } }]);
  await mine.next(Date.parse(at(3, 6)));
  assert.deepEqual(named(mine.tasks, 'missed')[0].attempts[0].result, { choice: 'No check is worth adding', text: 'too rare' });

  const theirs = setup(broken());
  await theirs.next(Date.parse(at(3)));
  named(theirs.tasks, 'missed')[0].state = 'cancelled';
  await theirs.next(Date.parse(at(3, 6)));
  const before = theirs.calls.length;
  await theirs.next(Date.parse(at(3, 12)));
  assert.deepEqual(theirs.calls.slice(before), []);
});

test('reported again after the record of it was lost, a finding is still one task', async () => {
  const { tasks, next, all } = setup(broken());
  await next(Date.parse(at(3)));
  const count = tasks.size;
  for (const r of all.values()) delete r.told;
  await next(Date.parse(at(3, 6)));
  assert.equal(tasks.size, count);
});

test('a dry run sends and keeps nothing; one failed call is told of, and the others are made', async () => {
  const dry = setup(broken()), { lines, records } = await dry.next(Date.parse(at(3)), { dryRun: true });
  assert.deepEqual([dry.calls, records], [[], []]);
  assert.match(lines.join('\n'), /would be reported: red: CI: unit/);

  const some = setup(broken());
  await some.next(Date.parse(at(3)));
  some.tasks.delete(named(some.tasks, 'missed')[0].id);
  some.keep([run(4, { unit: 'success' })]);
  const { problems } = await some.next(Date.parse(at(4, 6)));
  assert.match(problems.join(), /^o\/r: commit c2: /);
  assert.equal(named(some.tasks, 'red')[0].state, 'done');
});

test('a call goes to the organization with a credential, and says what the instance answered', async t => {
  const seen = [], server = createServer((request, response) => {
    seen.push([request.method, request.url, request.headers.authorization]);
    response.writeHead(403, { 'content-type': 'application/json' }).end(JSON.stringify({ error: { code: 'forbidden', message: 'Not a member', reason: 'not_a_member' } }));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const url = `http://127.0.0.1:${server.address().port}`;
  await assert.rejects(todospace({ url, env: { TODOSPACE_ORG: 'org_1', TODOSPACE_AS: 'ana' } })('GET', 'tasks/x'), { message: 'todospace answered 403: Not a member', reason: 'not_a_member' });
  assert.deepEqual(seen, [['GET', '/v1/organizations/org_1/tasks/x', 'LocalDev ana']]);
  assert.throws(() => todospace({ url, env: {} }), /TODOSPACE_ORG/);
});

test('settings that could send a credential or a task to the wrong place are refused', () => {
  const ok = { url: 'https://tasks.example.com', repos: { 'o/r': { queue: 'ci' } } };
  assert.equal(todospaceSettings(undefined, []), null);
  assert.equal(todospaceSettings(ok, ['o/r']).url, ok.url);
  for (const [given, message] of [
    [{ ...ok, url: 'http://tasks.example.com' }, /needs a "url"/], [{ ...ok, url: 'http://localhost.example.com' }, /needs a "url"/], [{ ...ok, url: 'https://tasks.example.com/x' }, /needs a "url"/],
    [{ ...ok, organisation: 'x' }, /unknown setting "organisation"/], [{ ...ok, repos: { 'o/other': { queue: 'ci' } } }, /doesn't list/], [{ ...ok, repos: { 'o/r': {} } }, /takes a "queue"/]
  ]) assert.throws(() => todospaceSettings(given, ['o/r']), message);
});
