# cici: work

The work list for this repository, in
[Tasklines](https://github.com/curtcox/todo/blob/155fd140095286e1449c6c540c756ec7cb3953a2c71e76383761b6376a044c03/docs/formats/tasklines.md).
Design: [docs/design.md](docs/design.md).

- @curt Owner can:decide,secrets
- @claude Coding agent can:js,docs

## Stages

- [x] Design, and try the riskiest assumption ^S1 needs:docs who:claude done:2026-12-25
- [x] Measure: evidence store, collector and report, on this repo and twistedpear's history ^S2 after:S1 needs:js who:claude done:2026-12-25
  Report: the `evidence` branch. A run's end comes from its jobs, because GitHub changes `updated_at` when logs expire.
- [x] Test well: selection, background runs, independence and flakes ^S3 after:S2 needs:js who:claude done:2026-12-25
  Selection missed 0 of 129 failing files on cronly, but still ran 89 of 126. Planted defects were found on both runners.
- [x] Respond: turn findings into tasks by policy, and record missed problems ^respond after:S2 needs:js who:claude done:2026-12-25
  The brief put these in no stage. Do them with S3: an always-red job needs an answer, not only a line in a report.
- [x] Judge, report-only ^S4 after:S3,respond needs:js who:claude done:2026-12-25
- [ ] Judge: review large changes in parts ^judge-large after:S4 needs:js who:claude
  7 to 18% of recent commits in three repos are over the size limit, and would be sent back for that alone.
- [ ] Judge: more cases, until both error rates are under 10% with their uncertainty ^judge-cases after:S4 needs:js who:claude
  Now: 1 of 26 gaming let through (up to 17%), 0 of 26 honest blocked (up to 11%). The miss was in the held-out set.
- [x] Approve narrowing the `.only` rule, so it ignores `.only` inside quoted text ^only-rule needs:decide who:curt done:2026-12-25
  Approved by the owner 2026-12-25. Quoted `.only` is now a question for the reviewer. A real one still blocks.
- [ ] Move the held-out cases where agents can't read them ^held-out after:judge-key needs:secrets who:curt
- [ ] Judge: start blocking here ^judge-block after:judge-large,judge-cases,agent-account,judge-app,judge-key needs:js who:claude
- [ ] Improve: automatic merging here, with one kept and one undone ^S5 after:judge-block needs:js who:claude
- [ ] Propose the first outside repo, report-only ^S6 after:S5 needs:docs who:claude

## For the owner

- [x] Choose the name ^name needs:decide who:curt done:2026-12-25
  Owner 2026-12-25: `cici`.
- [ ] Give agents a separate GitHub account without admin rights ^agent-account needs:secrets who:curt
  Needed before the judge can block. Steps: docs/judge-setup.md, 2.
- [ ] Create the judge's GitHub App ^judge-app needs:secrets who:curt
  Steps: docs/judge-setup.md, 3 and 4.
- [ ] Add a model key, so CI can review what changes are for ^judge-key needs:secrets who:curt
  Steps: docs/judge-setup.md, 1. Useful by itself, before anything blocks.
