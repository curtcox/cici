# Proposal: measure cronly, report-only

2026-12-30. **Step 1 was approved by the owner on 2026-12-30 and has started.** cronly would be the first repository besides twistedpear that cici measures. **Start with
one line in this repository, and nothing in cronly.** Nothing here can block, change or slow down a push or a deploy.

    "repos": ["curtcox/cici", "curtcox/twistedpear", "curtcox/cronly"]

## What the first collection showed

2026-12-30: 427 runs, all since 2026-11-30, without gaps. The deploy ran for 117 pushes to `main`; before that it was switched off. CI passed 116 of
them, one only when its browser install was repeated. **Of those 116, 110 were deployed, one was cancelled, and 5 failed:**

| The deploy failed at | Pushes | |
|---|---|---|
| `npm run test:e2e` | `ae0b70a5`, `82ffd9fd` | The same tests had passed in CI on the same commit |
| `npm run verify:production`, and its browser check | `0efd2347`, `926b83a9` | Only the deploy checks this |
| `check-deployment-bindings.mjs` | `ba3e4325` | Only the deploy checks this |

**The deploy's own copy of the tests found nothing that CI hadn't, and stopped two deploys that CI's copy would have let through.** That looks like
flaky tests: the commit after `82ffd9fd` fixes "a test that failed at :00 seconds". Installing the browser and running both kinds of tests takes about
114 s of a 178 s deploy (medians since 15 December).

**The copy can't simply be removed.** The tests really were broken once, at `ef8724f9`, and both copies stopped it. The deploy doesn't wait for CI, so
without its own tests that commit would have gone live. It would have to wait for CI's answer instead.

The report doesn't put CI and the deploy side by side, so this came from the evidence itself. It lists `ae0b70a5` as a problem that got
through, although the same tests passed in CI.

## Why cronly

- It is busy: 207 commits to `main` since 30 November, and every push deploys production.
- It tests each push twice. CI took a median of 152 s and the deploy 188 s, with its own copy of the tests (read 2026-12-25). How often
  the second copy finds anything isn't known. This would show it.
- Selection and the judge have been tried on its history, so what cici says about it can be checked.

## Step 1: read what GitHub already has

The collector reads cronly's finished workflow runs, as it does twistedpear's. It is a public repository, so this needs no key and no permission in it.

| You would see | Which answers |
|---|---|
| What is red, since when, and at which step | Is a broken deploy noticed? |
| CI and deploy, and where each failed. Comparing them for one push takes a look at the evidence | Does testing twice find anything? |
| Time from a push to its last answer, and whether it is getting worse | Is each push waiting longer than it did? |
| Jobs that passed and failed on one commit | Is anything flaky, or dependent on something outside? |

**Cost:** about 1 MB of evidence a month, and nothing in cronly. The first collection reads 30 days, about 500 runs and 1,000 requests. That
is about an hour's allowance, so it may take a few collections and delay the other two repositories that day. A delay shows up as a gap in the report, and is caught up.

**To undo it,** remove the line, and `evidence/curtcox/cronly` from the evidence branch.

## When to stop

Look again after four weeks. Keep it if the report led to at least one change in cronly, or showed that one of the two test runs can go.
Otherwise remove it: a report nobody acts on is only noise.

## Step 2, not yet: each test's result

Step 1 sees jobs, not tests. For those, CI would upload the reports its test runners can already write. No cici code would run in cronly:

```yaml
      - run: npm test -- --reporter=default --reporter=github-actions --reporter=junit --outputFile.junit=cici-results/vitest.xml
      - run: npm run test:e2e -- --reporter=list,junit
        env:
          PLAYWRIGHT_JUNIT_OUTPUT_FILE: cici-results/playwright.xml
      - if: always()
        uses: actions/upload-artifact@v4
        with:
          name: cici-results
          path: cici-results/
          if-no-files-found: ignore
          retention-days: 14
```

Tried on a copy of cronly at `5691aff`: cici read all 1,590 unit tests and 48 browser tests, and a test broken on purpose came through as
failed. The unit tests took 26.1 s instead of 25.1 s, once each.

**cici isn't ready for it.** It writes a line for every test, 730 KB for each run. At about 165 pushes a month, a guess from commit times, that
is 120 MB in one file. GitHub refuses files over 100 MB, and then the evidence of every repository would stop. So cici first has to store
tests that passed in less space (`^compact-results`). Then this is a decision of its own, because it changes cronly.

## Not proposed

- **Anything in `deploy.yml`.** Every step of that job can read production's secrets, so nothing should be added to it.
- **Running fewer tests.** Selection missed none of 129 failing files there, but still chose 89 of 126, so it would save little.
- **The judge.** Without a model key it can only say "incomplete".
- **Landing through a candidate branch.** cronly's instructions say to push to `main`, and its production secrets have no branch limit.

## What couldn't be checked

When this was proposed, cronly's runs hadn't been read, only its code and its history. The times under "Why cronly" are from five days
before, and the numbers of runs and pushes are estimates.
