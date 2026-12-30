/** The commands of src/commands/judge.js. */
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { setup } from './command.js';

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
