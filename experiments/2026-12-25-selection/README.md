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
