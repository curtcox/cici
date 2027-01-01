#!/usr/bin/env node
import { parseArgs } from 'node:util';
import * as evidenceCommands from './commands/evidence.js';
import * as judgeCommands from './commands/judge.js';
import * as testCommands from './commands/tests.js';
import { readSettings } from './config.js';
import { store } from './store.js';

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

  cici try [<commit>] --expect=-<n>% --why <reason>
                                 time all tests with a change and without it, taking turns, and say whether it helped
    --pairs <n> --out <dir>      how many times each, and where to write the result for the collector
  cici decide <commit> --to <kept|undone> --why <reason>
                                 record what became of a tried change. Only one that helped can be kept

  cici bisect <test> --good <ref> [--bad <ref>]
                                 find the commit that broke a test

  cici judge [<commit>]          judge a commit, or with --unjudged every recent one without a verdict. Reports only
    --root <dir> --repo <name>   the clone the commit is in, and its name (default: here, and the first in the config)
    --base <ref>                 compare with this instead of the commit before
    --prompt <file>              write what a reviewer should read, and stop. A large change has several,
                                 and more once --reply has the replies to those: checks of any block, then a final one
    --reply <file> --model <m>   use a reply that is already there
  cici overturn <commit> --to <pass|block> --why <reason>
                                 record that a verdict was wrong
  cici cases prepare --out <dir> write a prompt for each case the judge is tested on (--cases <dir>, default judge/cases).
                                 With --replies <dir>, only those still to be reviewed
  cici cases score --replies <dir>
                                 compare the replies with the labels; --totals hides which case went wrong
    --prompts <dir> --transcripts <dir>
                                 count only replies whose reviewer was shown its whole prompt, by its transcript
    --save <file> --model <m>    keep the measurement, unless it is worse than the one already there

  cici respond                   record what is wrong, missed or fixed since last time, by policy
  cici tasks [--repo <name>]     the open responses as Tasklines tasks, for TASKS.md
  cici tell [--dry-run]          report them as tasks to the todospace instance in the config, finish those of problems that
                                 are gone, and bring back the answers to missed ones. Needs TODOSPACE_ORG, and the dba command
  cici answer <problem>          close a missed problem: --check <the check added> or --why-not <reason>
  cici open                      check out the evidence branch into --store
  cici collect                   collect finished runs of the repos in cici.json
  cici report [--at <date>]      write the report to README.md in the store, or as of a date to the screen
  cici publish                   commit and push the store
  cici cost <purpose>            record AI use: --repo, --model, --tokens, and --usd and --at if known
  cici policy                    list every setting, its reason, and what would show it is wrong

  --store <dir>    where the evidence is, for commands that use it. Default .cici
  --config <file>  default cici.json. Commands that run tests always read that one`;

const text = { type: 'string' }, flag = { type: 'boolean' };
const options = {
  help: flag, store: text, config: text, repo: text, at: text, model: text, out: text, base: text, full: flag, fresh: flag, explain: flag, background: flag, minutes: text,
  good: text, bad: text, root: text, prompt: text, reply: text, unjudged: flag, to: text, why: text, cases: text, replies: text, prompts: text, transcripts: text, totals: flag,
  save: text, expect: text, 'dry-run': flag, pairs: text, check: text, 'why-not': text, tokens: text, usd: text
};
const defaults = { store: '.cici', config: 'cici.json', root: '.' };

/** What each command takes: its options, and whether an argument comes before them. Anything else is refused, because nobody would notice that it was ignored. */
const TAKES = {
  test: ['base', 'full', 'fresh', 'explain', 'background', 'out'], status: [], probe: ['argument', 'minutes', 'out'],
  try: ['argument', 'expect', 'why', 'pairs', 'out'], decide: ['argument', 'to', 'why', 'store', 'config'], bisect: ['argument', 'good', 'bad'],
  judge: ['argument', 'unjudged', 'root', 'repo', 'base', 'prompt', 'reply', 'model', 'store', 'config'], overturn: ['argument', 'to', 'why', 'store', 'config'],
  cases: ['argument', 'out', 'cases', 'replies', 'prompts', 'transcripts', 'totals', 'save', 'model', 'config'],
  respond: ['store', 'config'], tasks: ['repo', 'store', 'config'], tell: ['dry-run', 'store', 'config'], answer: ['argument', 'check', 'why-not', 'store', 'config'],
  open: ['store'], collect: ['store', 'config'], report: ['at', 'store', 'config'], publish: ['store'], cost: ['argument', 'repo', 'model', 'tokens', 'usd', 'at', 'store', 'config'], policy: ['config']
};
const commands = { ...testCommands, ...judgeCommands, ...evidenceCommands };

function refuseUnused(command, given, [argument, ...more]) {
  const takes = TAKES[command], unused = Object.keys(given).filter(name => !takes.includes(name)).map(name => `--${name}`);
  if (unused.length) throw new Error(`cici ${command} doesn't take ${unused.join(' or ')}. See: cici --help`);
  const extra = takes.includes('argument') ? more[0] : argument;
  if (extra !== undefined) throw new Error(`cici ${command} doesn't take ${JSON.stringify(extra)}. See: cici --help`);
}

try {
  const { values: given, positionals: [command, ...rest] } = parseArgs({ allowPositionals: true, options });
  if (given.help || !command) console.log(HELP);
  else if (!Object.hasOwn(TAKES, command)) { console.error(`Unknown command: ${command}\n\n${HELP}`); process.exitCode = 2; }
  else {
    refuseUnused(command, given, rest);
    const values = { ...defaults, ...given };
    await commands[command]({ values, argument: rest[0], config: () => readSettings(values.config), store: () => store(values.store) });
  }
} catch (error) { console.error(`cici: ${error.message}`); process.exitCode ||= 1; }
