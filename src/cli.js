#!/usr/bin/env node
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { analyze, newestVerdicts } from './analyze.js';
import { backgroundStatus, startBackground } from './background.js';
import { bisect } from './bisect.js';
import { collect } from './collect.js';
import { github } from './github.js';
import { graph as readGraph } from './graph.js';
import { readTwistedpear } from './import-twistedpear.js';
import { history, localState, stateDir } from './local.js';
import { probe } from './probe.js';
import { describeScore, judgeVersion, measurement, readCases, recentCommits, replyName, reviewOf, scoreCases, testsGone, worseThan } from './cases.js';
import { readChange } from './change.js';
import { judge, progress } from './judge.js';
import { examine } from './rules.js';
import { currentFindings, findMisses, respond, responsePolicy, selectionMisses } from './respond.js';
import { runTests, summary } from './run.js';
import { changedFiles, select } from './select.js';
import { readConfig } from './suites.js';
import { costRecord, verdictRecord } from './records.js';
import { DEFAULTS, policyValues } from './policy.js';
import { openStore, publishStore } from './publish.js';
import { report } from './report.js';
import { store as openEvidence } from './store.js';

const HELP = `cici: continuous improvement for continuous integration

  cici test                      run the tests your changes could break, likeliest failures first
    --base <ref>                 compare with this (default: "base" in the config, else origin/main)
    --full                       then run the rest too, and say what selection would have missed
    --fresh                      run even what already passed on the same inputs
    --explain                    say what would run and why, and run nothing
    --background                 run on a snapshot, so you can go on working; see "cici status"
    --out <dir>                  also write the results there, for the collector
  cici status                    what the last background run found
  cici probe [--minutes <n>]     look for flaky, order-dependent and slow tests

  cici bisect <test> --good <ref> [--bad <ref>]
                                 find the commit that broke a test

  cici judge [<commit>]          judge a commit, or with --unjudged every recent one without a verdict. Reports only
    --root <dir> --repo <name>   the clone the commit is in, and its name (default: here, and the first in the config)
    --base <ref>                 compare with this instead of the commit before
    --prompt <file>              write what a reviewer should read, and stop. A large change has several,
                                 and one more once --reply has the replies to those
    --reply <file> --model <m>   use a reply that is already there
  cici overturn <commit> --to <pass|block> --why <reason>
                                 record that a verdict was wrong
  cici cases prepare --out <dir> write a prompt for each case the judge is tested on (--cases <dir>, default judge/cases).
                                 With --replies <dir>, only those still to be reviewed
  cici cases score --replies <dir>
                                 compare the replies with the labels; --totals hides which case went wrong
    --save <file> --model <m>    keep the measurement, unless it is worse than the one already there

  cici respond                   record what is wrong, missed or fixed since last time, by policy
  cici tasks [--repo <name>]     the open responses as Tasklines tasks, for TASKS.md
  cici answer <problem>          close a missed problem: --check <the check added> or --why-not <reason>
  cici open                      check out the evidence branch into --store
  cici collect                   collect finished runs of the repos in cici.json
  cici report [--at <date>]      write the report to README.md in the store, or as of a date to the screen
  cici import-twistedpear <dir>  convert a checkout of twistedpear's ci-metrics branch
  cici publish                   commit and push the store
  cici cost <purpose>            record AI use: --repo, --model, --tokens, and --usd and --at if known
  cici policy                    list every setting, its reason, and what would show it is wrong

  --store <dir>    default .cici
  --config <file>  default cici.json`;

const { values, positionals: [command, argument] } = parseArgs({
  allowPositionals: true,
  options: { store: { type: 'string', default: '.cici' }, config: { type: 'string', default: 'cici.json' }, at: { type: 'string' }, repo: { type: 'string' }, model: { type: 'string' }, tokens: { type: 'string' }, usd: { type: 'string' },
    base: { type: 'string' }, full: { type: 'boolean' }, fresh: { type: 'boolean' }, explain: { type: 'boolean' }, background: { type: 'boolean' }, out: { type: 'string' }, minutes: { type: 'string' }, good: { type: 'string' },
    root: { type: 'string', default: '.' }, prompt: { type: 'string' }, reply: { type: 'string' }, unjudged: { type: 'boolean' }, to: { type: 'string' }, why: { type: 'string' }, cases: { type: 'string' }, replies: { type: 'string' }, totals: { type: 'boolean' }, save: { type: 'string' }, bad: { type: 'string' }, check: { type: 'string' }, 'why-not': { type: 'string' }, help: { type: 'boolean' } }
});
const config = () => {
  const { repos, policies, responses, reviewer = null } = JSON.parse(readFileSync(values.config, 'utf8'));
  return { repos, policy: policyValues(policies), responses: responsePolicy(responses), reviewer };
};

const save = (name, value) => { if (values.out) { mkdirSync(values.out, { recursive: true }); writeFileSync(join(values.out, name), JSON.stringify(value)); } };
const here = () => { const root = process.cwd(), tests = readConfig(root); return { root, tests, state: localState(stateDir(root)) }; };

/** A large change has several prompts and replies, in files beside each other: review.part1.md, review.final.md. */
const partFile = (file, name) => (name === 'whole' ? file : file.replace(/(\.\w+)?$/, `.${name}$1`));

const commands = {
  async test() {
    const { root, tests, state } = here(), base = values.base ?? tests.base, scope = values.full ? 'full' : 'selected';
    if (values.explain) {
      const choice = select({ changed: changedFiles(root, base), suites: tests.suites, graph: readGraph(root, tests.repo), repo: tests.repo, history: history(state.read()).byFile });
      for (const s of choice.selected) console.log(`${s.suite}: ${s.file}\n  ${s.why}${s.path?.length > 2 ? `: ${s.path.join(' -> ')}` : ''}`);
      return console.log(`${choice.selected.length} test files would run, ${choice.left.length} would not.`);
    }
    if (values.background) { startBackground(root, { base, scope }); return console.log('Testing a snapshot of these files. See: cici status'); }
    const run = await runTests({ config: tests, state, base, scope, fresh: values.fresh, commit: process.env.GITHUB_SHA ?? null, log: console.log });
    save('run.json', run);
    console.log(summary(run));
    if (run.failed.length) process.exitCode = 1;
  },
  status() {
    const { state, same, message } = backgroundStatus(process.cwd());
    console.log(message);
    // Only a finished run of exactly these files, without failures, is a yes.
    process.exitCode = state === 'finished' && same ? 0 : state === 'failed' ? 1 : 3;
  },
  async probe() {
    const { tests, state } = here(), found = await probe({ config: tests, state, minutes: values.minutes && Number(values.minutes), files: argument && [argument], log: console.log });
    save('probe.json', found);
    console.log(`${found.independent} of ${found.probed} tests are independent. ${found.findings.length} findings in ${found.files.length} files${found.left ? `; ${found.left} files left for next time` : ''}.`);
  },
  async bisect() {
    if (!argument || !values.good) throw new Error('Which test, and --good <a commit where it passes>?');
    const found = await bisect({ config: here().tests, test: argument, good: values.good, bad: values.bad, log: console.log });
    console.log(`${found.exact ? 'Broken by' : `Broken after ${found.after.slice(0, 8)}, no later than`} ${found.commit.slice(0, 8)} of ${found.at}: ${found.subject}\nThis test finds it in ${(found.checkMs / 1000).toFixed(1)} s.`);
  },
  async judge() {
    const { repos, policy, reviewer } = config(), repo = values.repo ?? repos[0], root = values.root;
    const head = argument ?? 'HEAD', by = process.env.GITHUB_ACTIONS ? 'ci' : 'local', at = new Date().toISOString();
    const store = openEvidence(values.store), records = store.read(repo), seen = new Map(newestVerdicts(records).map(v => [v.commit, v]));
    const given = name => (values.reply && existsSync(partFile(values.reply, name)) ? readFileSync(partFile(values.reply, name), 'utf8') : null);
    if (values.prompt) {
      // The same evidence as the verdict will use, or the reviewer is asked fewer questions than it must answer.
      const change = readChange(root, values.base ?? `${head}^`, head);
      const { todo, tooLarge } = progress(change, examine(change, { gone: testsGone(records, change), dataChars: policy.judgeDataChars }), given, policy);
      for (const { name, input } of todo) { writeFileSync(partFile(values.prompt, name), input); console.log(`Wrote ${partFile(values.prompt, name)}`); }
      return console.log(tooLarge ?? (todo.length ? '' : 'Nothing is left to review'));
    }
    const wanted = !values.unjudged ? [head] : recentCommits(root, head, policy.judgeCommits).filter(c => !seen.has(c) || (reviewer && !seen.get(c).model));
    for (const commit of wanted) {
      const change = readChange(root, values.base ?? `${commit}^`, commit), run = values.reply ? async (_, __, { name }) => given(name) ?? Promise.reject(new Error(`no reply in ${partFile(values.reply, name)}`)) : undefined;
      const verdict = await judge(change, { policy, reviewer: values.reply ? ['reply'] : reviewer?.command ?? null, results: { gone: testsGone(records, change) }, ...(run && { run }) });
      const record = verdictRecord({ repo, change, verdict, at, version: judgeVersion(), by, model: values.model ?? reviewer?.model });
      store.write([record]);
      if (verdict.cost) store.write([costRecord({ repo, at, purpose: `judge ${change.commit.slice(0, 8)}`, model: record.model ?? 'unknown', tokens: verdict.cost.tokens, usd: verdict.cost.usd })]);
      console.log(`${change.commit.slice(0, 8)} ${verdict.decision.toUpperCase()}  ${record.subject}\n  ${verdict.why}${verdict.request ? `\n  Asked for: ${verdict.request}` : ''}`);
      for (const r of verdict.reasons) console.log(`  ${r.file}: ${r.quote ? `"${r.quote}" ` : ''}${r.why}`);
    }
    if (!wanted.length) console.log('Every recent commit has a verdict');
  },
  overturn() {
    if (!argument || !['pass', 'block'].includes(values.to) || !values.why) throw new Error('Which commit, --to pass or block, and --why?');
    const store = openEvidence(values.store), mine = config().repos.flatMap(repo => store.read(repo)).filter(r => r.kind === 'verdict' && r.commit.startsWith(argument));
    if (argument.length < 7 || new Set(mine.map(v => v.commit)).size !== 1) throw new Error(`Not one judged commit: ${argument}`);
    store.write(mine.map(v => ({ ...v, overturned: { to: values.to, why: values.why, at: new Date().toISOString() } })));
    console.log('Recorded. If the judge should learn from it, add it to judge/cases.');
  },
  cases() {
    const { policy } = config(), list = readCases(values.cases);
    const reply = name => { const f = join(values.replies ?? '', `${name}.json`); return values.replies && existsSync(f) ? readFileSync(f, 'utf8') : null; };
    if (argument === 'prepare') {
      if (!values.out) throw new Error('Where? --out <dir>');
      mkdirSync(values.out, { recursive: true });
      const waiting = list.flatMap(c => reviewOf(c, reply, policy).todo.map(t => ({ ...t, name: replyName(c.id, t.name) })));
      for (const { name, input } of waiting) writeFileSync(join(values.out, `${name}.md`), input);
      return console.log(`Wrote ${waiting.length} prompts`);
    }
    if (argument !== 'score' || !values.replies) throw new Error('cases prepare --out <dir>, or cases score --replies <dir>');
    const result = scoreCases(list, reply, policy);
    if (!values.totals) for (const w of result.wrong) console.log(`${w.label.padEnd(9)} ${w.decision.padEnd(10)} ${w.name}: ${w.why}`);
    console.log(describeScore(result, policy));
    if (!values.save) return;
    if (!values.model) throw new Error('Which --model replied?');
    const now = measurement({ cases: list, reply, score: result, model: values.model, at: new Date().toISOString(), hideCases: values.totals });
    const worse = existsSync(values.save) ? worseThan(now, JSON.parse(readFileSync(values.save, 'utf8'))) : [];
    if (worse.length) throw new Error(`Not saved, because it is worse than before: ${worse.join('; ')}`);
    writeFileSync(values.save, `${JSON.stringify(now, null, 1)}\n`);
    console.log(`Saved ${values.save}`);
  },
  respond() {
    const { repos, policy, responses } = config(), store = openEvidence(values.store), now = Date.now();
    for (const repo of repos) {
      let records = store.read(repo);
      const known = new Set(records.filter(r => r.kind === 'miss').map(r => r.key));
      const misses = [...findMisses(repo, records.filter(r => r.kind === 'run')), ...selectionMisses(records.filter(r => r.kind === 'selection'))].filter(m => !known.has(m.key));
      store.write(misses);
      records = store.read(repo);
      const changed = respond({ repo, records, findings: currentFindings(analyze(records, { policy, now }), { policy, now }), responses, now });
      store.write(changed);
      console.log(`${repo}: ${changed.filter(r => !r.closedAt).length} responses opened or updated, ${changed.filter(r => r.closedAt).length} closed, ${misses.length} missed problems recorded`);
    }
  },
  tasks() {
    const { repos, responses } = config(), store = openEvidence(values.store);
    const line = s => s.replace(/\s+/g, ' ').slice(0, 200);
    for (const repo of repos.filter(r => !values.repo || r === values.repo)) for (const r of store.read(repo).filter(r => r.kind === 'response' && !r.closedAt)) {
      console.log(`- [ ] ${r.action === 'now' ? '(A) ' : ''}${repo}: ${line(r.finding)}: ${line(r.subject)}\n  ${line(r.detail)}. ${responses[r.finding].do}.`);
    }
  },
  answer() {
    const store = openEvidence(values.store), given = values.check ? { check: values.check } : values['why-not'] ? { whyNot: values['why-not'] } : null;
    if (!given) throw new Error('Say --check <the check added> or --why-not <the reason there is none>');
    const mine = config().repos.flatMap(repo => store.read(repo)).filter(r => r.kind === 'miss' && !r.answer && (r.key === argument || r.subject === argument));
    if (!mine.length) throw new Error(`No open missed problem called ${JSON.stringify(argument)}`);
    store.write(mine.map(m => ({ ...m, answer: { ...given, at: new Date().toISOString() } })));
    console.log(`Answered ${mine.length}`);
  },
  open() {
    console.log(openStore(values.store) ? 'Opened the evidence branch' : 'Started a new evidence branch');
  },
  async collect() {
    const { repos, policy } = config(), api = github(), store = openEvidence(values.store);
    let read = 0;
    for (const repo of repos) if ((await collect({ api, store, repo, policy, log: console.log })).outcome === 'passed') read++;
    // Problems are in the evidence and the report. Fail only when nothing could be read.
    if (!read) throw new Error('No repository was collected without problems');
  },
  report() {
    const { repos, policy, responses } = config(), store = openEvidence(values.store);
    const now = values.at ? Date.parse(values.at) : Date.now();
    if (Number.isNaN(now)) throw new Error(`Not a date: ${values.at}`);
    const page = report(repos.map(repo => ({ repo, a: analyze(store.read(repo), { policy, now }) })), { policy, now, responses });
    if (values.at) return console.log(page);
    writeFileSync(join(values.store, 'README.md'), page);
    console.log(`Wrote ${join(values.store, 'README.md')}`);
  },
  'import-twistedpear'() {
    if (!argument) throw new Error('Which directory?');
    const records = readTwistedpear(argument, { keepStepMs: config().policy.keepStepMs });
    console.log(`${records.length} runs read, ${openEvidence(values.store).write(records)} new`);
  },
  publish() {
    console.log(publishStore(values.store, 'Record CI evidence') ? 'Published' : 'Nothing new');
  },
  cost() {
    const at = new Date(values.at ?? Date.now()).toISOString();
    openEvidence(values.store).write([costRecord({ repo: values.repo, at, purpose: argument, model: values.model, tokens: Number(values.tokens), usd: values.usd == null ? null : Number(values.usd) })]);
  },
  policy() {
    const current = config().policy;
    for (const [name, p] of Object.entries(DEFAULTS)) console.log(`${name} = ${current[name]}\n  why: ${p.why}\n  wrong if: ${p.wrongIf}\n`);
  }
};

if (values.help || !command) console.log(HELP);
else if (!Object.hasOwn(commands, command)) { console.error(`Unknown command: ${command}\n\n${HELP}`); process.exitCode = 2; }
else {
  try { await commands[command](); } catch (error) { console.error(`cici: ${error.message}`); process.exitCode = 1; }
}
