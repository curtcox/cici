# cici

Continuous improvement for continuous integration.

A tool that makes the CI of many small repositories better over time and shows that it did. So far it measures:
it does not change or block anything yet.

- [**Report**](https://github.com/curtcox/cici/tree/evidence#readme): what is red, what is changing, and what is unknown
- [Design](docs/design.md)
- [Work list](TASKS.md)
- [Can a judge tell gaming from honest work?](experiments/2026-12-25-judge/README.md)

## Use

Node 22 or later, no dependencies. `cici.json` lists the repositories to measure and any changed settings.

    GITHUB_TOKEN=... node src/cli.js open      # check out the evidence branch into .cici
    GITHUB_TOKEN=... node src/cli.js collect
    node src/cli.js report
    node src/cli.js policy                     # every setting, its reason, and what would show it is wrong

[Collect](.github/workflows/collect.yml) does this every six hours and after each CI run here. A public repository
needs no change to be measured. To record its individual tests too, have its CI upload JUnit XML files as an
artifact named `cici-results`, as [this repository's CI](.github/workflows/ci.yml) does.
