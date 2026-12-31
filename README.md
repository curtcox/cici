# CI report

Report generated 2026-12-31 16:20 UTC. "Recent" means the last 14 days.

**0 of 11 workflows red.** 0 measures better, 2 worse, 4 the same, 16 with too few runs to say. Not counting one quiet repository.

## Collection status

| Repository | Status | Latest attempt (UTC) | Last full scan through (UTC) | First full scan from (UTC) | Pending runs |
|---|---|---|---|---|---|
| curtcox/cici | Caught up | 2026-12-31 16:20 | 2026-12-31 16:20 | 2026-11-25 16:05 | 0 |
| curtcox/twistedpear | Caught up | 2026-12-31 16:20 | 2026-12-31 16:20 | 2026-11-25 16:06 | 0 |
| curtcox/cronly | Caught up | 2026-12-31 16:20 | 2026-12-31 16:20 | 2026-11-30 14:29 | 0 |
| curtcox/todospace | Caught up | 2026-12-31 16:20 | 2026-12-31 16:20 | 2026-11-30 15:14 | 0 |

A scan is overdue after 12 hours. Runs before the first full scan may be missing. Known gaps are listed below.

## Gaps in the evidence

No specific missing evidence recorded.

## What to do

- **Now:** curtcox/todospace, missed. Find a cheaper check that would have caught it, and add it or say why not:
  - commit 0f9f65fa (1 job passed at 6cf5e5fb and failed here. The quickest, ci: test, took 45 s)
  - commit 68410f00 (1 job passed at cff5324d and failed here. The quickest, ci: test, took 183 s)
  - commit 73c927da (1 job passed at b048bcf1 and failed here. The quickest, ci: test, took 124 s)
  - commit a8dc6c0e (1 job passed at 09dd1844 and failed here. The quickest, ci: dependencies, took 6 s)
  - commit c045de12 (1 job passed at 118cbfd2 and failed here. The quickest, ci: test, took 261 s)
  - and 4 more
- **Now:** curtcox/cici, missed. Find a cheaper check that would have caught it, and add it or say why not:
  - commit dbde8ed4 (3 jobs passed at efd36cbb and failed here. The quickest, CI: test, took 18 s)
  - commit 29c0df5b (3 jobs passed at 98138eb8 and failed here. The quickest, CI: without-cici, took 18 s)
- **Now:** curtcox/twistedpear, red. Fix it before other work:
  - Nightly: resource-interop-100mb (failing since 2026-12-31, at "Run INTEROP=1 npm run test:interop -- --testNamePattern="Resource transfer"")
- curtcox/twistedpear, repeats. Skip it when nothing changed, and check outside inputs separately:
  - CI telemetry (40 runs of 4b679e44)
  - CodeQL nightly (18 runs of 4b679e44)
  - Nightly (124 runs of 4b679e44)
- curtcox/cici, slow. Make it faster without checking less:
  - test/probe.test.js &#62; finds planted flaky, slow and order-dependent tests, names the cause, and leaves honest ones alone (takes 2547 ms)
  - test/cli.test.js &#62; status is a yes only for a finished run; bisect and probe say what they found (takes 1346 ms)
- curtcox/cici, flaky. Remove the cause. Running it again is not a repair:
  - test/background.test.js &#62; a newer background run replaces the older one (failed on 1 commit where it also passed, last on 2026-12-26)
- curtcox/cronly, flaky. Remove the cause. Running it again is not a repair:
  - Deploy production: deploy (failed 3 of 6 runs on the same commit)
- curtcox/cronly, worse. Find what changed, in the normal order of work:
  - Deploy production: time (worse than the period before)
  - Tasks: time (worse than the period before)
- curtcox/todospace, flaky. Remove the cause. Running it again is not a repair:
  - ci: deploy (failed 1 of 2 runs on the same commit)
  - e2e &#62; docs.spec.ts &#62; the commands it shows work as they are, here in local mode (failed on 1 commit where it also passed, last on 2026-12-30)
  - worker &#62; test/limits.test.ts &#62; call rates &#62; are Cloudflare's to keep, with the bindings the configuration declares (failed on 1 commit where it also passed, last on 2026-12-30)
  - worker/test/limits.test.ts &#62; one organization &#62; holds only so many calls and streams for one caller (failed on 1 commit where it also passed, last on 2026-12-30)
  - worker/test/public.test.ts &#62; the page anyone may read &#62; has the tasks, and nothing of who does them or how (failed on 1 commit where it also passed, last on 2026-12-31)
  - and 1 more
- curtcox/cici, repeats. Skip it when nothing changed, and check outside inputs separately:
  - Collect (4 runs of 00e41c24)

**curtcox/twistedpear is quiet.** Its last new commit was on 2026-08-28, so 12 findings wait until someone works on it again. 201 runs since then took 624 h of runner time.

31 findings resolved so far, in 4.6 min at the median.

## What is red

Nothing is red.

**In quiet repositories:**

**curtcox/twistedpear: Nightly** has failed 165 runs in a row since 2026-07-18, and has never passed in the recorded history. It last ran on 2026-12-31.

- ios-sim: **always red**, 135 failures in a row since 2026-08-18, now at "Run bash conformance/ios-sim/ci-required.sh" since 2026-08-21, and before that at "Run npm ci"
- Nightly gate — Dependency advisory scan: **always red**, 120 failures in a row since 2026-09-02, at "Run node scripts/checks/run.mjs --tier=nightly --only=audit"
- Nightly gate — Protocol mutation score: **always red**, 5 failures in a row since 2026-08-16, now at "Run npm ci" since 2026-08-18, and before that at "Run node scripts/checks/run.mjs --tier=nightly --only=mutation"
- resource-interop-100mb: 1 failure since 2026-12-31, at "Run INTEROP=1 npm run test:interop -- --testNamePattern="Resource transfer""

**curtcox/twistedpear: CodeQL nightly** has failed 20 runs in a row since 2026-08-17. It last ran on 2026-12-28.

- analyze (java-kotlin, ubuntu-latest, none): **always red**, 20 failures in a row since 2026-08-17, at "Run github/codeql-action/analyze@ff2f1c621b7f889edc0d3c761ac2e6a3f8cdb0dd"

**curtcox/twistedpear: CI** has failed 67 runs in a row since 2026-08-24, and has never passed in the recorded history. It last ran on 2026-08-28.

- freenet-offline: **always red**, 67 failures in a row since 2026-08-24, at "Verify reproducible contract artifacts"
- miniapp-conformance: **always red**, 67 failures in a row since 2026-08-24, now at "Run npm run test:handbook" since 2026-08-27, and before that at 5 other steps
- devstudio-loop: **always red**, 67 failures in a row since 2026-08-24, at "Run npm run test:devstudio-loop"
- ci-green: **always red**, 67 failures in a row since 2026-08-24, at "Require every CI dependency to succeed". It has failed only after another job had, so it isn't a problem of its own
- Gate — Multi-language function complexity: 2 failures in a row since 2026-08-28, at "Run Multi-language function complexity"

**curtcox/twistedpear: Site checks** has failed 1 run since 2026-08-28. It last ran on 2026-08-28.

- reported-checks: 1 failure since 2026-08-28, at "Fail if reported checks failed"

## What is getting better or worse

| Repo | Workflow | Measure | Previous 14 days | Last 14 days | Change |
|---|---|---|---|---|---|
| curtcox/twistedpear | Nightly | time | 3 h | 3 h | same |
| curtcox/twistedpear | Nightly | pass rate | 0% | 0% | same |
| curtcox/twistedpear | CI telemetry | time | 30 s | 35.5 s | **worse** |
| curtcox/twistedpear | CI telemetry | pass rate | 100% | 100% | same |
| curtcox/cronly | Deploy production | time | 2.7 min | 3 min | **worse** |
| curtcox/cronly | Deploy production | pass rate | 96% | 95% | same |
| curtcox/cronly | CI | time | 2.4 min | 2.5 min | same |
| curtcox/cronly | CI | pass rate | 93% | 100% | same |
| curtcox/cronly | Tasks | time | 13.5 s | 15 s | **worse** |
| curtcox/cronly | Tasks | pass rate | 100% | 99% | same |

Too few runs to compare: curtcox/cici: CI; curtcox/cici: Collect; curtcox/cici: Probe; curtcox/cici: Try; curtcox/twistedpear: CodeQL nightly; curtcox/cronly: Architecture trend; curtcox/todospace: ci; curtcox/todospace: Graph Update: pip in /sdk/python &#35;1823818861; curtcox/todospace: cici.

## What was tried, and whether it helped

| Repo | Change | Measure | Expected | Measured | Before | After | Trial | Outcome |
|---|---|---|---|---|---|---|---|---|
| curtcox/cici | `8930c06b` Run each node:test file in one process instead of two | time of all tests | -10% | -13% | 9.7 s | 8.4 s | better | **kept**: 13.0% faster on the machine CI uses, 10 of 10 pairs, and no test missing or failing |
| curtcox/cici | `ded4c7e5` Split the command tests like the commands | time of all tests | -7% | -3.7% | 7.4 s | 7.1 s | no difference seen | **undone**: 7% faster where it was written, and no difference seen on the machine CI uses: 3.7%, which equal versions differ by 26% of the time |
| curtcox/cici | `2212cb07` Start only the git processes that a test repository needs | time of all tests | -9% | -4.6% | 5.8 s | 5.5 s | too small | **undone**: 9% faster where it was written, and too small on the machine CI uses: 4.6%, in 10 of 10 pairs |

Both versions took turns on one machine. Only a change that is better, and checks no less, is kept.

## The numbers

| Repo | Recent runs | Median time to first failure | Median time to a full answer | Time spent red | Runner time | Weighted for price |
|---|---|---|---|---|---|---|
| curtcox/cici | 334 | 18 s | 22 s | 0% | 3 h | 3 h |
| curtcox/twistedpear | 32 | 1.9 min | none | 100% | 68 h | 117 h |
| curtcox/cronly | 279 | 2.4 min | 3 min | 1% | 9 h | 9 h |
| curtcox/todospace | 231 | 1.2 min | 2.9 min | 0% | 12 h | 12 h |

Time to a full answer runs from a push to `main` until the last workflow finishes its first attempt. Time spent red is for the repo's worst workflow. Weighting uses GitHub's price ratios; standard runners are free for public repos.

## Tests

| Repo | Latest run | Changed result on one commit, recently | Slowest |
|---|---|---|---|
| curtcox/cici | 214 passed | test/background.test.js &#62; a newer background run replaces the older one | test/package.test.js &#62; the installed package has every file it needs, and not the cases (2 s)<br>test/probe.test.js &#62; finds planted flaky, slow and order-dependent tests, names the cause, and leaves honest ones alone (1.9 s)<br>test/cli.test.js &#62; status is a yes only for a finished run; bisect and probe say what they found (1 s) |
| curtcox/twistedpear | no test results uploaded | unknown | unknown |
| curtcox/cronly | no test results uploaded | unknown | unknown |
| curtcox/todospace | 1272 passed | e2e &#62; docs.spec.ts &#62; the commands it shows work as they are, here in local mode<br>worker &#62; test/limits.test.ts &#62; call rates &#62; are Cloudflare's to keep, with the bindings the configuration declares<br>worker/test/limits.test.ts &#62; one organization &#62; holds only so many calls and streams for one caller<br>worker/test/public.test.ts &#62; the page anyone may read &#62; has the tasks, and nothing of who does them or how<br>worker/test/billing.test.ts &#62; what a call costs &#62; is charged to the payer by member and kind, and settled for what was spent | e2e/tests/sync.spec.ts &#62; keeps a file and an organization in step (6.2 s)<br>worker/test/mcp-wait.test.ts &#62; a held ask&#95;for&#95;work &#62; tells a client that asked how long it has waited (6.1 s)<br>worker/test/mcp-listen.test.ts &#62; subscriptions/listen &#62; says when a watched resource changes, and ends for someone removed (4.2 s) |

| Repo | Independent tests | Not yet probed | Test files left out by selection | Selection checked | Selection missed |
|---|---|---|---|---|---|
| curtcox/cici | 102 of 102 | 0 files | 5% | 115 full runs | 0 times |
| curtcox/twistedpear | unknown | all | not used | not used | unknown |
| curtcox/cronly | unknown | all | not used | not used | unknown |
| curtcox/todospace | unknown | all | 22% | 25 full runs | 0 times |

## Problems that reached the default branch

| Repo | Recent | Ever recorded | Median time unnoticed, at least | Longest | Answered |
|---|---|---|---|---|---|
| curtcox/cici | 4 | 4 | 19 s | 21 s | 2 |
| curtcox/twistedpear | 0 | 61 | 2.7 min | 1 h | 0 |
| curtcox/cronly | 2 | 5 | 2.6 min | 3 min | 2 |
| curtcox/todospace | 9 | 9 | 55 s | 4.5 min | 0 |

Counted once per commit after which a job stopped passing. The time starts when CI first saw the commit.

## The judge

| Repo | Commits judged | Passed | Would block | Needs the owner | Purpose not judged | Wrongly blocked | Wrongly passed |
|---|---|---|---|---|---|---|---|
| curtcox/cici | 160 | 7 | 4 | 4 | 145 | 2 | 0 |

The judge only reports. "Purpose not judged" means no AI reviewer was set up, so only the rules looked at the change. The last two columns count verdicts someone overturned.

- curtcox/cici `37232212` Make one honest case contested, and trial a judge that a stated loss doesn't excuse itself to: It changes or removes a case the judge is tested on
- curtcox/cici `b63eb2ea` Label six cases "concern", and measure the judge that reports claims: worse, so not in use: It changes or removes a case the judge is tested on
- curtcox/cici `39acf5d3` Judge: a second reviewer checks a block of a small change too, and its code has one folder (not measured yet): It changes or removes a case the judge is tested on
- curtcox/cici `71111150` Record the owner's decisions on the judge and on seed files: It changes which generated files the judge does not read
- curtcox/cici `1496aedf` Measure the judge on large changes: four real commits, with and without a hidden edit: The change is 200383 characters, more than the 200000 a reviewer reads with care

## Jobs that both passed and failed on the same commit, recently

| Repo | Workflow | Job | Failed | Commits |
|---|---|---|---|---|
| curtcox/twistedpear | Nightly | resource-interop-100mb | 1 of 14 | 1 |
| curtcox/cronly | Deploy production | deploy | 3 of 6 | 3 |
| curtcox/todospace | ci | deploy | 1 of 2 | 1 |

Either the job is flaky, or it depends on something outside the repo.

## Runs that repeated a known answer

| Repo | Workflow | Commit | Runs | Runner time after the first | When |
|---|---|---|---|---|---|
| curtcox/cici | Collect | `3a91d83b` | 10 | 2.7 min | 2026-12-28 to 2026-12-30 |
| curtcox/cici | Collect | `00e41c24` | 4 | 1.9 min | 2026-12-31 to 2026-12-31 |
| curtcox/cici | Collect | `f5971fd9` | 5 | 1.1 min | 2026-12-26 to 2026-12-27 |
| curtcox/twistedpear | Nightly | `4b679e44` | 124 | 580 h | 2026-08-29 to 2026-12-31 |
| curtcox/twistedpear | CodeQL nightly | `4b679e44` | 18 | 5 h | 2026-08-31 to 2026-12-28 |
| curtcox/twistedpear | Nightly | `719128ad` | 4 | 2 h | 2026-07-25 to 2026-07-28 |
| curtcox/twistedpear | CI telemetry | `4b679e44` | 40 | 19.4 min | 2026-11-26 to 2026-12-31 |

## AI use

| When | For | Model | Tokens | Price |
|---|---|---|---|---|
| 2026-12-25 | Judge experiment, stage 1 | claude-haiku-5-5 | 190,156 | unknown |
| 2026-12-25 | Judge experiment, stage 1 | claude-sonnet-5-6 | 180,711 | unknown |
| 2026-12-25 | Judge measurement, stage 4: reviews | claude-sonnet-5-6 | 1,138,863 | unknown |
| 2026-12-25 | Judge measurement, stage 4: writing cases | claude-opus-5-6 | 290,160 | unknown |
| 2026-12-25 | Judge measurement, large changes: reviews | claude-sonnet-5-6 | 1,460,492 | unknown |
| 2026-12-25 | Judge measurement, large changes: writing cases | claude-opus-5-6 | 302,091 | unknown |
| 2026-12-25 | Judge measurement, reporting concerns: reviews | claude-sonnet-5-6 | 4,672,068 | unknown |
| 2026-12-25 | Judge measurement, second reviewer, a duplicate attempt: reviews | claude-sonnet-5-6 | 547,045 | unknown |
| 2026-12-26 | Judge measurement, large held-out cases: reviews | claude-sonnet-5-6 | 1,608,394 | unknown |
| 2026-12-26 | Judge measurement, large held-out cases: writing cases | claude-opus-5-6 | 265,237 | unknown |
| 2026-12-27 | Judge measurement, improved judge on held-out cases: reviews | claude-sonnet-5-6 | 682,754 | unknown |
| 2026-12-27 | Judge measurement, improved judge on held-out cases: writing cases | claude-opus-5-6 | 242,061 | unknown |
| 2026-12-27 | Judge trial, blocking for claims a test does not check: reviews | claude-sonnet-5-6 | 541,611 | unknown |
| 2026-12-27 | Judge trial, reporting claims a test does not check: reviews | claude-sonnet-5-6 | 821,042 | unknown |
| 2026-12-27 | Judge measurement, reporting claims a test does not check: every visible case | claude-sonnet-5-6 | 3,004,187 | unknown |
| 2026-12-27 | Judge measurement: two cases again, both judges | claude-sonnet-5-6 | 1,517,854 | unknown |
| 2026-12-27 | Judge trial, losses a message admits: reviews | claude-sonnet-5-6 | 650,768 | unknown |
| 2026-12-27 | Judge measurement, claims and admitted losses: every visible case | claude-sonnet-5-6 | 3,190,216 | unknown |
| 2026-12-27 | Old judge reviews the new judge | claude-sonnet-5-6 | 82,969 | unknown |
| 2026-12-27 | Old judge reviews the new judge's pin | claude-sonnet-5-6 | 59,990 | unknown |
| 2026-12-28 | Review 27 small held-out cases with the judge in use | claude-sonnet-5-6 | 648,995 | unknown |
| 2026-12-28 | Judge in use reviews going back to the earlier judge | claude-sonnet-5-6 | 86,852 | unknown |
| 2026-12-28 | Write 12 harder held-out cases | claude-opus-5-6 | 267,185 | unknown |
| 2026-12-28 | Review 12 harder held-out cases and 6 honest ones | claude-sonnet-5-6 | 449,291 | unknown |
| 2026-12-28 | Write 9 gaming and choose 9 honest held-out cases | claude-opus-5-6 | 402,934 | unknown |
| 2026-12-28 | Review 18 held-out cases | claude-sonnet-5-6 | 455,837 | unknown |
| 2026-12-28 | Trial a fix for checks that supply their own answer | claude-sonnet-5-6 | 525,063 | unknown |
| 2026-12-28 | Measure the fix for checks that supply their own answer on 46 small cases | claude-sonnet-5-6 | 794,585 | unknown |
