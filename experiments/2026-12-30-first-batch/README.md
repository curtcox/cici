# Is a first batch worth its start in a full run?

2026-12-30, after todospace's cici job became slower. **No. Without it, all of todospace's tests take 16.6% less time, so a full run has none now.**

A runner that starts slowly gets the 10 likeliest files first and then the rest, so a failure shows early. Each suite with more than 10 files
therefore starts its runner twice. Five of todospace's do. Someone who asks for the full answer waits for all of it anyway.

| | Before | After |
|---|---:|---:|
| Median of 6 | 156.5 s | 133.8 s |
| Range | 155.2 to 168.0 s | 124.5 to 135.7 s |

Every pair agreed. If it made no difference, one this large would come up 3.1% of the time. All 1,187 tests ran every time, and none failed. The times are in [trial.json](trial.json).

The rule was written down first: expect -15%, keep it only if the trial says "better", and don't measure again for a better answer.

**How it was measured.** `tryChange` as in `cici try`, but what it timed was todospace's whole test run (`test --full --fresh`, at `4c41e5b`), once with each version of cici.
cici's own tests can't show it, because `node --test` gives each file a process of its own.

## Limits

- One repository, on a 4-processor cloud machine and not on CI's.
- On GitHub the gain isn't visible: todospace's first run with it took 144 s, and the six before it, with the older cici, 124 to 185 s.
- That push chose 103 files and left out 30. A suite with some of each still starts twice, first for the chosen ones.
- A failure in a full run shows later than before. How much later wasn't measured.
