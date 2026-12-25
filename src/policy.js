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
    value: 3,
    why: 'Runs are found by when they started, so this must exceed the longest run plus any missed collections',
    wrongIf: 'A run older than this is found by hand and is missing from the store'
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
