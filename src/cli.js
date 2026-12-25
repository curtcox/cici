#!/usr/bin/env node
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { analyze } from './analyze.js';
import { backgroundStatus, startBackground } from './background.js';
import { bisect } from './bisect.js';
import { collect } from './collect.js';
import { github } from './github.js';
import { graph as readGraph } from './graph.js';
import { readTwistedpear } from './import-twistedpear.js';
import { history, localState, stateDir } from './local.js';
import { probe } from './probe.js';
import { currentFindings, findMisses, respond, responsePolicy, selectionMisses } from './respond.js';
import { runTests, summary } from './run.js';
import { changedFiles, select } from './select.js';
import { readConfig } from './suites.js';
import { costRecord } from './records.js';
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
    base: { type: 'string' }, full: { type: 'boolean' }, fresh: { type: 'boolean' }, explain: { type: 'boolean' }, background: { type: 'boolean' }, out: { type: 'string' }, minutes: { type: 'string' }, good: { type: 'string' }, bad: { type: 'string' }, check: { type: 'string' }, 'why-not': { type: 'string' }, help: { type: 'boolean' } }
});
const config = () => {
  const { repos, policies, responses } = JSON.parse(readFileSync(values.config, 'utf8'));
  return { repos, policy: policyValues(policies), responses: responsePolicy(responses) };
};

const save = (name, value) => { if (values.out) { mkdirSync(values.out, { recursive: true }); writeFileSync(join(values.out, name), JSON.stringify(value)); } };
const here = () => { const root = process.cwd(), tests = readConfig(root); return { root, tests, state: localState(stateDir(root)) }; };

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
