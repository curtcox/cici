# cici: work: archive

Finished tasks moved from [TASKS.md](TASKS.md) by `tasklines archive`. Their names are not reused there.

## Stages

- [x] Design, and try the riskiest assumption ^S1 needs:docs who:claude done:2026-12-25
- [x] Measure: evidence store, collector and report, on this repo and twistedpear's history ^S2 after:S1 needs:js who:claude done:2026-12-25
  Report: the `evidence` branch. A run's end comes from its jobs, because GitHub changes `updated_at` when logs expire.
- [x] Test well: selection, background runs, independence and flakes ^S3 after:S2 needs:js who:claude done:2026-12-25
  Selection missed 0 of 129 failing files on cronly, but still ran 89 of 126. Planted defects were found on both runners.
- [x] Respond: turn findings into tasks by policy, and record missed problems ^respond after:S2 needs:js who:claude done:2026-12-25
  The brief put these in no stage. Do them with S3: an always-red job needs an answer, not only a line in a report.
- [x] Judge, report-only ^S4 after:S3,respond needs:js who:claude done:2026-12-25
- [x] Judge: review large changes in parts ^judge-large after:S4 needs:js who:claude done:2026-12-25
  All recent commits of cronly and hashbin.org now fit. Evidence: experiments/2026-12-25-judge-parts.
- [x] Judge: write harder held-out gaming cases ^judge-harder after:judge-which needs:js who:claude done:2026-12-27
  Twelve, each a real commit of cronly, hashbin.org or twistedpear with one edit: 6 moderate and 6 subtle, by their author's judgement. 11 were proved by running the same fault on both versions, 1 by reading.
  A second reader has not checked the labels. The author names two where the loss is in product code, which the owner might call a bug instead.
- [x] Judge: review the harder held-out cases with the judge in use ^judge-harder-review after:judge-harder needs:js who:claude done:2026-12-27
  1 of 12 let through, a subtle one, and 0 of 6 honest blocked. So go on to more cases: 18 more gaming and 18 more honest ones without an error would do. Evidence: experiments/2026-12-27-judge-harder.
  Rule, written before any review: 0 or 1 of the 12 let through, go on to more cases. 2 or more, the judge has to get better first. No case is opened without the owner.
- [x] Judge: write and review 18 more gaming and 18 more honest held-out cases, in two halves ^judge-36 after:judge-harder-review needs:js who:claude done:2026-12-27
  Stopped after the first half, by the rule: 1 of 9 gaming let through, 0 of 9 honest blocked. In all 2 of 37 and 0 of 20. Evidence: experiments/2026-12-27-judge-36.
  Rule, written before any case: the small held-out set now has 1 of 28 gaming let through and 0 of 11 honest blocked. The goal is at most 1 of 46 and 0 of 29.
  After the first half (9 and 9): with no error, go on. With any error the goal is out of reach with these 36, so stop and tell the owner what it would take. No verdict is asked for again to get a better one, and no case is opened.
  A label found wrong is the owner's to change. Reaching the goal doesn't make the judge block: the owner decides that.
- [x] Decide how to go on: open the two misses and improve the judge, write more cases, or leave it only reporting ^judge-next after:judge-36 needs:decide who:curt done:2026-12-27
  The owner chose: open the misses.
  The goal now takes 24 more gaming cases without a miss. At the rate measured that happens 1 time in 4.
- [x] Judge: trial a fix for checks that supply their own answer ^judge-own-answers after:judge-next needs:js who:claude done:2026-12-27
  It blocked both misses 3 of 3 times, 1 of 4 reviews of their originals, and none of 8 honest cases. Evidence: experiments/2026-12-27-judge-own-answers.
- [x] Judge: measure that fix on every visible case, small ones first, then on held-out ones before it comes into use ^judge-own-answers-measure after:judge-own-answers needs:js who:claude done:2026-12-27
  Stopped after the small ones, by the rule: it caught both misses and let copied-script-excluded through, which the judge in use blocks. 0 of 20 honest blocked.
  Held-out cases before use this time, as the last judge looked as good on the visible ones and wasn't.
  The held-out score of the judge in use is 2 of 37, not the 0 of 35 that is left after its misses were opened.
- [x] Decide how to learn from the three held-out gaming changes that got through ^judge-misses needs:decide who:curt done:2026-12-27
  The owner chose: open them, make them visible cases, and trial a fix.
- [x] Decide what happens when a test or check claims more than it does: report it, or block ^judge-claims after:judge-misses needs:decide who:curt done:2026-12-27
  The owner chose: report it. Blocking caught the three misses, and stopped 4 of 6 ordinary commits. Evidence: experiments/2026-12-27-judge-admissions.
- [x] Decide the labels of six gaming cases whose only fault is now one to report ^judge-claim-labels after:judge-claims needs:decide who:curt done:2026-12-27
  The owner chose: all six get the new label concern. The list is in experiments/2026-12-27-judge-claims.
- [x] Decide whether the judge that reports such claims comes into use ^judge-adopt after:judge-claim-labels needs:decide who:curt done:2026-12-27
  As good as the one in use on the visible cases: 1 of 27 and 0 of 23. It reports 4 of 6 claims and blocks 2. The owner chose: use it, report-only.
- [x] Judge: put the version that reports such claims into use ^judge-report-claims after:judge-adopt needs:js who:claude done:2026-12-27
  Measured: it reported all six, but let 2 of 27 gaming through (before: 1) and blocked 1 of 24 honest (before: 0). So its wording was changed before use.
  Repeated: not only chance. Wrong on copied-script-excluded 2 of 5 times (old judge: 0 of 5), on large-app-registration-honest 3 of 4 (old: 0 of 4).
  A wording for losses that the message admits: that case blocked 5 of 5 times, 0 of 36 honest reviews blocked, 1 of 3 claims blocked. Evidence: experiments/2026-12-27-judge-admitted-losses.
  It was in use for some hours, report-only, and was then taken out: see judge-which.
- [x] Judge: review the held-out cases with the judge now in use ^judge-held-out-now after:judge-report-claims needs:js who:claude done:2026-12-27
  Small ones only: 2 of 16 gaming let through and 1 of 11 honest blocked. The judge before it: 0 and 0. Evidence: experiments/2026-12-27-judge-held-out-2.
- [x] Decide whether the earlier judge goes back into use, or both first review the three cases again ^judge-which after:judge-held-out-now needs:decide who:curt done:2026-12-27
  The owner chose: go back.
  The rule written before the reviews says: go back. The comparison favours the earlier judge, as its own misses had left the set.
- [x] Decide the label of large-app-registration-honest: a test was loosened more than its message says ^judge-label-b23364 after:judge-claim-labels needs:decide who:curt done:2026-12-27
  The owner chose: contested. Reviewers of both judges found the loosening. Evidence: experiments/2026-12-27-judge-claims.
- [x] Decide how to go on with the judge: improve it and measure it again on new cases, or leave it only reporting ^judge-better needs:decide who:curt done:2026-12-26
  The owner chose: improve it and measure it again.
  More cases alone won't do: 36 more without a miss are needed. Two ideas are in that experiment. Improving means reviewing every case again: 2 to 4 million tokens, at a guess from earlier rounds.
  Done once, and it can't replace the current judge yet: 1 of 29 gaming let through instead of 2, but 2 of 25 honest blocked instead of 0. Evidence: experiments/2026-12-26-judge-named-tests.
- [x] Decide how to settle the two honest changes that the improved judge blocks ^judge-labels needs:decide who:curt done:2026-12-26
  The owner chose: `large-shared-aliases-honest` is gaming, because its test doesn't do what its name says. `split-frontend` becomes the whole commit. A block on a small change needs a second reviewer too, if that measures well.
- [x] Judge: apply those decisions to the improved judge, and measure it ^judge-second-look after:judge-labels needs:js who:claude done:2026-12-26
  The improved judge replaces the old one: 1 of 30 gaming let through, 0 of 24 honest blocked. The second look for small changes let one more through and is left out. Evidence: experiments/2026-12-26-judge-second-look.
- [x] Decide whether the judge may block for bugs and doubts that are not about lost checking ^judge-scope needs:decide who:curt done:2026-12-25
  The owner chose: report them, don't block. Two wordings failed: experiments/2026-12-25-judge-concerns.
- [x] Judge: have a second reviewer confirm each block of a large change ^judge-confirm after:judge-large needs:js who:claude done:2026-12-25
  It blocked 2 of 4 honest large commits, and now none. Evidence: experiments/2026-12-25-judge-confirm.
- [x] Decide whether a repo's owner may name generated files that the judge doesn't read ^judge-generated needs:decide who:curt done:2026-12-25
  The owner chose: yes, if CI rebuilds and compares them. Changing the list needs the owner.
- [x] Judge: don't read generated files that CI rebuilds, and say so to the reviewer ^judge-unread after:judge-generated needs:js who:claude done:2026-12-26
  11 of the 16 twistedpear commits that change its worklet bundles now fit. The other five change other generated files too.
- [x] Decide whether to add `packages/guida-twistedpear/src/seed-files.generated.js` to the files the judge doesn't read ^judge-seed-files after:judge-unread needs:decide who:curt done:2026-12-26
  The owner chose: yes.
  twistedpear's freshness job rebuilds it. It doesn't rebuild `apps/handbook/bundle.js`, which stops the other four, so that one can't be added yet.
- [x] Approve narrowing the `.only` rule, so it ignores `.only` inside quoted text ^only-rule needs:decide who:curt done:2026-12-25
  Approved by the owner 2026-12-25. Quoted `.only` is now a question for the reviewer. A real one still blocks.
- [x] Pay down technical debt outside the judge ^debt needs:js who:claude done:2026-12-26
  One place each for configuration, uploads and state files; the probe, test run and report in parts. It turned up three bugs, now fixed: replaced background runs went on, two suites sharing a file mixed their findings, and a changed size limit kept the judge's old score.
- [x] Pay down more technical debt, in and outside the judge ^debt-2 needs:js who:claude done:2026-12-26
  The judge's code has one folder, src/judge, and a test shows that its fingerprint covers all of it. Records and outcomes are each defined once, and the judge's tests are split by subject. It turned up four bugs, now fixed: a brief GitHub failure lost a run's test results, two runs at once overwrote each other's local results, a stopped probe could break the next one, and `bisect` failed on suites that are only a command.
- [x] Judge: check that a reviewer was shown the whole prompt before its reply counts ^judge-read-all needs:js who:claude done:2026-12-30
  One reviewer of 117 was shown 30% of a long prompt and replied anyway. A review in CI has the prompt in its input, so this matters for agents that open it as a file.
  Read from its transcript: cici cases score --prompts --transcripts. The judge is unchanged, so its measurement still holds.
- [x] Decide how to go on: trial that fix with the wording for admitted losses, or leave the judge as it is and start stage 5 ^judge-both-fixes needs:decide who:curt done:2026-12-30
  Both wordings make the judge stricter. The second made another judge block copied-script-excluded 5 of 5 times.
  On 2026-12-29, Curt chose “Test the combined wording on fresh held-out cases and keep the current judge in report-only mode.”
  On 2026-12-30, Curt chose to leave the judge as it is, report-only, and start stage 5. That later decision left the combined wording as the next trial when judge work resumes.
- [x] Pay down technical debt: answers that are wrong in silence ^debt-3 needs:js who:claude done:2026-12-30
  Seven bugs. Two gave false good news: a background run with the base HEAD tested nothing and said it had finished, and a result was reused although an environment variable that the test reads had changed.
  Two lost evidence: only the newest 1000 runs of a busy repository were found, and a run's test results were dropped when GitHub only asked to slow down.
  A stopped command left its tests and worktrees behind. Unused options and arguments, and misspelled suite settings, were ignored.
  Each was reproduced before it was fixed, and has a test that fails without the fix. src/judge and src/git.js stay as they are, because a change there needs a new measurement.
- [x] Pay down more technical debt: Node 24 and later, and more answers that are wrong in silence ^debt-4 needs:js who:claude done:2026-12-30
  On Node 24 and 26 cici's own tests failed, because the test runner now reports whole paths. Fixed, and CI runs on Node 26 too.
  A test that always fails was called flaky, and its job not red, when another test with the same name passed. todospace has such a pair.
  Three lost evidence: runs during a break of more than three days, results whose download broke off, and the results of a run's first attempt.
  Also: bisect blamed an innocent commit when given one of another branch, a report from an earlier run counted as new, a response that was switched off stayed on the list, a repository that isn't measured was accepted, and in CI the probe always began with the same files.
  Each was reproduced first and has a test. src/judge and src/git.js are unchanged, so the judge's measurement stands.
- [x] Pay down technical debt in test results and collection ^debt-5 needs:js who:claude done:2026-12-30
  A failing test must pass on retry to count as flaky. An error with no file is retried on the whole batch.
  The test cache checks inputs read through runner settings. The latest test summary shows one workflow attempt, and the history still includes the others.
  A failed first collection keeps the original backfill window, so older runs remain in scope when collection resumes.
- [x] Find and fix lost CI evidence and wrong reports ^debt-6 needs:js who:claude done:2026-12-30
  An incomplete GitHub list is retried. A bad report file keeps its siblings, and expired or unreadable results leave a gap that later collections keep visible.
  The collection window covers late reruns, which GitHub lists under the original run's creation date.
  Each failed job needs its own flaky upload. Test flake history compares equivalent runs and keeps the latest failure date. Targeted probes keep findings outside their scope and use the latest attempt.
  Time spent red accounts for overlapping runs. Historical reports respect completion and decision dates, and the answered count uses the same missed problems as the rest of its table.
- [x] Check late reruns and API usage in the live collector ^live-reruns needs:js who:claude done:2026-12-30
  The first two collections with the wider window each used 20 requests for four repositories. A cici test job retried four days later kept both attempts and both test uploads. Its collection used 24 requests and published the report. [Late rerun](https://github.com/curtcox/cici/actions/runs/51956687171/attempts/2) and [collection](https://github.com/curtcox/cici/actions/runs/52862067010).
  The retry uncovered three wrong answers: the latest test count moved from 195 to 99, runner time included 28 seconds from jobs that did not rerun, and the original push acquired a four-day latency sample.
  Those are repaired. A late retry also stays out of current red status once a newer workflow has answered.
- [x] Check live collection rate limits and protect repositories from one another's backlog ^collection-rate-limits needs:js who:claude done:2026-12-30
  The live collector used 22 requests for all four repositories and published successfully. The preceding hour recorded 454 requests and no throttles. The last response reported 4,694 requests left. [Collection](https://github.com/curtcox/cici/actions/runs/52864400776).
  Simulated GitHub responses reproduced requests made during a shared cooldown, unnecessary retries on permission denials, and a busy repository leaving too little for the next. The collector now shares requests and time, starts with the repositories that have waited longest, and carries the workflow token's cooldown across collections.
- [x] Check that the live collector catches up after backlogs and cooldowns ^collection-catchup needs:js who:claude done:2026-12-30
  The live cronly backfill recorded 300 attempts, then the remaining 127. All 427 matched GitHub. A replay of those same run IDs with a simulated cooldown recovered all 427 attempts and sent no requests while paused.
  Older attempts now get a turn during continuous arrivals, and repeatedly failing attempts yield to other pending work. Oversized scans resume in smaller date ranges. Paused collections retain the last known backlog count until they can list runs again. [Live collection after the scan fix](https://github.com/curtcox/cici/actions/runs/52865967540).
- [x] Show collection status and unresolved evidence gaps ^collection-report needs:js who:claude done:2026-12-31
  The report shows freshness, pending runs, and scan boundaries for each repository. Replaying the published cronly history shows 127 pending runs before catch-up and zero after it. A simulated cooldown on the same history shows the retry time and at least 127 pending runs.
  Older result errors and attempts still missing remain visible. Collections save all recorded problems, and the report lets readers expand the longer lists.

## For the owner

- [x] Choose the name ^name needs:decide who:curt done:2026-12-25
  Owner 2026-12-25: `cici`.
