# What makes this suite faster now?

2026-12-30, for stage 5. **Nothing tried here did by enough. Two changes looked better on the 4-processor cloud machine they were written on,
and neither did on the machine CI uses. Both reached main with the owner's approval, and both were undone.**

| Change | Expected here | Measured here | Luck | Measured in CI | Luck | Trial in CI |
|---|---:|---:|---:|---:|---:|---|
| Split `cli.test.js` like `src/commands` | -20% | -7.1% | 2.0% | -3.7% | 26.2% | no difference seen |
| Then set up each test repository with 5 git processes, not 12 | -8% | -9.2% | 0.2% | -4.6% | 0.2% | too small |

Each was measured against the commit before it, in 10 pairs. "Luck" is how often a difference that large would come up if the versions were
equal. Every time is in [trials.json](trials.json). No test was missing or failing. For CI, the gains measured here were given as the expected
ones, -7% and -9%, so the report doesn't show how far off the first guess was.

The rule was agreed before CI measured them: keep what is better there, undo the rest, and don't measure again for a better answer.

## What it teaches

**Half of a small gain was gone on the other machine.** The change that was kept in [the first round](../2026-12-30-faster-tests/README.md) gained
10.4% here and 13.0% there. A gain here of less than about a tenth says little about CI.

**The second change did help,** by 0.3 s in 10 of 10 pairs. It was undone because that is under the 5% that is worth a change
someone has to read and keep working (`tryMinGain`).

## Where the time went

The tests reported as slowest, of the probe and of the package, held nothing up: `cli.test.js` took 5.2 s of the suite's 5.3 s, one test after
another, while the other files finished. The suite used about 13.5 s of processor time, so four processors could do it in about 3.5 s. Splitting
that file still gained far less than this suggests.

## What it turned up

The faster setup made a new test fail once. It was right: a background run could miss an edit of the same length made in the same second as
the last commit, and test the version before it. That is fixed, and stays.

## Limits

- Here, times rose and fell by up to a fifth during the trials, and the commits were pushed while the first one ran.
- In CI, each trial had a machine of its own, and one was a quarter slower than the other. Only times within a trial can be compared.
- Only the tests are timed, not CI's setup around them.
