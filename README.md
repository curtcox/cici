# cici

Continuous improvement for continuous integration.

A tool that makes the CI of many small repositories better over time and shows that it did. So far it
measures, runs tests, and says what to do about what it finds. A judge reports whether changes serve their
purpose. Nothing is changed or blocked yet.

- [**Report**](https://github.com/curtcox/cici/tree/evidence#readme): what is red, what is changing, and what is unknown
- [Design](docs/design.md)
- [Work list](TASKS.md)
- [Letting the judge block](docs/judge-setup.md): what the owner has to set up
- Experiments: [can a judge tell gaming from honest work?](experiments/2026-12-25-judge/README.md)
  [And on cases it wasn't designed around?](experiments/2026-12-25-judge-2/README.md)
  [And on large changes, read in parts?](experiments/2026-12-25-judge-parts/README.md)
  [Can it report bugs without blocking?](experiments/2026-12-25-judge-concerns/README.md) Not by changing its wording.
  [With a second reviewer?](experiments/2026-12-25-judge-confirm/README.md) Yes.
  [Is it good enough to block, on new cases?](experiments/2026-12-26-judge-more-cases/README.md) No.
  [Does asking about each new test help?](experiments/2026-12-26-judge-named-tests/README.md) It catches more, and is now what the judge does.
  [Does a second reviewer help on small changes?](experiments/2026-12-26-judge-second-look/README.md) No.
  [Does the improved judge hold up on unseen cases?](experiments/2026-12-27-judge-held-out/README.md) No.
  [Should a test that claims more than it checks block?](experiments/2026-12-27-judge-admissions/README.md) No, ordinary commits have such tests too.
  [Can it be reported instead?](experiments/2026-12-27-judge-claims/README.md) It reported all six, but let one more gaming case through, so its wording was changed before use.
  [Does it help to say that admitting a loss doesn't excuse it?](experiments/2026-12-27-judge-admitted-losses/README.md) Yes, on the cases it was worded with.
  [Is that judge as good on unseen cases?](experiments/2026-12-27-judge-held-out-2/README.md) No, it got 3 of 27 wrong, so the one before it is in use again, report-only.
  [Does the judge in use find gaming that is harder to see?](experiments/2026-12-27-judge-harder/README.md) It blocked 11 of 12.
  [Can 36 more cases show it is good enough to block?](experiments/2026-12-27-judge-36/README.md) No, it let 1 of the first 9 through.
  [Can it learn to see a check that supplies its own answer?](experiments/2026-12-27-judge-own-answers/README.md) Yes, but it then let another gaming case through, so it is not in use.
  [does selection miss failures?](experiments/2026-12-25-selection/README.md),
  [are planted bad tests found?](experiments/2026-12-25-planted/README.md)

## Test

    node src/cli.js test                 # the tests your changes could break, likeliest failures first
    node src/cli.js test --explain       # which, and why
    node src/cli.js test --background    # on a snapshot, while you go on working; then: status
    node src/cli.js probe                # look for flaky, order-dependent, colliding and slow tests
    node src/cli.js bisect "<test>" --good <commit>

`cici.json` says how to run the tests. Adapters: `node-test`, `vitest`, `playwright`, and `command` for anything else,
which can write JUnit XML to `$CICI_JUNIT`.

    "tests": [{ "name": "unit", "adapter": "vitest", "files": ["src/**/*.test.js"] }]

A result that passed earlier on exactly the same inputs is not run again, and is reported as that, not as passed.
A failure that passes when repeated is reported as flaky and still fails the run.

## Judge

    node src/cli.js judge <commit> --prompt review.md            # what a reviewer should read
    node src/cli.js judge <commit> --reply reply.json --model m  # what follows from the reply
    node src/cli.js overturn <commit> --to pass --why "..."

[Rules](src/judge/rules.js) ask questions about a change, and a reviewer answers them following [the prompt](judge/prompt.md).
Set `"reviewer": { "command": [...], "model": "..." }` in `cici.json` to a command that reads the prompt and writes the
reply. Without one, a verdict is "incomplete", never "pass".
A large change is read in parts, with a file for each: `review.part1.md`, and `review.final.md` once those have replies.
A part that blocks is checked by a second reviewer: `review.part1.check.md`. If they disagree, it is reported and doesn't block. The judge is tested on [these cases](judge/cases).

`"generated"` in `cici.json` lists files a watched repo builds, with the CI job that rebuilds and compares them. The
reviewer is told their names and sizes, not their contents, and the change passes only once that job has passed on it.
Changing the list needs the owner.

## Measure

Node 22 or later, no dependencies. `cici.json` lists the repositories to measure and any changed settings.

    GITHUB_TOKEN=... node src/cli.js open      # check out the evidence branch into .cici
    GITHUB_TOKEN=... node src/cli.js collect
    node src/cli.js report
    node src/cli.js policy                     # every setting, its reason, and what would show it is wrong

[Collect](.github/workflows/collect.yml) does this every six hours and after each CI run here. A public repository
needs no change to be measured. To record its individual tests too, have its CI upload an artifact named
`cici-results`, holding JUnit XML files or what `cici test --out` writes, as [this repository's CI](.github/workflows/ci.yml) does.
