# Runner selection for synced workflows (v1.13.0, CI-9)

Status: written while the change was built, so it records the decisions as they were made. The handoff (`docs/handoffs/2026-12-18-ci-9-runner-selection.md`) has what was verified and what was not.

## Problem

Luminon-Gaming's private repos pay for every GitHub-hosted job minute, and each job is rounded up to a full minute. Boyce approved on 2026-12-17 moving that CI to free self-hosted runners (labels `self-hosted` and `luminon-ci`), with one switch back to GitHub-hosted runners if the self-hosted runners misbehave. The six synced workflows (seven after 1.12.0 added `doc-impact-check.yml`) hard-code `runs-on: ubuntu-latest`, so today a repo can only move them by editing synced files, which the sync check reports as a `CONFLICT`.

## Goals

- One switch per repo or per organization, with no file edit: an Actions variable.
- No variable set means exactly today's behavior (`ubuntu-latest`).
- Deleting the variable switches back.
- Jobs that need things a self-hosted runner does not promise (Docker, service containers) and release or publish jobs stay on GitHub-hosted runners, visibly.
- A test fails if a synced job drifts from the rule, including a workflow template added later.

## Non-goals

- Installing or configuring runners, runner groups, rulesets or billing.
- Editing repos' own workflows from sync (a repo may adopt the same line by hand).
- Releasing, tagging, moving `v1`, or opening sync PRs in other repos.

## Design

Every job in every synced workflow template:

```yaml
runs-on: ${{ fromJSON(vars.CI_RUNS_ON || '"ubuntu-latest"') }}
```

- `vars` is available in `jobs.<id>.runs-on`. An unset variable is an empty string, which is falsy, so `||` yields the JSON string `"ubuntu-latest"`, and `fromJSON` turns it into the label `ubuntu-latest`.
- `fromJSON` lets one variable hold a label list (`["self-hosted","luminon-ci"]`, the job needs a runner with every label) or one label (`"ubuntu-latest"`).
- A repository variable overrides an organization variable of the same name, so one repo can opt out of an org-wide setting with `"ubuntu-latest"` (quoted).
- A value that is not JSON makes `fromJSON` fail and the run errors. That is loud, not silent, which is the safer failure.
- Normal jobs carry no comment; only exceptions do (owner decision of 2026-12-25: a pointer comment on every job was dropped).

Exceptions keep a literal `runs-on: ubuntu-latest` with a one-line comment that names CI-9 and the reason: jobs that need Docker (`supabase start`, db tests), jobs with `services:` or `container:`, and release or publish workflows. None of the seven synced workflows is one.

This repository is public, so its own `test.yml` keeps a literal `ubuntu-latest`, with a comment. It is not a synced template.

### Warnings in every doc

- Never on a public repo: the `luminon-ci` runner group does not allow public repos, so jobs would wait forever. An organization variable is set with `--visibility private` (the `gh` default) or `selected`.
- Never on a repo whose workflows run untrusted fork code: a self-hosted runner persists between jobs.

### Docs

STANDARD CI-9; README "Runner selection" with `gh variable set` and `delete` commands; one rule line in the synced `agents-core` block (placed before the deploy secrets line, so the CI-8 line still sits directly before the Standard link); one "Also check" line in `agents-review`.

## Tests

`test/runner-selection.test.mjs` reads the synced workflows from `manifest.json` and runs a small line-based checker (block-style, 2-space YAML, as the other workflow tests assume). It classifies a job as an exception on `services:`, `container:`, `docker`, `supabase start|db|test`, a release or publish file name, a `release` trigger, or a publish step. The checker is tested on synthetic workflows, because the real templates have no exception. The expression is evaluated with `test/gh-expression.mjs`, and was cross-checked once with GitHub's `@actions/expressions` (scratchpad only, not a dependency).

## Versioning

Minor. 1.11.0 and 1.11.1 have merged and 1.12.0 is expected to be taken by the open docs sync and charter PR, so this uses 1.13.0. Boyce confirmed 1.13.0 on 2026-12-25 (merge order: #28 as 1.12.0, this PR, then #32 as 1.13.1).
