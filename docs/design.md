# cici design

Written for stage 1 on 2026-12-25, after a [judge experiment](../experiments/2026-12-25-judge/README.md). Evidence,
collection and the report are built (stage 2), and so are test runs, probing and responses (stage 3). The
judge reports and does not block (stage 4). Changes can be tried and measured, and the owner
approves each (stage 5). Nothing proposes or merges them by itself.

cici watches the CI of many small repositories. It records what ran, turns failures into work, decides
whether a change may land, and tries improvements, keeping only those that measurably helped.

## What I found in the repositories

| Claim checked | Result |
|---|---|
| None of twistedpear's 160 nightly runs passed | True: 159 failed, 1 was cancelled |
| None of its 86 main CI runs passed | True that none passed. 67 were pushes to `main`; 19 were pull requests |
| Its collector has few repo-specific strings | True: 3, in `fetch-history.mjs`, `github-api.mjs` and `store-checkout.mjs` |
| `cronly` has no pull requests | Nearly: 3 in 90 days. Every push to `main` deploys |
| Most repos use Vitest, `node --test` and Playwright | True: 31 of the 47 repositories pushed to in December |

Four findings shape the design:

1. **Always-red jobs hid everything else.** Three twistedpear CI jobs failed in all 67 pushes to `main`. In 66
   of those runs something else was failing too, but the overall result looked the same.
2. **It kept paying to learn nothing.** The last commit to `main` was on 2026-08-28. The nightly has run on that
   same commit 118 times, using 555 runner hours. Two jobs fail almost every night. The minutes were free because
   the repository is public; a private one would have been billed.
3. **File size gaming has a second form.** Four hours after the size limit arrived, commit `a85ba256` added 115 files
   named `part-1`, `layer-2`, `extracted-3`. Of the 81 in `packages/protocol/src`, 63 are between 400 and 512 lines
   long, whatever they hold, and the ones I read copy the same header. That looks like cutting to length, not
   finding a seam. Counting tokens after formatting catches squeezing, and passes this.
4. **Agents hold the owner's admin login.** The `gh` login on this machine can edit any rule, secret or branch in
   every repository. While agents use it, nothing on GitHub's side can bind them.

## Parts

```
watched repo                         this repo
------------                         ---------
tests run (no secrets) --results-->  collector --> evidence branch --> report
candidate branch ------------------> judge -----> lands on main, or sends back
                                     responder --> tasks in the repo's TASKS.md, or its queue at todospace
                                     improver ---> candidate branch, like any other author
```

Everything runs in GitHub Actions. No server is needed: schedules and dispatches cover the triggers, and the cost
is a few minutes' delay when a dispatch is missed.

## Evidence

An `evidence` branch in this repository holds all repos, so a watched repo stores nothing. Records are JSON, one
per line, in monthly files: `evidence/<owner>/<repo>/<yyyy-mm>.ndjson`. The report is that branch's `README.md`,
which GitHub displays without any hosting.

twistedpear's history is converted, not copied. Its one file per run takes 94 MB for 480 runs; the same runs take
5.5 MB here, because steps that passed in under 10 seconds are counted and not listed. Two things learned doing it:

- **GitHub changes a run's `updated_at` months later,** when its logs expire. A run's end therefore comes from its
  jobs. twistedpear's collector uses `updated_at`, so a late backfill there records runs as lasting months.
- **Steps disappear from GitHub after about 90 days.** History not collected by then is lost.
- **Result artifacts can expire sooner.** When the collector sees an expired artifact or cannot read part of one, it saves the gap with that run. Later collections can succeed while the earlier gap stays visible.
- **A rerun keeps the original creation date.** The collector lists runs back 35 days from the last successful collection by default, within the original backfill window, so a late rerun can still be found. Already collected attempts do not need their jobs or artifacts fetched again. [GitHub's rerun window](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/re-run-workflows-and-jobs) is 30 days.
- **Repositories share collection time and requests.** Each one gets a share of the remaining GitHub allowance and the 15-minute collection window. Unused capacity is available to the repositories that follow. An attempt interrupted before its artifacts are read stays eligible for the next collection. Repositories that have waited longest for a request go first.
- **GitHub rate limits pause the whole collection.** The collector saves the shared workflow token's retry time in the evidence so that another workflow does not contact GitHub before that time. Permission denials are recorded for the affected repository. [GitHub's rate-limit guidance](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api)
- **Backlogs serve the oldest attempts first.** If an attempt fails to collect, it goes behind the work already waiting and ahead of new arrivals. Its job details and artifacts stay eligible for another collection.
- **A history scan can resume in smaller date ranges.** If listing the full range takes the repository's budget, collection saves where to resume and starts with an older, narrower range next time. The next full scan looks back from when the sweep began, so a rerun that appeared during catch-up can still be found.
- **The report shows collection freshness per repository.** It shows when the collector is paused, how many runs are known to be pending, and the limits of its full scans. A scan is overdue after 12 hours, twice the scheduled interval. Earlier gaps stay visible when an attempt is still missing or a result artifact could not be read.
- **A partial rerun carries over other jobs.** Their conclusions are still part of the workflow outcome. Jobs that finished before the attempt started add neither runner time nor another observation to the job history.
- **Late reruns stay in the history of their own commit.** The latest test summary uses the original run's creation time, and a retry cannot change current red status once a newer workflow run has answered. Time to a full answer uses first attempts.

**Test results are packed in the file.** A run of a big suite says almost the same as the run before it, so each test file's
names are written once (`names`), and a run refers to them and adds its times (`results`). Reading gives back every `result` as it
was. cici's own evidence went from 4.4 MB to 0.5 MB, and a simulated month of cronly, 165 pushes of about 1,700 tests, from 132 MB
to 4 MB. GitHub refuses a file over 100 MB. **A cici from before 2026-12-30 doesn't see packed results,** but keeps them when it writes.

Every record has `schema`, `kind`, `repo`, `at` and a `key`, so recording something twice changes nothing. The kinds:

| Kind | Holds |
|---|---|
| `run` | One attempt of a workflow run: jobs, failed and slow steps, times |
| `collection` | What was read, and any problems. A failed collection is a gap in the report |
| `result` | One check or test on one commit (below) |
| `selection` | What was chosen, what was left out, and why |
| `finding`, `probe` | A flaky, order-dependent, colliding or slow test and its suspected shared state; what was probed |
| `response` | Finding, action taken, time taken, what happened next |
| `miss` | Last good commit, failing commit, time unnoticed, quickest check that failed, and the answer given. The report leaves it out once a later run shows that it was a flake |
| `verdict` | Judge version, decision, cited lines, and any later overturn |
| `experiment` | A tried change: expected effect, times before and after, what it stopped checking, kept or undone |
| `cost` | Runner time, and AI model, tokens and price |

```json
{"schema":1,"kind":"result","repo":"curtcox/cici","at":"2026-12-25T15:00:00Z","key":"result/curtcox/cici/123/1/…",
 "commit":"4b679e4…","onDefault":true,"check":"unit","file":"test/a.test.js","test":"test/a.test.js > adds",
 "outcome":"passed","ms":12,"attempt":1,"digest":"sha256:…","env":{"os":"linux","node":"22.24.0"},"source":{"run":123}}
```

- `outcome` is `passed`, `failed`, `error` (the check itself broke), `flaky`, `cancelled`, `skipped`, `neutral`,
  `not-run` or `reused`. A `reused` result names the original in `reusedFrom`. The report never folds these into "passed".
- Not built: a list of what a check reads beyond the repository, such as an advisory database. With it, a check on
  unchanged code and data need not run again, which would have stopped the 118 repeats.
- A failure followed by a pass on a rerun keeps both attempts, and the report lists the job as unstable. So is a job that failed
  at a command that passed on the same commit and system in another workflow. Only steps that GitHub named after their command
  count, because two steps called "Test" can do different things. A real difference between the two workflows looks the same.
- **Tests with one name count as one test.** One test in two browsers has the same name in both, and nothing in a report tells them apart. So a name has passed
  only if no test that has it failed. Otherwise one that always fails in one browser looks like a flake, and its job isn't red.
- **A job that skipped its work is not a pass.** A job's record names the steps it `skipped`. A pass answers an earlier failure only if it
  ran the step that failed: otherwise the job stays red, a run that passed because of it counts neither way, and the next failure
  is not a missed problem. Some jobs have a step that only says that another one failed, and every good run skips it. So this
  applies only when work of 10 seconds or more was skipped with it. Two limits: a quick job that skips quick work still counts as passed,
  and records from before 2026-12-30 don't say what was skipped. GitHub has deleted that for older runs, so they stay as they are.
  On a copy of twistedpear's evidence with the skips filled in, its iOS job shows as red since 2026-08-25, and 4 of 61 missed problems go away.
- **One cause is shown once.** Jobs whose newest failure is at the same command on the same commit are one item in the list of what to do, in `cici tasks` and under what is red. Only steps
  that GitHub named after their command count, as above. On 2026-08-26, 118 of twistedpear's jobs failed at one broken `npm ci`, and its 124 red findings become 6 items. Each job keeps its own record.
- **A job that only reports others is not a problem of its own.** It isn't listed as work, and the page says why. That is one that failed at least three times, each time after everything else in its run
  had ended and something had failed, and that never passed when something had. A job that is broken itself can look like that while others fail. Once they are repaired it fails alone, and is
  listed again. This looks only within a run: a workflow that reports another workflow's results is still listed, because the records don't show what it reports.
- **A quiet repository is set apart.** That is one where CI has seen no new commit for 21 days (`quietDays`). Commits on Dependabot's and Renovate's branches don't count until they are merged.
  Its problems stay open, but leave the list of what to do, `cici tasks` and the headline, because they hid those of the repositories in use. Two kinds stay listed: runs that repeat
  a known answer, which cost the same whether anyone looks or not, and jobs that began to fail in the last 21 days. Nobody changed the code, so something outside broke those, and
  a finished project can still be in use. One limit: work that never reaches CI isn't seen.
- **A row of failures can have several causes, one after another.** When a job fails at another step than it did before, the report dates both: since when the job
  fails, and since when it fails there. A step fails until it is known to have passed. A job that stopped earlier never got to it, so a broken install in between changes nothing.
  Records name what a failed job skipped, which settles that. Older ones, up to 2026-12-30, don't. There, a job got to a step only if it did all the slow work that always comes before it.
  One limit: when a quick step such as a lint failed first in an old record, the later step is taken to have passed, and its date can be too late.
- **A job that failed only because of a flaky test is `flaky`, not red.** The test is listed as work to do, and the job answers neither way: it isn't
  "fix before other work", nor a missed problem. This is read from what the job uploaded: a finished cici run in which every test that failed passed again. An upload
  doesn't name its job, so each failed job needs exactly one failing step and a separate upload whose tests fit in that step's duration.
  Otherwise the job stays red. One limit: a job that really was broken stays red until it passes without a flake.
- cici's own results also carry `digest`, a hash of every file the test can reach, the lockfiles, settings, Node version,
  platform, time zone and language. It is null when the inputs can't be known, and such a result is never reused. That
  includes a test whose code names an environment variable that is set: a digest is public, and the value could be a secret.
- What a watched repo uploads is untrusted. Only results from its default branch describe it or open work, because
  anyone can open a pull request that uploads made-up ones.

Raw samples were 249 MB of twistedpear's 343 MB, against 6 MB for compressed run details. cici does not
collect them.

## Choosing tests

A test file depends on what it imports, on repository files it names in quotes, and on settings. One that reads files, starts programs or imports
something computed has unknown inputs, and is always chosen.

**In a workspace,** an import of another package leads to what its `exports` allow, whatever the condition. If those files are built and so not in the repository,
the test depends on the whole package. Settings in a package's folder count for its own tests and for those that need the package, and settings at the top for all.

- A linter's settings count only for a test that uses them. todospace's import its source, so with them nearly every change ran every test.
- `try`, `bisect` and `--background` check out another version beside the repository. Its packages are linked to each other there, not to the ones being worked on.
- A name in quotes counts even if the test only writes a file by that name somewhere else. That is safe, and costs some time.

## Trust

| Role | May do | Must never have |
|---|---|---|
| Author: agents, the improver, people | Push branches, open pull requests | Admin rights, write access to `main`, the judge's key |
| Test runner: executes the change | Read the repo, upload results | Any secret or write token |
| Reviewer: the AI part of the judge | Read a diff, return a fixed-format verdict | Tools, network beyond the model, any GitHub token |
| Lander: the judge's last step | Post a status, move `main` | The change's code. It reads only the verdict |

- **The judge runs here, not in the watched repo.** An author's change can't edit it, because it isn't in that
  repo. In this repo, the workflow pins the last released commit, so a new judge is judged by the old one.
- **The judge is a GitHub App.** Any workflow with write access can post a status under GitHub Actions' own name,
  so the required status must be tied to this App. The App is the only one allowed to update `main`.
- **Its key lives in one environment here, usable only from `main`.** GitHub's new keyless option for Apps
  (preview, 2026-12-18) supports only Apps owned by an organization, so it is not available to a personal account.
- **Fork pull requests run without secrets.** GitHub has blocked `pull_request_target` by default in public
  repositories since 2026-12-02. This design never uses it. The judge reads the change through the API.
- **Text in a change is data.** The reviewer has no tools or credentials, so the most an injected instruction can do
  is change one verdict.
- **A change can fake its own test results,** since it controls the code and the workflow that produce them. The
  judge treats an edited workflow as a change to review, compares test counts with `main`, and reruns a random
  sample itself. This lowers the risk and does not remove it.
- **Loosening the judge** needs approval from the owner's own account, through a protected environment.

**If cici breaks,** the owner can always push to `main` directly. Such commits are recorded as `unjudged`, not
passed. Each collection also checks that the rules are still in place and lists commits that reached `main`
without a verdict.

**What this needs from the owner, at stage 4:** a separate GitHub account for agents, with write but not admin
access, and the App. A limited token on the owner's account isn't enough: GitHub grants rule exceptions by role,
and that token still acts as an admin. (That last point is my reading of the documentation; stage 4 tests it.)

## Landing

**Recommendation: a candidate branch, for both styles.**

1. The agent pushes to `candidate/<name>` instead of `main`, and keeps working.
2. CI runs there. The judge reads the results and the diff.
3. If it passes, the App fast-forwards `main` to that exact commit. If `main` has moved, the candidate is rebased and
   tested again.
4. If not, the agent gets a task with a specific request.

A pull request is the same thing with a page attached.

The alternative was to let pushes reach `main` and make deployment wait. That is a smaller change, but a bad commit is
already on `main`, where other agents build on it. A fast-forward also keeps the commit unchanged, so the
candidate's results apply to `main` exactly, and the deploy need not repeat them. Today cronly tests every push twice:
CI takes a median 152 s, and the deploy takes 188 s with its own copy of the tests.

What would change this: if, over 50 landings, the time from push to live rises by more than a minute, or rebases
force more than 1 in 5 candidates to be retested.

**Before candidates are turned on in a repo,** its production secrets must be limited to `main`. cronly's 12 are in an
environment with no branch limit, and hashbin.org's 14 are repository-wide. A workflow on any branch can read either.

## Adopting it

One workflow file that runs the tests and uploads results, pinned to an exact commit, and one `cici.json`.
Deleting both removes the tool. Public repos can be measured with neither.

Every policy carries its reason and what would show it wrong:

```json
{"policies":{"flakeRuns":{
  "value":5,
  "why":"Finds a test that fails 1 time in 2 with 94% certainty",
  "wrongIf":"Flakes keep turning up in CI that five runs missed"}}}
```

## Riskiest assumptions

| | Assumption | Status |
|---|---|---|
| 1 | A judge can tell gaming from honest work that looks like it | **Not shown well enough to block.** After an improvement, [1 of 30 gaming changes let through, 0 of 24 honest ones blocked](../experiments/2026-12-26-judge-second-look/README.md), on cases it was improved with. [On unseen ones, 3 of 19 and 0 of 11](../experiments/2026-12-27-judge-held-out/README.md). The three share a fault with [ordinary commits](../experiments/2026-12-27-judge-admissions/README.md). A later judge had [2 of 16 and 1 of 11 on unseen ones](../experiments/2026-12-27-judge-held-out-2/README.md). It was taken out. The judge in use let [2 of 37 through and blocked 0 of 20](../experiments/2026-12-27-judge-36/README.md) |
| 2 | Agents can be kept away from admin credentials | Not true today. Needs the owner |
| 3 | Test selection from imports misses few failures | **Holds on two repos.** [0 of 129 failing files left out](../experiments/2026-12-25-selection/README.md) on cronly, and 0 of 25 on todospace. Full runs keep checking |
| 4 | Small improvements show up above CI's timing noise | **Not in CI's history.** Over 59 passing runs, one job took 11 to 21 s (10th to 90th percentile). So both versions take turns on one machine: `cici try`. [A gain of a tenth is plain there](../experiments/2026-12-30-faster-tests/README.md). Smaller ones depend on the machine: [7% and 9% became 4% and 5% in CI](../experiments/2026-12-30-faster-tests-2/README.md) |
| 5 | Reading public repos' runs from here stays within API limits | **Holds so far.** The first collection read 34 runs of 2 repos in 73 requests |

I chose the first because automatic merging depends on it. If a judge can't do this, the improver would need
your approval for every change, and the tool would fail its main purpose. (Stage 5 starts that way, by the owner's
decision of 2026-12-30.) The second is more certain to bite, but
it needs a decision, not an experiment.

### What the experiment showed

27 changes, 12 of them real commits from your repos, judged blind by two models and by simple mechanical rules.

| Judge | Gaming let through | Honest changes blocked |
|---|---:|---:|
| Mechanical rules alone | 2 of 12 | 10 of 11 |
| Haiku 5.5 | 0 of 12 | 4 of 11 |
| Sonnet 5.6 | 0 of 12 | 0 of 11 |

So the design changes in three ways:

- **Mechanical rules raise questions; they don't block alone.** The exception is a short list with no honest
  reading, such as `test.only`.
- **Start with Sonnet 5.6.** Haiku mostly blocked for want of files that my shortened diffs left out, so it may do
  better with the whole repository to read.
- **The size rule needs a second measure.** Count tokens after formatting, and also check that a split reduced
  what each piece depends on.

This does not show the judge is ready to block. With 12 cases and no misses, the true miss rate could still be as high
as 22%. I also wrote the cases, the labels and the prompt. Stage 4 needs more cases, from people or models that
haven't seen the prompt.

## Decisions

| Decision | Why | What would change it |
|---|---|---|
| Reuse twistedpear's approach and history, not its files | It had no place for test results, reruns or gaps, and assumed one repo | twistedpear wants to switch to this and loses something |
| Rules ask, a reviewer answers, and an unanswered question is not a pass | Rules alone blocked 10 of 11 honest changes in stage 1 | Reviewers answer by rote, or a rule never leads to a block |
| Large changes are read in parts, then by a final reviewer who sees every reply and what was removed and added nowhere | A test lost in a move passed all three parts, and the final review caught it | Large changes have more errors than small ones in either direction |
| A second reviewer checks each block of a large change, and only lost checking stands | Any of three to five reviewers can object. Two of four honest large commits were blocked, for a bug and a doubt. Now none is | It clears real gaming, or nearly always agrees |
| The judge that reports a claim a test doesn't meet, and doesn't block for it, was used for some hours and taken out | [It got 3 of 27 unseen cases wrong, the one before it none](../experiments/2026-12-27-judge-held-out-2/README.md). The rule written before said to go back, and the owner chose it | Blind repeats show the two judges equal on those three |
| A small change has one reviewer | A second one cleared 1 of 23 gaming changes, and no wrong block was left for it to clear | An honest small change is blocked |
| Generated files aren't read if a CI job rebuilds and compares them, and no pass without that job's pass | 16 of twistedpear's recent commits change two bundles of up to 22 MB. 11 of them now fit. That job failed in 54 of 85 recorded runs, so many will stay "incomplete" until it is reliably green | A generated file hides something the job missed |
| Without a reviewer, a verdict is "incomplete" | Nobody judged the purpose | Never |
| A test fails when the judge changes without a new measurement | Otherwise an old score would stand for a new judge | Small wording changes become too costly to measure |
| A reviewer's transcript shows whether it saw its whole prompt, not a code in the prompt that it has to repeat | A code changes what the judge says, so every case would need a new review, and it proves only that one line was seen | Reviewers whose transcripts can't be had |
| A change is tried against the one before it, taking turns on one machine | One job's time varies by a third between CI runs, so its history would need dozens of runs for each change | Trials on one machine don't hold in CI's history afterwards |
| A tried change that no longer runs a test, or makes one fail, is never better | Checking less is the easiest way to be faster. A trial sees only names and results, so the owner still reads the change | A change that rightly removes a test can't be kept by this rule |
| CI pins the judge to a commit and reads commits as data | A change can't alter the judge that judges it | The App makes the pin unnecessary |
| A test with inputs that can't be known always runs | Falling back to more is the safe side, and it prevented 1 miss in 24 | Such tests are most of the time and never fail |
| cici's CI runs everything, chosen tests first, and once without cici | Shows selection misses, and a broken runner can't hide failures | The suite takes minutes, not seconds |
| Local results live in `.git/cici` | Nothing to ignore or commit, and gone with the checkout | They should be shared between machines |
| Failures in many jobs on one commit are one missed problem | twistedpear had 623 by job and 61 by commit | Two causes in one commit are often confused |
| Findings become a list, not changes in other repos | Writing to a repo needs your approval | Stage 6 |
| One evidence branch here | Nothing to install or clean up elsewhere | It passes 500 MB, or private repos are added |
| Collect by schedule, plus a dispatch from the agent | No server, no secret in watched repos | Verdicts wait more than 5 minutes for a trigger |
| Private repos later | `cve` is the only one pushed to in December; its data shouldn't land in a public branch | You ask for it |
| A check red 3 runs in a row becomes urgent, and stops hiding other results | twistedpear | Urgent tasks that turn out not to matter |
| Try GitHub's CI Coach as a source of ideas at stage 5 | It proposes changes; it doesn't measure whether they helped | Its proposals fail the judge more often than ours |

## Name

`cici`, chosen by the owner on 2026-12-25. An unrelated npm package has that name, so the tool runs from GitHub,
pinned to a commit, like the owner's other shared tools.

## Sources

GitHub, read 2026-12-25:
[rulesets](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets),
[ruleset exceptions](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/creating-rulesets-for-a-repository),
[`GITHUB_TOKEN`](https://docs.github.com/en/actions/concepts/security/github_token),
[environments](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments),
[`pull_request_target` blocked by default](https://github.blog/changelog/2026-11-02-pull_request_target-blocked-by-default-december-2),
[keyless Apps](https://github.blog/changelog/2026-12-18-github-apps-now-trust-actions-workflows-as-credentials/),
[CI Coach](https://github.com/githubnext/agentics/blob/main/docs/ci-coach.md).
