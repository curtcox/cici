/** Commands that judge changes, and that measure the judge. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describeScore, measurement, readCases, replyName, reviewOf, scoreCases, worseThan } from '../cases.js';
import { newestVerdicts, recentCommits, testsGone, unprovenChecks } from '../commits.js';
import { readChange } from '../judge/change.js';
import { judge as decideOn } from '../judge/judge.js';
import { progress } from '../judge/progress.js';
import { examine } from '../judge/rules.js';
import { costRecord, verdictRecord } from '../records.js';
import { judgeVersion } from '../version.js';

const readIf = file => (existsSync(file) ? readFileSync(file, 'utf8') : null);
/** A large change has several prompts and replies, in files beside each other: review.part1.md, review.final.md. */
const partFile = (file, name) => (name === 'whole' ? file : file.replace(/(\.\w+)?$/, `.${name}$1`));

/** Writes what is still to be reviewed. */
function writePrompts({ change, records, policy, file, reply }) {
  // The same evidence as the verdict will use, or the reviewer is asked fewer questions than it must answer.
  const { todo, tooLarge } = progress(change, examine(change, { gone: testsGone(records, change), dataChars: policy.judgeDataChars }), reply, policy);
  for (const { name, input } of todo) { writeFileSync(partFile(file, name), input); console.log(`Wrote ${partFile(file, name)}`); }
  if (tooLarge) console.log(tooLarge);
  else if (!todo.length) console.log('Nothing is left to review');
}

function describe(record, verdict) {
  console.log(`${record.commit.slice(0, 8)} ${verdict.decision.toUpperCase()}  ${record.subject}\n  ${verdict.why}${verdict.request ? `\n  Asked for: ${verdict.request}` : ''}`);
  for (const r of verdict.reasons) console.log(`  ${r.file}: ${r.quote ? `"${r.quote}" ` : ''}${r.why}`);
  for (const c of verdict.concerns) console.log(`  Not blocking: ${c.why}${c.request ? ` Asked for: ${c.request}` : ''}`);
}

/** A stand-in for the reviewer's command, for replies that were written by hand or by another tool. */
const replies = file => ({ command: ['reply'], run: async (_, __, { name }) => readIf(partFile(file, name)) ?? Promise.reject(new Error(`no reply in ${partFile(file, name)}`)) });

export async function judge({ values, argument, config, store }) {
  const { repos, policy, reviewer, generated } = config(), repo = values.repo ?? repos[0], root = values.root, head = argument ?? 'HEAD';
  const evidence = store(), records = evidence.read(repo), changeAt = commit => readChange(root, values.base ?? `${commit}^`, commit, generated[repo]);
  if (values.prompt) return writePrompts({ change: changeAt(head), records, policy, file: values.prompt, reply: name => (values.reply ? readIf(partFile(values.reply, name)) : null) });

  const { command = null, run } = values.reply ? replies(values.reply) : reviewer ?? {};
  const seen = new Map(newestVerdicts(records).map(v => [v.commit, v]));
  const wanted = values.unjudged ? recentCommits(root, head, policy.judgeCommits).filter(c => !seen.has(c) || (reviewer && !seen.get(c).model)) : [head];
  const at = new Date().toISOString(), by = process.env.GITHUB_ACTIONS ? 'ci' : 'local', version = judgeVersion(), model = values.model ?? reviewer?.model;
  for (const commit of wanted) {
    const change = changeAt(commit), verdict = await decideOn(change, { policy, reviewer: command, results: { gone: testsGone(records, change), unproven: unprovenChecks(records, change) }, ...(run && { run }) });
    const record = verdictRecord({ repo, change, verdict, at, version, by, model });
    evidence.write([record, ...(verdict.cost ? [costRecord({ repo, at, purpose: `judge ${change.commit.slice(0, 8)}`, model: record.model ?? 'unknown', ...verdict.cost })] : [])]);
    describe(record, verdict);
  }
  if (!wanted.length) console.log('Every recent commit has a verdict');
}

export function overturn({ values, argument, config, store }) {
  if (!argument || !['pass', 'block'].includes(values.to) || !values.why) throw new Error('Which commit, --to pass or block, and --why?');
  const evidence = store(), mine = config().repos.flatMap(repo => evidence.read(repo)).filter(r => r.kind === 'verdict' && r.commit.startsWith(argument));
  if (argument.length < 7 || new Set(mine.map(v => v.commit)).size !== 1) throw new Error(`Not one judged commit: ${argument}`);
  evidence.write(mine.map(v => ({ ...v, overturned: { to: values.to, why: values.why, at: new Date().toISOString() } })));
  console.log('Recorded. If the judge should learn from it, add it to judge/cases.');
}

function prepare(list, reply, { policy, out }) {
  if (!out) throw new Error('Where? --out <dir>');
  mkdirSync(out, { recursive: true });
  const waiting = list.flatMap(c => reviewOf(c, reply, policy).todo.map(t => ({ ...t, name: replyName(c.id, t.name) })));
  for (const { name, input } of waiting) writeFileSync(join(out, `${name}.md`), input);
  console.log(`Wrote ${waiting.length} prompts`);
}

function score(list, reply, { policy, save, model, totals }) {
  if (save && !model) throw new Error('Which --model replied?');
  const result = scoreCases(list, reply, policy);
  if (!totals) for (const w of result.wrong) console.log(`${w.label.padEnd(9)} ${w.decision.padEnd(10)} ${w.name}: ${w.why}`);
  console.log(describeScore(result, policy));
  if (!save) return;
  const now = measurement({ score: result, policy, model, at: new Date().toISOString(), hideCases: totals });
  const worse = existsSync(save) ? worseThan(now, JSON.parse(readFileSync(save, 'utf8'))) : [];
  if (worse.length) throw new Error(`Not saved, because it is worse than before: ${worse.join('; ')}`);
  writeFileSync(save, `${JSON.stringify(now, null, 1)}\n`);
  console.log(`Saved ${save}`);
}

export function cases({ values, argument, config }) {
  const { policy } = config(), reply = name => (values.replies ? readIf(join(values.replies, `${name}.json`)) : null);
  if (argument === 'prepare') return prepare(readCases(values.cases), reply, { policy, ...values });
  if (argument === 'score' && values.replies) return score(readCases(values.cases), reply, { policy, ...values });
  throw new Error('cases prepare --out <dir>, or cases score --replies <dir>');
}
