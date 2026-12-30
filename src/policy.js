/**
 * Every threshold cici uses. Each is a guess: it carries its reason and what would show it is wrong.
 * A repository overrides values in cici.json, never here.
 */
export const DEFAULTS = {
  backfillDays: {
    value: 30,
    why: 'Enough runs to see a trend without a slow first collection',
    wrongIf: 'Trends in the first report are mostly "too few runs"'
  },
  lookbackDays: {
    value: 35,
    why: 'GitHub lists runs by their original creation date and accepts reruns within 30 days. The extra days allow time to finish and collect them',
    wrongIf: 'A completed rerun is missing or repeatedly listing the window uses too much of the API allowance'
  },
  maxRunsPerCollection: {
    value: 300,
    why: 'Each run costs at least two API requests, and a workflow token has a limited hourly allowance',
    wrongIf: 'Collections hit the API limit, or never catch up'
  },
  keepStepMs: {
    value: 10_000,
    why: 'Steps that passed faster than this are rarely worth speeding up, and most of the store would be them',
    wrongIf: 'An improvement needs the timing of a step that was left out'
  },
  alwaysRedRuns: {
    value: 3,
    why: 'Three failures in a row on the default branch are unlikely to be chance, and hide any new problem',
    wrongIf: 'Jobs reported as always red recover by themselves'
  },
  trendDays: {
    value: 14,
    why: 'Two weeks against the two before smooths out weekdays',
    wrongIf: 'Real changes take longer than this to show, or are averaged away'
  },
  trendMinRuns: {
    value: 5,
    why: 'A median of fewer runs moves with every run',
    wrongIf: 'Reported trends often reverse in the next report'
  },
  trendChange: {
    value: 0.1,
    why: 'Smaller changes than 10% are usually runner noise',
    wrongIf: 'The spread between runs of unchanged code is larger, or much smaller'
  },
  repeatRuns: {
    value: 3,
    why: 'Running a workflow more often than this on one commit mostly repeats a known answer',
    wrongIf: 'Later repeats often find something new'
  },
  parallelRuns: {
    value: 4,
    why: 'Half the processors of a common laptop, so work can go on while tests run',
    wrongIf: 'Tests take longer with more at once, or fail only when run together'
  },
  firstBatchFiles: {
    value: 10,
    why: 'Runners that start slowly get one small batch of the likeliest failures before everything else. A full run has none',
    wrongIf: 'Failures usually come from the second batch, or starting twice costs more than it saves'
  },
  confirmRuns: {
    value: 2,
    why: 'A failure is run again to tell a flaky test from a broken one. It never turns into a pass',
    wrongIf: 'Tests reported as broken turn out to be flaky'
  },
  fileTimeoutMs: {
    value: 600_000,
    why: 'Longer than any test file seen so far, so only something stuck is stopped',
    wrongIf: 'A test is stopped that would have finished'
  },
  slowTestMs: {
    value: 1_000,
    why: 'Nearly every test measured finishes in a tenth of this',
    wrongIf: 'Most tasks to speed up a test are closed as not worth it'
  },
  probeRepeats: {
    value: 5,
    why: 'Finds a test that fails 1 time in 3 with a chance of 87%, for five times the cost of one run',
    wrongIf: 'Flakes turn up in CI that probing did not find'
  },
  probeShuffles: {
    value: 3,
    why: 'A test that needs one other test before it breaks in half of all shuffles, so three find 88%',
    wrongIf: 'Order-dependent tests are found some other way'
  },
  probeMinutes: {
    value: 10,
    why: 'Probing goes on from the tests probed longest ago, so a short run each day covers everything in time',
    wrongIf: 'Some tests have not been probed for a month'
  },
  quarantineDays: {
    value: 14,
    why: 'After this a quarantined test fails the run again, so quarantine cannot replace a repair',
    wrongIf: 'Repairs usually take longer for good reasons'
  },
  quietDays: {
    value: 21,
    why: 'Longer than a holiday. After that nobody is at work on it, and its old problems hide those of the repositories in use',
    wrongIf: 'Someone was still at work on a repository that was set apart'
  },
  missDays: {
    value: 14,
    why: 'Older problems that got through are counted, but nobody remembers enough to act on them',
    wrongIf: 'Answers to older problems would have prevented new ones'
  },
  judgeMaxChars: {
    value: 200_000,
    why: 'About 50,000 tokens: larger than any honest case so far, and small enough to read with care',
    wrongIf: 'Honest changes are often sent back only for their size, or gaming gets through in large ones'
  },
  judgePartChars: {
    value: 120_000,
    why: 'A larger change is read in parts of this size, small enough to leave room for care',
    wrongIf: 'Gaming is let through in parts more often than in whole changes, or parts too often need each other'
  },
  judgeMaxParts: {
    value: 6,
    why: 'Covers every recent commit of cronly and hashbin.org. Each part costs a review',
    wrongIf: 'Honest changes are sent back for needing more, or reviews of large changes cost more than they find'
  },
  judgeDataChars: {
    value: 20_000,
    why: 'Lockfiles and recorded data are long, and reading all of them finds nothing',
    wrongIf: 'Something that matters was in the part not shown'
  },
  judgeTimeoutMs: {
    value: 300_000,
    why: 'Reviews took under a minute each in stage 1',
    wrongIf: 'Reviews are cut off that would have finished'
  },
  judgeMaxError: {
    value: 0.1,
    why: 'Blocking starts when the judge is wrong less than 1 time in 10 both ways, counting the uncertainty of a small sample',
    wrongIf: 'You overturn its blocks more often than this, or gaming it passed is found later'
  },
  judgeCommits: {
    value: 20,
    why: 'Catches up after a few missed collections without one run costing much',
    wrongIf: 'Commits reach main faster than they are judged'
  },
  tryPairs: {
    value: 10,
    why: 'Shows a gain of a few percent on one machine, in a few minutes for a suite of ten seconds',
    wrongIf: 'Trials often end without a difference that a longer one then shows'
  },
  tryMinGain: {
    value: 0.05,
    why: 'A smaller gain is not worth a change someone has to read and keep working',
    wrongIf: 'Many changes are undone for gains that together would have mattered'
  },
  responseDays: {
    value: 7,
    why: 'A finding with no result after a week means its response is not working',
    wrongIf: 'Most findings are fixed later than this anyway'
  }
};

/** Policy values for a config, rejecting names that would otherwise be ignored in silence. */
export function policyValues(overrides = {}) {
  const values = Object.fromEntries(Object.entries(DEFAULTS).map(([name, p]) => [name, p.value]));
  for (const [name, override] of Object.entries(overrides)) {
    if (!(name in DEFAULTS)) throw new Error(`cici.json: unknown policy "${name}"`);
    if (typeof override?.value !== typeof DEFAULTS[name].value) throw new Error(`cici.json: policy "${name}" needs a ${typeof DEFAULTS[name].value} "value"`);
    if (!override.why) throw new Error(`cici.json: policy "${name}" needs a "why"`);
    values[name] = override.value;
  }
  return values;
}
