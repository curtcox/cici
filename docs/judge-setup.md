# Letting the judge block

The judge only reports today. These steps need the owner. **Do step 1 alone to get AI reviews in CI; do 2 to 4 only
when the measured errors justify blocking** (`cici cases score` says so). Read from GitHub's documentation on 2026-12-25
and not yet tried.

## 1. A model key, so CI can review the purpose of a change

1. Create an API key used for nothing else, with a monthly spending limit.
2. In this repository: Settings, Environments, New environment, `judge`. Under "Deployment branches and tags" choose
   selected branches and add only `main`.
3. Add the key to that environment as the secret `ANTHROPIC_API_KEY`. Not to the repository: then any branch could read it.

Then ask an agent to add the reviewer command to the workflow. The judge's step gets this key and no GitHub token.

## 2. An account for agents

Today agents use the owner's login, which can switch any rule off.

1. Create a second GitHub account by hand. GitHub's terms allow one machine account for each person.
2. Add it as a collaborator on this repository. On a personal repository that means it can push, and not change settings.
3. Sign in to it with `gh auth login` wherever agents run, and sign the owner's account out there.

## 3. The judge's GitHub App

Settings, Developer settings, GitHub Apps, New GitHub App. No webhook. Repository permissions, and nothing else:

| Permission | Why |
|---|---|
| Contents: read and write | Moves `main` to a commit that passed |
| Checks: read and write | Posts the verdict |
| Actions: read | Reads CI results |
| Metadata: read | Always included |

Install it on this repository only. Put its private key in the `judge` environment as `JUDGE_APP_KEY`, and delete the
downloaded file.

Without "Workflows", GitHub refuses to let the App land a change to `.github/workflows/`. That is intended for now: the
owner lands those.

## 4. The rule that blocks

Only after the App has posted its check once, because GitHub offers only Apps that have done so:

1. Settings, Rules, Rulesets, New branch ruleset, for the default branch, enforcement "Active".
2. Restrict updates, restrict deletions, block force pushes.
3. Require the status check `cici judge`, with the App as its expected source.
4. Bypass list: the App, and the owner's role for emergencies. cici records commits that arrive without a verdict.

**To undo it,** disable the ruleset. Everything else then has no effect.
