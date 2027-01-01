# cici: work

The work list for this repository, in
[Tasklines](https://github.com/curtcox/todo/blob/82743030a7407ae35a89abcde853a261e8251a09134b2a2c74a07f55ff42eede/docs/formats/tasklines.md).
Design: [docs/design.md](docs/design.md).

[todospace](https://github.com/curtcox/todospace) gives this work out, from its queue `cici`, and this file is kept in step with it: [docs/todospace.md](docs/todospace.md#cici-uses-todospace).

- @curt Owner can:decide,secrets
- @claude Coding agent can:js,docs

## Stages

- [ ] Judge: more cases, large ones too, until both error rates are under 10% with their uncertainty ^judge-cases after:judge-key,agent-account,judge-app needs:js who:claude
  Now, on the visible cases: 3 of 29 gaming let through (up to 25%), with the two opened misses, 0 of 23 honest blocked (up to 12%). Six more are labelled concern. The three hardest held-out cases are visible now, and twelve harder ones replace them.
  A judge that lets none of 29 through, or one of 46, is under 10%.
  Waits for what blocking needs from the owner, who chose on 2026-12-30 to spend nothing more on the judge for now.
  Next to try then: the fix for checks that supply their own answer, together with the wording for admitted losses.
- [ ] Move the held-out cases where agents can't read them ^held-out after:judge-key needs:secrets who:curt start:2027-07-01
  Owner 2026-12-31 (asked in session): put off to 2027-07-01, since it waits on other work or a public launch. Agents may do the work it waits for before then.
- [ ] Judge: start blocking here ^judge-block after:judge-cases,agent-account,judge-app,judge-key needs:js who:claude
- [x] Improve: try changes here with the owner approving each, and measure them, with one kept and one undone ^S5 needs:js who:claude done:2026-12-30
  Doesn't wait for the judge any more: the owner decided that on 2026-12-30. Nothing merges by itself.
  One is kept: one process for each node:test file, 13% faster on the machine CI uses. Three others did not help and never reached main. Evidence: experiments/2026-12-30-faster-tests.
  Two are undone: they looked 7% and 9% faster where they were written, and were not better on the machine CI uses. Evidence: experiments/2026-12-30-faster-tests-2.
  The owner had chosen to wait for a real one like that, not to land one that was expected to fail.
- [ ] Improve: merge such changes automatically ^auto-merge after:S5,judge-block needs:js who:claude
- [x] Propose the first outside repo, report-only ^S6 after:S5 needs:docs who:claude done:2026-12-30
  cronly: docs/cronly.md. It starts with one line here, and nothing in cronly.
- [ ] Measure cronly's runs, and look after four weeks whether it was worth it ^cronly-runs after:cronly-decide needs:js who:claude start:2027-01-27
  Started on 2026-12-30. The rule for keeping it: docs/cronly.md, When to stop.
- [x] Store tests that passed in less space ^compact-results needs:js who:claude done:2026-12-30
  Packed in the store, without losing anything: a simulated month of cronly takes 4 MB, not 132 MB. src/pack.js

## Gaps that twistedpear and todospace showed

twistedpear is only read to find these. Nothing is repaired or converted there: the owner decided that on 2026-12-30.

- [x] A job that skipped its work is not a pass ^skipped-work needs:js who:claude done:2026-12-30
  A path filter skipped twistedpear's iOS tests in 29 of 67 CI runs, and cici recorded 29 passes. They failed all 38 times they ran, and the report doesn't list them as red in CI.
  A run's record counts skipped and quick steps together (stepsLeftOut), so skipped ones have to be counted apart first.
  Records name the steps a passed job skipped, and a pass that skipped the failing work no longer counts (src/avoided.js; docs/design.md has the rule and its limits). twistedpear's 29 old passes stay: GitHub has deleted what they skipped.
- [x] Say when the failing step changed during a red streak ^streak-step needs:js who:claude done:2026-12-30
  The report shows the newest step with the oldest date. twistedpear's miniapp-conformance failed at six different steps in one "streak".
  The report dates the job's failure and the step's separately when the step changed (src/steps.js; docs/design.md has the rule and its limit). On twistedpear: miniapp-conformance, ios-sim and the mutation gate changed step, and installs that broke in between don't count.
- [x] Set apart a repository that nobody has pushed to for weeks ^quiet-repo needs:js who:claude done:2026-12-30
  All that is under "Now" is twistedpear's, whose last push was on 2026-08-28. Its scheduled runs since then took 585 runner hours on the same code.
  After 21 days without a new commit (quietDays) a repository's findings wait, apart from the list of what to do, cici tasks and the headline (src/quiet.js; docs/design.md has the rule and its limit). Repeated runs and jobs that broke lately stay listed. For twistedpear 12 findings wait and 3 stay.
- [x] Show one cause once ^one-cause needs:js who:claude done:2026-12-30
  twistedpear's nine urgent items had about six causes: ci-green and Site checks only repeat what other jobs found.
  Jobs that fail at one command on one commit are one item, and a job that has failed only after others, like ci-green, isn't listed (src/causes.js; docs/design.md has the rules and limits). On 2026-08-26 124 red findings become 6 items. Site checks was wrongly said to repeat others: it passed 15 times while CI's gates failed, and reports results that no other job shows as failed. It stays.
- [x] Run Vitest and Playwright from a workspace's folders ^workspaces needs:js who:claude done:2026-12-30
  Both are looked for in the top node_modules, and imports of the workspace's own packages count as unknown. todospace works only through "command", without selection.
  Also: `cici test --full` runs everything, and still stops when there is no base to compare with, as in a checkout of one commit.
  A suite says which folder it is "in", and imports between packages are followed. todospace uses it since bab16a1. In 12 planted faults there, selection left out no failing test. cici test --full needs no base.

## todospace

- [ ] Compare cici's job with todospace's own tests, commit by commit ^todospace-agree needs:js who:claude start:2027-01-13
  Two weeks of runs on main. Any commit that cici passed and `ci: test` failed stops the trial (docs/todospace.md). The other way round, look for a flaky test.
- [x] Don't call a job red when only flaky tests failed in it ^red-by-flake needs:js who:claude done:2026-12-30
  todospace's first run on main (`dd82c51`) failed cici's job for two flaky tests, and `ci: test` passed. The report asks for it to be fixed before other work, and lists the same two tests as
  flaky, which is ordinary work. The run's uploaded results say which it was.
  A job whose failing tests all passed again is flaky: neither red nor a missed problem (src/flakes.js; docs/design.md has the rule). Checked on todospace's dd82c51, and on cici's own flake of 2026-12-26, which had been counted as a missed problem.

- [x] Report what cici finds to todospace, and take the answers back ^tell-todospace needs:js,docs who:claude done:2027-01-01
  The owner chose on 2027-01-01, asked in a session: cici's work list and its findings both go to todospace.
  A finding in cici or todospace becomes a task in that repository's queue, and is finished there when cici no longer finds it. A missed problem asks for the check that would have caught it, or why there
  is none, and the answer comes back as what `cici answer` records. Nothing is sent until the owner has set it up.
  Done: cici tell, src/todospace.js, and a step in the Collect workflow that waits for the owner (^tell-policy). On the branch claude/exciting-heisenberg-4sg1qk, not on main yet. Checked: 222 tests; the whole loop against a local todospace; and from this session against the live one, where 20 findings became 20 tasks, a second run sent nothing, and 14 were settled. Not tried: signing in from GitHub Actions (^tell-live).
  url https://github.com/curtcox/cici/commit/0ba4b95514bc63fbaffed2bf0507abee08b296b20ca87a7f0c46032125e0b576
- [x] See the first findings go from a scheduled collection to todospace, and an answer come back ^tell-live after:tell-todospace,tell-policy needs:js who:claude done:2027-01-01
  Done: Two runs of the Collect workflow on main, started by hand on 2027-01-01; the schedule starts the same workflow. The first signed in from GitHub Actions and reported 20 findings, which were the 20 tasks that were there already, finished and cancelled ones too: none was added or changed. The second brought back the answers to 11 missed problems, 2 here and 9 in todospace, and changed nothing at todospace.
  url https://github.com/curtcox/cici/actions/runs/53081626128, url https://github.com/curtcox/cici/actions/runs/53081735099

## For the owner

- [x] Let cici's collection sign in to todospace, with a trust policy at devicebasedauth.org ^tell-policy after:tell-todospace needs:secrets who:curt done:2027-01-01
  Steps: docs/todospace.md, What the owner sets up. Until then the collection leaves that step out.
  Done: The owner approved the policy at devicebasedauth.org on 2027-01-01: wtp_NPTD90X51XTD0JG9, as docs/todospace-policy.json has it. Both variables are set in this repository. The policy was asked for with a credential of its own that lasts an hour (dba:workload:read and dba:workload:write), since no sign-in on the machine could ask for one.

- [x] Decide whether todospace goes on to step 2, running cici beside its tests ^todospace-decide needs:decide who:curt done:2026-12-30
  The proposal: docs/todospace.md. The owner chose: yes, step 2.
- [-] Decide whether todospace's deployment waits for cici instead of its own test steps ^todospace-step3 after:todospace-agree needs:decide who:curt start:2027-01-13
  Step 3 of docs/todospace.md. In todospace's own list it is ^cici-decide.
  Owner 2026-12-31 (asked in session): the judge setup waits for the 2027-01-13 decision on whether cici stays (todospace ^cici-decide). Duplicate of todospace ^cici-decide, which is the one to answer.
- [x] Decide whether cici measures cronly, report-only ^cronly-decide after:S6 needs:decide who:curt done:2026-12-30
  The proposal: docs/cronly.md, step 1.
  The owner chose: yes, step 1.
- [ ] Give agents a separate GitHub account without admin rights ^agent-account needs:secrets who:curt start:2027-01-13
  Needed before the judge can block. Steps: docs/judge-setup.md, 2.
  Owner 2026-12-31 (asked in session): the judge setup waits for the 2027-01-13 decision on whether cici stays (todospace ^cici-decide).
- [ ] Create the judge's GitHub App ^judge-app needs:secrets who:curt start:2027-01-13
  Steps: docs/judge-setup.md, 3 and 4.
  Owner 2026-12-31 (asked in session): the judge setup waits for the 2027-01-13 decision on whether cici stays (todospace ^cici-decide).
- [ ] Add a model key, so CI can review what changes are for ^judge-key needs:secrets who:curt start:2027-01-13
  Steps: docs/judge-setup.md, 1. Useful by itself, before anything blocks.
  Owner 2026-12-31 (asked in session): the judge setup waits for the 2027-01-13 decision on whether cici stays (todospace ^cici-decide).
