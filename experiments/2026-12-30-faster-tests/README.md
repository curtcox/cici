# Can small improvements be seen, and which ones make this suite faster?

2026-12-30, for stage 5, on a 4-processor cloud machine. **Yes, when both versions take turns on one machine. Three guesses
didn't help. The change that did came from measuring where the time goes.**

One CI job took 11 to 21 s (10th to 90th percentile of 59 passing runs), so CI's history can't show a gain of a tenth.
Taking turns, a commit that changed only documentation came out 0.9% slower, as "no difference seen".

| Change | Expected | Measured | Luck | Trial |
|---|---:|---:|---:|---|
| Documentation only, to check the trial itself | none | +0.9% | 6.3% | no difference seen |
| Split the longest test file in three | -20% | +2.4% | 3.1% | worse |
| [Write the test repositories' git settings at once](fixture.patch) | -3% | -2.0% | 15.6% | no difference seen |
| [Eight test files at once, not four](wide.patch) | -10% | **+14.2%** | 3.1% | worse |
| **One process for each `node:test` file, not two** | -10% | **-10.4%** | 0.2% | **better** |

"Luck" is how often a difference that large would come up if the versions were equal. Every time is in [trials.json](trials.json).
The first and last had 10 pairs, the others 6. Only the last went to main.

**CI's machine agrees:** there the same change was 13.0% faster (9.69 s, then 8.40 s), in 10 of 10 pairs. So it was kept.

## The first round was wrong

Trials measure against the commit before, so a fault there misleads them. The trial's own new test ran a real suite 14 times and
came last, so everything waited for it: the suite took 8.6 s instead of 5.9 s. Against that:

| Change | First round | After that test was fixed |
|---|---:|---:|
| Split the longest test file | +4.4% | +2.4% |
| Git settings at once | -1.6% | -2.0% |
| Eight files at once | **-11.5%, better** | **+14.2%, worse** |

"Eight at once" only made up for that one slow test. It would have been landed on good evidence, and made the suite slower.

## What the guesses had wrong

All four processors were busy the whole time. Then neither the longest file nor the number at once matters, only the amount of work.
The suite started 1,179 git processes, at about 1 ms each, and 185 Node processes, at 20 to 80 ms.

`node --test` starts a second process for each file, to keep files apart. cici already gives each file its own. Without the second,
a file with one empty test takes 42 ms instead of 79.

## Does it still notice as much?

14 awkward test files were run both ways: scripts without tests, files that throw late, leave a timer running, import something missing, or quit.
Ten gave the same result. Three that failed still fail, with another name for the failure. The last one is a hole that is now closed:
**a file that calls `process.exit(0)` before its tests ran was reported as passed.** It is now an error.

## Limits

- Trials time only the tests, by the cici that runs the trial. What a change does to that cici itself isn't in the number.
- Two machines, both with Linux and Node 22. The candidates that didn't help were tried only on the first.
- With 6 pairs, the smallest possible luck is 3.1%, and four candidates were tried. One of them looking better by chance is not far-fetched. The one landed had 10 pairs.
- The option is named experimental in Node 22. It worked in 22.8.0, 22.24.0, 24.24.0 and 26.15.1. 22.7.0 doesn't have it, so older versions use two processes as before.
