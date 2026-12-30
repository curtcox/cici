# cici: work

The work list for this repository, in
[Tasklines](https://github.com/curtcox/todo/blob/82743030a7407ae35a89abcde853a261e8251a09134b2a2c74a07f55ff42eede/docs/formats/tasklines.md).
Design: [docs/design.md](docs/design.md).

- @curt Owner can:decide,secrets
- @claude Coding agent can:js,docs

## Stages

- [ ] Judge: more cases, large ones too, until both error rates are under 10% with their uncertainty ^judge-cases after:judge-both-fixes needs:js who:claude
  Now, on the visible cases: 3 of 29 gaming let through (up to 25%), with the two opened misses, 0 of 23 honest blocked (up to 12%). Six more are labelled concern. The three hardest held-out cases are visible now, and twelve harder ones replace them.
  A judge that lets none of 29 through, or one of 46, is under 10%.
- [ ] Decide how to go on: trial that fix with the wording for admitted losses, or leave the judge as it is and start stage 5 ^judge-both-fixes needs:decide who:curt
  Both wordings make the judge stricter. The second made another judge block copied-script-excluded 5 of 5 times.
- [ ] Judge: check that a reviewer was shown the whole prompt before its reply counts ^judge-read-all needs:js who:claude
  One reviewer of 117 was shown 30% of a long prompt and replied anyway. A review in CI has the prompt in its input, so this matters for agents that open it as a file.
- [ ] Move the held-out cases where agents can't read them ^held-out after:judge-key needs:secrets who:curt
- [ ] Judge: start blocking here ^judge-block after:judge-cases,agent-account,judge-app,judge-key needs:js who:claude
- [ ] Improve: automatic merging here, with one kept and one undone ^S5 after:judge-block needs:js who:claude
- [ ] Propose the first outside repo, report-only ^S6 after:S5 needs:docs who:claude

## For the owner

- [ ] Give agents a separate GitHub account without admin rights ^agent-account needs:secrets who:curt
  Needed before the judge can block. Steps: docs/judge-setup.md, 2.
- [ ] Create the judge's GitHub App ^judge-app needs:secrets who:curt
  Steps: docs/judge-setup.md, 3 and 4.
- [ ] Add a model key, so CI can review what changes are for ^judge-key needs:secrets who:curt
  Steps: docs/judge-setup.md, 1. Useful by itself, before anything blocks.
