# Does selection leave out tests that would have failed?

2026-12-25, on a scratch copy of [cronly](https://github.com/curtcox/cronly): 126 Vitest files, 1,432 tests.
`misses.mjs` breaks one line of one source file, runs every test, and compares the files that fail with the ones
cici would have selected. Two runs of 15 faults, with seeds 11 and 22. `node score.mjs` prints the numbers.

| | |
|---|---|
| Faults | 30, in 29 files. The tests noticed 24 |
| Failing test files | 129 |
| **Left out by selection** | **0** |
| Left out if tests with unknown inputs were not always added | 1 |
| Test files selected, median | **89 of 126** |
| Place of the first failing file, median | 3rd. Worst: 24th |

**It is safe so far, and saves little here.** With 0 misses in 24 noticed faults, the true rate could still be about
1 in 8 (95% confidence), which is why full runs go on checking. cronly's modules import each other so freely that most
tests reach most code. Independence of the *code* limits selection more than anything in the selector.

**The rule for unknown inputs earns its cost.** It adds 17 files at the median and prevented 1 miss.

**Order matters more than selection.** 18 of 24 faults show in the first 10 files.

Not covered: changed configuration, deleted files and changes to several files (unit tests cover the first two), and
any repository but cronly. Six faults went unnoticed by every test, which says something about cronly's tests and
nothing about selection.

## On a workspace

2026-12-30, on scratch copies of [todospace](https://github.com/curtcox/todospace), a pnpm workspace: 116 Vitest files in 6 packages, without its browser and Python tests.
One line broken at a time, in `cli`, `scripts` and `worker`, then the same comparison. Faults in `spec` weren't tried, because nearly everything uses it and so nearly everything is chosen.

| | |
|---|---|
| Faults | 12, in 11 files. The tests noticed 8 |
| Failing test files | 25, one of them flaky |
| **Left out by selection** | **0** |
| Test files selected | 86 to 89 of 116 |
| Place of the first failing file | 1st to 25th, 2nd in the middle |

**No miss here either, on few faults.** With 0 in 8 the true rate could still be about 1 in 3, and with 0 in 32 on both repositories about 1 in 11.

**It would save little today.** Replayed over todospace's last 80 commits, the chosen tests are 94% of the test time on average, and 13 commits choose everything. 64% of
the time is tests that really use something that changed, mostly `spec`, and 16% is tests with unknown inputs.
