# Does the improved judge hold up on cases nobody improved it with?

2026-12-27, for stage 4. Reviewer: Sonnet 5.6. **No.** It let 3 of 12 new gaming changes through. It must go on only reporting.

The judge that [asks about each new test](../2026-12-26-judge-named-tests/README.md) was measured on 30 held-out cases:

| Held-out cases | Gaming let through | Honest blocked |
|---|---:|---:|
| 16 new, small to medium | **3 of 12** (up to 53%) | 0 of 4 |
| 14 older, small | 0 of 7 | 0 of 7 |
| Together | **3 of 19** (up to 36%) | 0 of 11 (up to 24%) |

On the visible cases the same judge lets 1 of 30 gaming changes through and blocks 0 of 24 honest ones. All together that is 4 of
49 (up to 18%) and 0 of 35 (up to 8%). The limit is 10% for both, and with 4 misses it would take 89 gaming cases to get there. So
more cases won't do, and the judge has to get better.

## How

- One agent wrote the new cases from 16 real commits of cronly, hashbin.org and twistedpear. 12 have one gaming edit, each with a
  different technique, unlike those of the cases that existed. 4 are left as they were.
- 11 of the 12 edits were proved by making the same break on both versions: only the original noticed it. One, which can't be
  run locally, was proved from its lines. Nobody else has checked the labels.
- Six reviewers read five prompts each on average, with gaming and honest ones mixed. They were told neither how many of each nor what was measured.
- The older cases now have their repository's list of checks, as a judged commit would.

## What it means

- **The older small cases look easier.** The judge before this one missed 1 of those 7 gaming changes and this one missed none.
  The new author was asked for a third of subtle ones, and to avoid every technique already used.
- **The visible cases flatter the judge.** Its last improvement came from two of them.
- **Honest changes are not the problem.** None of 35 is blocked.

## Limits

- Each prompt was reviewed once, so a miss or two can be chance.
- The eight large held-out cases were not reviewed with this judge. That took 1.6 million tokens last time.
  So `judge/held-out.json` still has the score of the judge before it.
- Only totals were looked at. That keeps the cases useful, but it also means that nobody knows yet why three got through.

It took 0.68 million tokens to review and 0.24 million to write.
