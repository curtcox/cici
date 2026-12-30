# What makes this suite faster now?

2026-12-30, for stage 5, on a 4-processor cloud machine. **Splitting the command tests, and starting fewer git processes. Each was
measured against the commit before it, in 10 pairs. Neither has been tried on the machine CI uses yet.**

| Change | Expected | Measured | Luck | Trial |
|---|---:|---:|---:|---|
| Split `cli.test.js` like `src/commands` | -20% | -7.1% | 2.0% | better |
| Then set up each test repository with 5 git processes, not 12 | -8% | -9.2% | 0.2% | better |

"Luck" is how often a difference that large would come up if the versions were equal. Every time is in [trials.json](trials.json).
No test is missing or failing in either.

## Where the time went

The tests reported as slowest, of the probe and of the package, held nothing up: `cli.test.js` took 5.2 s of the suite's 5.3 s, one test after
another, while the other files finished. The suite used about 13.5 s of processor time, so four processors could do it in about 3.5 s.

[The first round](../2026-12-30-faster-tests/README.md) also tried splitting that file, and it came out 2.4% slower. All four processors were
busy then. The gain expected here was still much too high.

Fewer git processes helped more than in the first round (-2.0%, no difference seen), which saved only the 3 that write settings. This also
leaves out the upkeep git starts after every commit, and looks up a commit's name only for tests that use it.

## What it turned up

The faster setup made a new test fail once. It was right: a background run could miss an edit of the same length made in the same second as
the last commit, and test the version before it. That was fixed on main first, so both trials include the fix.

## Limits

- One machine, whose times rose and fell by up to a fifth during the trials. Taking turns evens that out, but the split's gain is the less certain one.
- The commits were pushed while the first trial ran, which may have disturbed one pair.
- Only the tests are timed, not CI's setup around them.
