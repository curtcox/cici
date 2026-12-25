#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { analyze } from './analyze.js';
import { collect } from './collect.js';
import { github } from './github.js';
import { readTwistedpear } from './import-twistedpear.js';
import { costRecord } from './records.js';
import { DEFAULTS, policyValues } from './policy.js';
import { openStore, publishStore } from './publish.js';
import { report } from './report.js';
import { store as openEvidence } from './store.js';

const HELP = `cici: continuous improvement for continuous integration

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
  options: { store: { type: 'string', default: '.cici' }, config: { type: 'string', default: 'cici.json' }, at: { type: 'string' }, repo: { type: 'string' }, model: { type: 'string' }, tokens: { type: 'string' }, usd: { type: 'string' }, help: { type: 'boolean' } }
});
const config = () => {
  const { repos, policies } = JSON.parse(readFileSync(values.config, 'utf8'));
  return { repos, policy: policyValues(policies) };
};

const commands = {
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
    const { repos, policy } = config(), store = openEvidence(values.store);
    const now = values.at ? Date.parse(values.at) : Date.now();
    if (Number.isNaN(now)) throw new Error(`Not a date: ${values.at}`);
    const page = report(repos.map(repo => ({ repo, a: analyze(store.read(repo), { policy, now }) })), { policy, now });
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
