/** Commands that collect evidence and say what follows from it. */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { analyze } from '../analyze.js';
import { onePerCause } from '../causes.js';
import { collectRepos } from '../collect.js';
import { measured } from '../config.js';
import { settled } from '../flakes.js';
import { github } from '../github.js';
import { findMisses, selectionMisses } from '../misses.js';
import { passed } from '../outcomes.js';
import { DEFAULTS } from '../policy.js';
import { openStore, publishStore } from '../publish.js';
import { openResponses } from '../quiet.js';
import { costRecord } from '../records.js';
import { report as render } from '../report.js';
import { currentFindings, respond as respondTo } from '../respond.js';
import { tell as tellTodospace, todospace } from '../todospace.js';

export function respond({ config, store }) {
  const { repos, policy, responses } = config(), evidence = store(), now = Date.now();
  for (const repo of repos) {
    let records = evidence.read(repo);
    const known = new Set(records.filter(r => r.kind === 'miss').map(r => r.key));
    const misses = [...findMisses(repo, settled(records)), ...selectionMisses(records.filter(r => r.kind === 'selection'))].filter(m => !known.has(m.key));
    evidence.write(misses);
    records = evidence.read(repo);
    const changed = respondTo({ repo, records, findings: currentFindings(analyze(records, { policy, now }), { policy, now }), responses, now });
    evidence.write(changed);
    console.log(`${repo}: ${changed.filter(r => !r.closedAt).length} responses opened or updated, ${changed.filter(r => r.closedAt).length} closed, ${misses.length} missed problems recorded`);
  }
}

export function tasks({ values, config, store }) {
  const settings = config(), { policy, responses } = settings, evidence = store(), now = Date.now(), line = s => s.replace(/\s+/g, ' ').slice(0, 200);
  for (const repo of values.repo ? [measured(values.repo, settings)] : settings.repos) {
    const a = analyze(evidence.read(repo), { policy, now }), { act, wait } = openResponses(a, { policy, now });
    // Whoever asks for one repository wants all of it.
    for (const r of onePerCause(values.repo ? [...act, ...wait] : act, a.red)) console.log(`- [ ] ${r.action === 'now' ? '(A) ' : ''}${repo}: ${line(r.finding)}: ${line(r.subject)}\n  ${line(r.detail)}. ${responses[r.finding].do}.`);
    if (!values.repo && wait.length) console.error(`${repo} is quiet: ${wait.length} left out. --repo ${repo} lists them`);
  }
}

/** Reports what was found to todospace, and brings back answers. What one call could not do is an error, after all that the others did is kept. */
export async function tell({ values, config, store }) {
  const { policy, responses, todospace: settings } = config(), evidence = store(), now = Date.now(), dryRun = values['dry-run'] ?? false;
  if (!settings) throw new Error('cici.json has no "todospace", so there is nowhere to report to');
  const call = todospace(settings), failed = [];
  for (const repo of Object.keys(settings.repos)) {
    const records = evidence.read(repo);
    const { records: changed, lines, problems } = await tellTodospace({ repo, records, analysis: analyze(records, { policy, now }), settings, responses, policy, now, call, dryRun });
    evidence.write(changed);
    for (const line of lines) console.log(line);
    failed.push(...problems);
  }
  if (failed.length) throw new Error(failed.join('\ncici: '));
}

export function answer({ values, argument, config, store }) {
  const evidence = store(), given = values.check ? { check: values.check } : values['why-not'] ? { whyNot: values['why-not'] } : null;
  if (!given) throw new Error('Say --check <the check added> or --why-not <the reason there is none>');
  const mine = config().repos.flatMap(repo => evidence.read(repo)).filter(r => r.kind === 'miss' && !r.answer && (r.key === argument || r.subject === argument));
  if (!mine.length) throw new Error(`No open missed problem called ${JSON.stringify(argument)}`);
  evidence.write(mine.map(m => ({ ...m, answer: { ...given, at: new Date().toISOString() } })));
  console.log(`Answered ${mine.length}`);
}

/** Records what became of a tried change. Only one that helped can be kept. */
export function decide({ values, argument, config, store }) {
  if (!argument || !['kept', 'undone'].includes(values.to) || !values.why) throw new Error('Which commit, --to kept or undone, and --why?');
  const evidence = store(), mine = config().repos.flatMap(repo => analyze(evidence.read(repo), { policy: config().policy }).experiments).filter(e => e.tried.startsWith(argument));
  if (argument.length < 7 || mine.length !== 1) throw new Error(`Not one tried change: ${argument}`);
  const [e] = mine;
  if (values.to === 'kept' && e.verdict !== 'better') throw new Error(`Its trial says "${e.verdict}", so it can't be kept. Undo it, or try it again`);
  evidence.write([{ ...e, decision: { to: values.to, why: values.why, at: new Date().toISOString() } }]);
  console.log(`Recorded: ${values.to}`);
}

export function open({ values }) {
  console.log(openStore(values.store) ? 'Opened the evidence branch' : 'Started a new evidence branch');
}

export async function collect({ config, store }) {
  const { repos, policy } = config(), api = github(), evidence = store();
  const rateScope = process.env.GITHUB_ACTIONS === 'true' && process.env.GITHUB_TOKEN ? process.env.GITHUB_REPOSITORY : undefined;
  const records = await collectRepos({ api, store: evidence, repos, policy, log: console.log, rateScope });
  // Problems are in the evidence and the report. Fail only when nothing could be read.
  if (!records.some(passed)) throw new Error('No repository was collected without problems');
}

export function report({ values, config, store }) {
  const { repos, policy, responses } = config(), evidence = store(), now = values.at ? Date.parse(values.at) : Date.now();
  if (Number.isNaN(now)) throw new Error(`Not a date: ${values.at}`);
  const page = render(repos.map(repo => ({ repo, a: analyze(evidence.read(repo), { policy, now }) })), { policy, now, responses });
  if (values.at) return console.log(page);
  writeFileSync(join(values.store, 'README.md'), page);
  console.log(`Wrote ${join(values.store, 'README.md')}`);
}

export function publish({ values }) {
  console.log(publishStore(values.store, 'Record CI evidence') ? 'Published' : 'Nothing new');
}

export function cost({ values, argument, config, store }) {
  const at = new Date(values.at ?? Date.now()).toISOString();
  store().write([costRecord({ repo: measured(values.repo, config()), at, purpose: argument, model: values.model, tokens: Number(values.tokens), usd: values.usd == null ? null : Number(values.usd) })]);
}

export function policy({ config }) {
  const current = config().policy;
  for (const [name, p] of Object.entries(DEFAULTS)) console.log(`${name} = ${current[name]}\n  why: ${p.why}\n  wrong if: ${p.wrongIf}\n`);
}
