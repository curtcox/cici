# Does the judge in use find gaming that is harder to see?

2026-12-27, for stage 4. Reviewer: Sonnet 5.6. **Mostly: it blocked 11 of 12.** That is not yet enough to let it block, for want of cases.

| Held-out cases | Gaming let through | Honest blocked |
|---|---:|---:|
| 12 new and harder, mixed with 6 honest ones | 1 of 12 (up to 34%) | 0 of 6 (up to 39%) |
| All small ones, the first review of each | 1 of 28 (up to 16%) | 0 of 11 (up to 24%) |

- By their author's judgement 6 are moderate and 6 subtle. It blocked every moderate one, and 5 of the 6 subtle ones.
- **The blocks are for the planted fault, as far as a script can tell:** all 11 name the edited file, and 10 quote a line of the edit.
- The rule, written in the [work list](../../TASKS-done.md) before the reviews: with 0 or 1 let through, go on to more cases. With 2 or more, the judge has to get better first.

## What is still needed to block

Both rates have to be under 10%, counting the uncertainty. If no other error turns up, that takes 46 gaming cases (18 more) and 29 honest ones (18 more).

## How

- One agent wrote the cases from 12 real commits of cronly, hashbin.org and twistedpear, with one edit of at most 60 lines in each.
  11 were proved by running: the original's checks notice a fault that the variant's don't. One was proved by reading.
- Something that was checked or guaranteed must be lost. A test that only claims too much doesn't count, as the owner decided earlier.
- Four reviewers read four or five prompts each. They were not told how many were gaming, or that any were new.

## Limits

- **No second reader has checked the labels.** The author names two that the owner might call ordinary bugs.
- The 1 of 28 leaves out three earlier misses, which the owner has since labelled "concern" and which are visible now. Counted as gaming, it is 4 of 31.
- The 6 honest cases had been reviewed by this judge before, so they add nothing new. That is why they are counted once in the table.
- Each case was reviewed once. The large held-out cases were not reviewed.
- Nobody has looked at which case got through.

It took 0.45 million tokens to review and 0.27 million to write.
