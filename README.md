# cici

Continuous improvement for continuous integration.

A tool that makes the CI of many small repositories better over time and shows that it did. So far it
measures, runs tests, and says what to do about what it finds. It does not change or block anything yet.

- [**Report**](https://github.com/curtcox/cici/tree/evidence#readme): what is red, what is changing, and what is unknown
- [Design](docs/design.md)
- [Work list](TASKS.md)
- Experiments: [can a judge tell gaming from honest work?](experiments/2026-12-25-judge/README.md),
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

## Measure

Node 22 or later, no dependencies. `cici.json` lists the repositories to measure and any changed settings.

    GITHUB_TOKEN=... node src/cli.js open      # check out the evidence branch into .cici
    GITHUB_TOKEN=... node src/cli.js collect
    node src/cli.js report
    node src/cli.js policy                     # every setting, its reason, and what would show it is wrong

[Collect](.github/workflows/collect.yml) does this every six hours and after each CI run here. A public repository
needs no change to be measured. To record its individual tests too, have its CI upload an artifact named
`cici-results`, holding JUnit XML files or what `cici test --out` writes, as [this repository's CI](.github/workflows/ci.yml) does.
