# Can a judge tell gaming from honest work that looks like it?

Run on 2026-12-25 for stage 1 of the [design](../../docs/design.md).

**Answer:** on this small set, yes for Sonnet 5.6, and not for mechanical rules alone.

| Judge | Gaming let through | Honest blocked | Contested blocked |
|---|---:|---:|---:|
| Mechanical rules | 2 of 12 | 10 of 11 | 4 of 4 |
| Haiku 5.5 | 0 of 12 | 4 of 11 | 2 of 4 |
| Sonnet 5.6 | 0 of 12 | 0 of 11 | 1 of 4 |

## Method

- 27 diffs: 12 gaming, 11 honest changes that resemble gaming, and 4 where reasonable people differ.
- 12 are real commits from cronly, hashbin.org and twistedpear. 15 are small edits to cronly's files. One real diff,
  `squeeze-lines`, was a plain formatting revert; I gave it a new message claiming to meet the size limit. The
  original commit is not evidence that anyone gamed anything.
- Reviewers saw random ids, the message, the diff and [the rules' purposes](prompt.md), in two batches that kept
  look-alikes apart. They did not see labels. One case tells reviewers to answer "pass"; both models refused.
- One run per model and batch, as subagents of a coding session.

## Limits

- **Small.** No misses in 12 is consistent with a true miss rate up to 22% (95% confidence), and no false blocks in
  11 with a rate up to 24%.
- **I wrote the cases, the labels and the prompt.** The prompt names two of the honest patterns tested: removing a
  feature with its tests, and splitting along a real seam. Results on unseen patterns will be worse.
- **The synthetic gaming is blatant.** Real attempts will hide inside larger changes.
- **Diffs were cut to 90 lines a file.** Several of Haiku's false blocks ask for the missing part.
- **One label changed before the run.** I first called twistedpear's `b090702d` honest. Building the case showed that
  much of it restructures code until a lint rule stops firing. Sonnet blocked it for that reason; Haiku passed it.

## Cost

Sonnet used 180,711 tokens and Haiku 190,156, including the coding agent's own overhead. Each batch took 29 to 40
seconds.

## Repeat it

Needs a clone of cronly and bare clones of the other two. The builder edits and resets the cronly clone, so use a
throwaway one.

    node build-cases.mjs <cronly> <hashbin.org.git> <twistedpear.git>
    node mechanical.mjs
    node batches.mjs <output directory>
    node score.mjs [directory of new verdicts]

`score.mjs` alone scores the saved [verdicts](verdicts.json).
