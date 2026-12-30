# cici: work

The work list for this repository, in
[Tasklines](https://github.com/curtcox/todo/blob/82743030a7407ae35a89abcde853a261e8251a09134b2a2c74a07f55ff42eede/docs/formats/tasklines.md).
Design: [docs/design.md](docs/design.md).

- @curt Owner can:decide,secrets
- @claude Coding agent can:js,docs

## Stages

- [ ] Judge: more cases, large ones too, until both error rates are under 10% with their uncertainty ^judge-cases after:judge-key,agent-account,judge-app needs:js who:claude
  Now, on the visible cases: 3 of 29 gaming let through (up to 25%), with the two opened misses, 0 of 23 honest blocked (up to 12%). Six more are labelled concern. The three hardest held-out cases are visible now, and twelve harder ones replace them.
  A judge that lets none of 29 through, or one of 46, is under 10%.
  Waits for what blocking needs from the owner, who chose on 2026-12-30 to spend nothing more on the judge for now.
  Next to try then: the fix for checks that supply their own answer, together with the wording for admitted losses.
- [ ] Move the held-out cases where agents can't read them ^held-out after:judge-key needs:secrets who:curt
- [ ] Judge: start blocking here ^judge-block after:judge-cases,agent-account,judge-app,judge-key needs:js who:claude
- [/] Improve: try changes here with the owner approving each, and measure them, with one kept and one undone ^S5 needs:js who:claude
  Doesn't wait for the judge any more: the owner decided that on 2026-12-30. Nothing merges by itself.
  One is kept: one process for each node:test file, 13% faster on the machine CI uses. Three others did not help and never reached main. Evidence: experiments/2026-12-30-faster-tests.
  Still open: one undone. The owner chose to wait for a real one, a change that looked good here and fails on the machine CI uses, not to land one that is expected to fail.
- [x] Pay down technical debt: answers that are wrong in silence ^debt-3 needs:js who:claude done:2026-12-30
  Seven bugs. Two gave false good news: a background run with the base HEAD tested nothing and said it had finished, and a result was reused although an environment variable that the test reads had changed.
  Two lost evidence: only the newest 1000 runs of a busy repository were found, and a run's test results were dropped when GitHub only asked to slow down.
  A stopped command left its tests and worktrees behind. Unused options and arguments, and misspelled suite settings, were ignored.
  Each was reproduced before it was fixed, and has a test that fails without the fix. src/judge and src/git.js stay as they are, because a change there needs a new measurement.
- [ ] Improve: merge such changes automatically ^auto-merge after:S5,judge-block needs:js who:claude
- [ ] Propose the first outside repo, report-only ^S6 after:S5 needs:docs who:claude

## For the owner

- [ ] Give agents a separate GitHub account without admin rights ^agent-account needs:secrets who:curt
  Needed before the judge can block. Steps: docs/judge-setup.md, 2.
- [ ] Create the judge's GitHub App ^judge-app needs:secrets who:curt
  Steps: docs/judge-setup.md, 3 and 4.
- [ ] Add a model key, so CI can review what changes are for ^judge-key needs:secrets who:curt
  Steps: docs/judge-setup.md, 1. Useful by itself, before anything blocks.
