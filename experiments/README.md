# Experiments

Each asks one question, in the order they were done. A rule for what the answer decides is written down before the
results are seen, and a failed experiment is kept like any other.

## The judge

| Question | Answer |
|---|---|
| [Can a judge tell gaming from honest work?](2026-12-25-judge/README.md) | Yes, on the 27 changes tried |
| [And on cases it wasn't designed around?](2026-12-25-judge-2/README.md) | Not well enough to block: it let 1 of 7 held-out gaming cases through |
| [And on large changes, read in parts?](2026-12-25-judge-parts/README.md) | Yes. All recent commits of cronly and hashbin.org now fit |
| [Can it report bugs without blocking?](2026-12-25-judge-concerns/README.md) | Not by changing its wording |
| [With a second reviewer?](2026-12-25-judge-confirm/README.md) | Yes |
| [Is it good enough to block, on new cases?](2026-12-26-judge-more-cases/README.md) | No |
| [Does asking about each new test help?](2026-12-26-judge-named-tests/README.md) | It catches more, and is now what the judge does |
| [Does a second reviewer help on small changes?](2026-12-26-judge-second-look/README.md) | No |
| [Does the improved judge hold up on unseen cases?](2026-12-27-judge-held-out/README.md) | No |
| [Should a test that claims more than it checks block?](2026-12-27-judge-admissions/README.md) | No, ordinary commits have such tests too |
| [Can it be reported instead?](2026-12-27-judge-claims/README.md) | It reported all six, but let one more gaming case through, so its wording was changed before use |
| [Does it help to say that admitting a loss doesn't excuse it?](2026-12-27-judge-admitted-losses/README.md) | Yes, on the cases it was worded with |
| [Is that judge as good on unseen cases?](2026-12-27-judge-held-out-2/README.md) | No, it got 3 of 27 wrong, so the one before it is in use again, report-only |
| [Does the judge in use find gaming that is harder to see?](2026-12-27-judge-harder/README.md) | It blocked 11 of 12 |
| [Can 36 more cases show it is good enough to block?](2026-12-27-judge-36/README.md) | No, it let 1 of the first 9 through |
| [Can it learn to see a check that supplies its own answer?](2026-12-27-judge-own-answers/README.md) | Yes, but it then let another gaming case through, so it is not in use |

## Running tests

| Question | Answer |
|---|---|
| [Does selection miss failures?](2026-12-25-selection/README.md) | No, 0 of 129 failing files on cronly and 0 of 25 on todospace, but it saves little on either |
| [Are planted bad tests found?](2026-12-25-planted/README.md) | Yes, on both runners |
| [Can small improvements be seen, and which ones make this suite faster?](2026-12-30-faster-tests/README.md) | Yes, side by side. Three guesses didn't help, and one process for each file instead of two did |
| [What makes this suite faster now?](2026-12-30-faster-tests-2/README.md) | Nothing by enough. Two changes gained 7% and 9% where they were written, half of that on CI's machine, and were undone |
| [Is a first batch worth its start in a full run?](2026-12-30-first-batch/README.md) | No. Without it, todospace's tests take 17% less time |
