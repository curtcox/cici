# Proposal: measure cronly, report-only

2026-12-30. **Step 1 was approved by the owner on 2026-12-30 and has started.** cronly would be the first repository besides twistedpear that cici measures. **Start with
one line in this repository, and nothing in cronly.** Nothing here can block, change or slow down a push or a deploy.

    "repos": ["curtcox/cici", "curtcox/twistedpear", "curtcox/cronly"]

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
| CI and deploy, each time one failed and the other didn't | Does testing twice find anything? |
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

cronly's runs weren't read for this, only its code and its history. The times above are five days old, and the numbers of runs and pushes are
estimates. The first collection replaces them.
