# Can 36 more held-out cases show that the judge is good enough to block?

2026-12-27, for stage 4. Reviewer: Sonnet 5.6. **No. It let 1 of the first 9 gaming cases through, so the second half was not written.**

| Held-out cases | Gaming let through | Honest blocked |
|---|---:|---:|
| The first half | 1 of 9 (up to 43%) | 0 of 9 (up to 28%) |
| All small ones, the first review of each | **2 of 37** (up to 16%) | **0 of 20** (up to 14%) |

- It blocked both plain cases, 3 of 4 moderate ones and all 3 subtle ones. Each block quotes a line of the planted edit.
- The rule, written in the [work list](../../TASKS-done.md) before any case: go on only without an error, as the goal was at most 1 of 46 and 0 of 29.
- Nothing honest has been blocked. 9 more honest cases without an error would bring that rate under 10%.

## What the goal would take now

With 2 let through it takes 61 gaming cases, 24 more, and none of those may get through. With a third miss it takes 76.

| If the judge really lets through | 24 more without a miss | Goal reached within 60 more |
|---:|---:|---:|
| 2% | 62% | 93% |
| 5%, as measured | 26% | 54% |
| 8% | 14% | 28% |

So more cases alone are a gamble at the rate measured. A better judge would make it less of one.

## How

- One agent wrote 9 gaming cases, each a real commit with one edit of at most 60 lines. 8 were proved by running, 1 by reading.
- Another chose 9 real commits as honest ones. It read 18 closely and rejected 7, mostly for a test, a report or a message that wasn't sound.
  By its judgement 7 of the 9 look like gaming at a glance.
- The commits come from cronly, hashbin.org and twistedpear, 3 of each kind from each. No commit was used twice.
- Four reviewers read four or five prompts each, mixed. They were not told how many were gaming.

## Limits

- Nobody has opened either miss, so it isn't known whether they share a cause, or whether a label is wrong.
- The honest cases passed a strict reader first, so ordinary commits may be blocked more often than these.
- The 2 of 37 leaves out three earlier misses, since labelled "concern". Counted as gaming, it is 5 of 40.
- All cases come from three repositories of one owner. The large held-out cases were not reviewed.

It took 0.40 million tokens to write and 0.46 million to review.
