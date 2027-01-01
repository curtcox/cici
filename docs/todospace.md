# todospace and cici

2026-12-30. todospace is the first repository, besides this one, whose tests cici runs. **Steps 1 and 2 are in place:** the owner agreed to both, and
cici's job has been on todospace's `main` since 2026-12-30 (`dd82c51`). It is compared with `ci.yml` until 2027-01-13. Step 3 is still to be decided.

## Why todospace

Commits are counted since 2026-11-30, because push dates mislead: most repositories got one bulk update on 30 December.

| Repository | Commits, 30 days | Last 7 days | Test files | Workflows | For a first conversion |
|---|---:|---:|---:|---:|---|
| **todospace** | 214, all since 21 December | 79 | 133 | **1** | **One job runs every test, and production waits for it** |
| device-based-auth | 841 | 153 | 462 | 7 | The busiest. Seven workflows, with tests in JavaScript, Python and Go |
| subetha | 560 | 71 | 237 | 9 | Also Rust, Python and mobile builds |
| hashbin.org | 273 | 42 | 209 | 9 | Its API tests are mostly shell scripts |
| tally | 155 | 8 | 52 | 4 | Quieter now |
| cloudmail | 69 | 22 | 36 | 2 | Built like todospace, so it could be next |

`cve` is private, and cici's evidence is public, so it was left out.

## What was tried

On a copy of todospace at `d15ae16`, with cici installed from a pinned commit:

- **cici ran all of its tests.** The 1,062 Vitest tests are recorded one by one, and the 28 Python tests as one. That took 76 s, and `pnpm test` 70 s, once each. All 71
  browser tests pass too, in 50 s. Nine of them were also run through cici.
- **It stops the job when it should.** A test broken on purpose, and a test file that can't load, each ended with exit code 1.

## The steps

Each is a decision of its own, and each can be undone by itself.

1. **Measure.** Add `curtcox/todospace` to `repos` in this repository. Nothing changes there.
2. **Run cici beside the tests.** Add a `cici.json` and a job that runs cici from a pinned commit and uploads `cici-results`. `deploy` doesn't wait for it, and it gets no secret.
3. **Let cici run the tests.** After two weeks in which both agreed on every run, `deploy` waits for the cici job, and `pnpm test` and `pnpm run e2e` leave
   the old one. The other checks stay as they are.

`cici.json` has one entry like this for each of `spec`, `cli`, `ui`, `scripts`, `actions` and `worker`, one for the Python SDK, and one for the browser tests:

```json
{ "name": "worker", "in": "worker", "adapter": "vitest", "files": ["worker/**/*.{test,spec}.{ts,tsx}"] }
```

## What it would give, and what not yet

- **At once:** each test's result and time on every push, so flaky and slow tests are named, and a trial can say whether a change makes them faster.
- **Possible since 2026-12-30, and worth little yet: running only the tests a change needs.** Over the last 80 commits they are [94% of the test time](../experiments/2026-12-25-selection/README.md),
  because most changes touch `spec`, which nearly everything uses. (By folder it had looked like more: 24% of 210 commits couldn't affect the Worker's tests.)
- **Perhaps more: running parts side by side.** One job now runs the checks, the types, the tests and the browser tests one after another: 33, 18, 70 and 50 s on one machine here.

## Risks

- **Production deploys when the tests pass.** If cici said "passed" wrongly, a broken commit would go live. That is what the two weeks side by side are for.
- **One more thing to keep working:** a cici commit, pinned, that someone has to move.

## When to stop

Four weeks after step 2, keep it if it led to at least one change in todospace, such as a flaky test repaired or a faster run. If cici ever passes a run that `pnpm test` fails, go back
to step 1 until it is understood.

## What step 1 found on the first day

All 153 runs since 21 December were read, with no gaps.

- **CI has become much slower in ten days, because the tests grow.** The job that a deployment waits for took 98 s at the median on 21 December and 250 s on 30 December. That day
  `pnpm test` took 82 s, the browser tests 58 s, `check:arch` 33 s, the types 24 s and installing Chromium 18 s, one after another. Side by side they would take
  about half as long. **So speed is a reason to go on, and a growing one.** (The first version of this page gave medians over all ten days, and concluded the opposite.)
- **11 of 147 runs on `main` failed, 6 of them at the browser tests.** The run's record says only which step failed, not which test, and that is what step 2 would add.
- `deploy` is new and has run 8 times. The first failed because its secrets weren't set, and passed when run again.

Which steps were skipped isn't recorded for the 153 runs of step 1, because cici learned that an hour later.

## Step 2, as built

`.github/workflows/cici.yml` and `cici.json`, in todospace. The job runs on every push, has no secrets, and nothing waits for it.

- **One suite at a time,** because `ci.yml` gives the browser tests the machine to themselves. Side by side they could fail for want of it, and the two would seem to disagree.
- **A test that fails and then passes when run again still fails cici's job.** `ci.yml` runs it once. So the two can differ over a flaky test, and that is a finding, not a mistake of cici's.
- When pushes to `main` come quickly, `ci.yml` leaves out all but the newest, and cici's job runs for each. Only commits that both ran are compared.
- **It costs no extra time per test:** its first run there took 154 s for what took `ci.yml` 116 to 159 s that day.
- **What it found first:** on the first commit on `main`, `ci.yml` passed, and cici's job failed for two tests that then passed twice. One, in `worker/test/limits.test.ts`, writes to disk
  600 times or more, which takes half a second, or six where something else keeps the disk busy, and Vitest allows five. The other, in `e2e/tests/docs.spec.ts`, read an example from the page before the
  page knew that it is in local mode. Both could fail `ci.yml` too, and with it a deployment. Both were reproduced and repaired the same day.
- **By 2027-01-01, 37 commits on `main` had been run by both.** cici passed none whose tests failed in `ci.yml`. It failed four that `ci.yml` passed, each for flaky tests: the two above, and three more.
  One of those looked for a name that a random id can spell. The other two ran out of Vitest's five seconds, and cici's times showed that any of the Worker's tests could: ones that take 0.1 to 0.2 s at the
  median had taken 3 to 5 s. So todospace now sets that limit once, for all of them (`17d3957`, on `main` since 2027-01-01).
- **Since `bab16a1`, later that day, cici runs Vitest and Playwright in each package itself,** instead of a command for each. All tests still run, the ones a push could break first, so the
  report shows whether the others were needed. Tests are named from the top folder now, so their history starts again there.
- **Whether that made cici's step slower can't be told from GitHub's times.** It took 114 to 129 s in the four runs before, and 124 to 185 s in the six after. The same version varies too much from run to run.
  Side by side on one machine, starting most suites twice did cost time, so a full run no longer does that, and [takes 17% less time there](../experiments/2026-12-30-first-batch/README.md).
  todospace has it since `7ca8c1e`. Its first run took 144 s, which says nothing either way.

## cici uses todospace

Since 2027-01-01 it goes both ways. The owner chose that day to keep cici's work list in step with todospace, and to send its findings there.

**The work list.** [TASKS.md](../TASKS.md) is kept in step with the queue `cici` by `todospace sync TASKS.md --queue cici`, with `TASKS.md.sync.json` as the record of what both agreed on.
An agent asks that queue for work, and reports it there with the commit as evidence. Without a sign-in to todospace, work from TASKS.md as before. todospace's AGENTS.md says how, under Conventions.

**The findings.** `cici tell` reports what was found in cici and todospace as tasks, in the queue of each. `"todospace"` in `cici.json` says which repositories, which queue, and what a worker needs to be able to do.

- **One task for a finding, while it is open.** Nothing is sent again until something changes. If cici loses its record of having reported one, todospace still knows it by its key.
- **cici finishes the task** when it no longer finds the problem. A test that was repaired stays on cici's list for two weeks, so a worker usually finishes it first.
- **A missed problem is a question:** a check was added, or no check is worth adding, and why. Whoever answers in todospace has answered cici: the next collection records it as `cici answer` does.
  A question nobody answers stays open there, also when the report no longer lists it.
- **Limits.** If a worker finishes a task and the problem comes back while cici still lists it, no second task is made. And what a worker says of a flaky or slow test stays in todospace.

`cici tell --dry-run` says what would be sent. On your own machine it takes `TODOSPACE_ORG`, and `TODOSPACE_DBA`, the dba profile that `todospace sign-in` made.

### What the owner sets up

Done on 2027-01-01. Without it the collection leaves this step out, and nothing else about it changes. No secret is stored anywhere.

1. Let cici's collection sign in, and nothing else. The policy is for `collect.yml` on `main` of this repository, and for reporting and finishing tasks in two queues. In a checkout of this repository, on a device that may ask for it (`dba:workload:write`):

   ```bash
   dba workload policies add --file docs/todospace-policy.json
   ```

   Approve it at devicebasedauth.org. It prints an id, `wtp_…`.
2. In this repository's Settings, Secrets and variables, Actions, Variables, add `TODOSPACE_POLICY` with that id, and `TODOSPACE_ORG` with `org_01MAR0WE8JT7BSCMB33D6CRAVC`.

To stop it, delete either variable, or the policy. Each new task costs the organization todospace's price for one, and each collection a few calls.

Checked on 2027-01-01 with this repository's evidence and a todospace on one machine: 20 findings became 20 tasks, a second run sent nothing, an answer there came back here, and one given here finished its question there.
**On GitHub since the same day.** The owner approved the policy and both variables are set. The first collection signed in and reported the same 20 findings. They were the 20 tasks that were there already, finished and
cancelled ones too, so none was added. The second brought back the answers to 11 missed problems.
