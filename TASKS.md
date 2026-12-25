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
- [ ] Judge: report-only first, then blocking ^S4 after:S3,respond,agent-account,judge-app needs:js who:claude
- [ ] Improve: automatic merging here, with one kept and one undone ^S5 after:S4 needs:js who:claude
- [ ] Propose the first outside repo, report-only ^S6 after:S5 needs:docs who:claude

## For the owner

- [x] Choose the name ^name needs:decide who:curt done:2026-12-25
  Owner 2026-12-25: `cici`.
- [ ] Give agents a separate GitHub account without admin rights ^agent-account needs:secrets who:curt
  Needed before the judge can bind anyone. Not needed for S2 or S3.
- [ ] Create the judge's GitHub App ^judge-app needs:secrets who:curt
  Claude prepares the exact permissions and steps first.
