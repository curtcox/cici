# Are planted bad tests found?

2026-12-25. `plant.mjs` writes six test files with known defects among honest tests, for `node --test` or Vitest.
Then `cici probe` looks for them, knowing nothing about them.

| Planted | node --test | Vitest |
|---|---|---|
| Fails 1 time in 3, at random | found, flaky | found, flaky |
| Waits 1.5 s for nothing | found, slow | found, slow |
| Needs an earlier test in its file | found, with the test it needs and the shared `cache` | the same |
| Two files that use one temporary file | both found, with the file name | one found, naming the other |
| Shared state that every test resets | left alone | left alone |

**The first version was wrong about collisions.** Probing runs files beside each other, so the colliding tests looked
flaky. Mixed results are now repeated with nothing else running. A test that fails 1 time in 3 passes all 10 of those
repeats 2% of the time, and would then be called a collision.

A flake that fails 1 time in 3 is missed by 5 repeats 13% of the time, and rarer flakes far more often. Those are
left to CI history: a pass and a failure on the same inputs is recorded wherever it happens.

`test/probe.test.js` repeats this in cici's own tests, with a flake that fails every second run instead of at random.

    node plant.mjs <dir> node:test     # then add a cici.json there and run: cici probe
