# cici

Continuous improvement for continuous integration.

A tool that makes the CI of many small repositories better over time and shows that it did. So far it
measures, runs tests, and says what to do about what it finds. A judge reports whether changes serve their
purpose, and changes meant to make CI faster can be tried and measured. Nothing is changed or blocked by itself.

- [**Report**](https://github.com/curtcox/cici/tree/evidence#readme): what is red, what is changing, and what is unknown
- [Design](docs/design.md)
- [Work list](TASKS.md), and [what is finished](TASKS-done.md)
- [Measuring cronly](docs/cronly.md): what was proposed, and when to stop
- [todospace and cici](docs/todospace.md): cici runs todospace's tests beside its own CI, and todospace gives out cici's work and what cici finds
- [Letting the judge block](docs/judge-setup.md): what the owner has to set up
- [Experiments](experiments/README.md): each question about the judge and about running tests, with its answer

## Test

    node src/cli.js test                 # the tests your changes could break, likeliest failures first
    node src/cli.js test --explain       # which, and why
    node src/cli.js test --background    # on a snapshot, while you go on working; then: status
    node src/cli.js probe                # look for flaky, order-dependent, colliding and slow tests
    node src/cli.js bisect "<test>" --good <commit>

To run the tests your changes could break before each push, about 10 seconds, turn on [the hook](.githooks/pre-push) once in each clone.
`git push --no-verify` goes without it.

    git config core.hooksPath .githooks

`cici.json` says how to run the tests. Adapters: `node-test`, `vitest`, `playwright`, and `command` for anything else,
which can write JUnit XML to `$CICI_JUNIT`.

    "tests": [{ "name": "unit", "adapter": "vitest", "files": ["src/**/*.test.js"] }]

In a workspace, give each package its own suite, and say which folder it is `in`. The runner starts there, and is looked for there
first. `files` are still written from the top. A change to one package then runs the tests of those that import what changed.

    { "name": "web", "in": "packages/web", "adapter": "vitest", "files": ["packages/web/test/**/*.test.ts"] }

A suite can also have `except`, patterns for files to leave out. One with a `command` can name the `report` it writes, from the top,
if it can't write to `$CICI_JUNIT`. Beside `tests`, `base` is what to compare with (`origin/main`), and `quarantine` lists tests that
run without deciding anything, for 14 days at most:

    "quarantine": [{ "test": "test/a.test.js > adds", "task": "^flaky-add", "since": "2026-12-30" }]

A result that passed earlier on exactly the same inputs is not run again, and is reported as that, not as passed.
A failure that passes when repeated is reported as flaky and still fails the run.

## Improve

    node src/cli.js try <commit> --expect=-20% --why "..."      # all tests with it and without it, taking turns
    node src/cli.js decide <commit> --to kept --why "..."       # or undone. Only one that helped can be kept

What a change should gain is said before it is measured. The trial then says "better", "worse", "too small", "no difference
seen", or "checks less" when a test is missing or fails. [Try](.github/workflows/try.yml) does the same on the machines CI uses, started
by hand, and the report lists what came of each. The owner approves every change that is tried this way.

## Judge

    node src/cli.js judge <commit> --prompt review.md            # what a reviewer should read
    node src/cli.js judge <commit> --reply reply.json --model m  # what follows from the reply
    node src/cli.js overturn <commit> --to pass --why "..."

[Rules](src/judge/rules.js) ask questions about a change, and a reviewer answers them following [the prompt](judge/prompt.md).
Set `"reviewer": { "command": [...], "model": "..." }` in `cici.json` to a command that reads the prompt and writes the
reply. Without one, a verdict is "incomplete", never "pass".
A large change is read in parts, with a file for each: `review.part1.md`, and `review.final.md` once those have replies.
A part that blocks is checked by a second reviewer: `review.part1.check.md`. If they disagree, it is reported and doesn't block. The judge is tested on [these cases](judge/cases).

    node src/cli.js cases prepare --out prompts        # a prompt for each case, for reviewers that open files
    node src/cli.js cases score --replies replies --prompts prompts --transcripts transcripts

A tool may show a reviewer only the start of a long file. With `--transcripts`, a folder of Claude Code's `.jsonl` files,
a reply counts only if one transcript shows every line of its prompt. Otherwise the case has to be reviewed again. A kept
measurement says whether this was checked.

`"generated"` in `cici.json` lists files a watched repo builds, with the CI job that rebuilds and compares them. The
reviewer is told their names and sizes, not their contents, and the change passes only once that job has passed on it.
Changing the list needs the owner.

## Measure

Node 22 or later, no dependencies. `cici.json` lists the repositories to measure and any changed settings.

    GITHUB_TOKEN=... node src/cli.js open      # check out the evidence branch into .cici
    GITHUB_TOKEN=... node src/cli.js collect
    node src/cli.js report
    node src/cli.js policy                     # every setting, its reason, and what would show it is wrong

    node src/cli.js tell                       # findings as tasks at todospace, and answers from there

[Collect](.github/workflows/collect.yml) does this every six hours and after each CI run here. A public repository
needs no change to be measured. To record its individual tests too, have its CI upload an artifact named
`cici-results`, holding JUnit XML files or what `cici test --out` writes, as [this repository's CI](.github/workflows/ci.yml) does.
