# Handoff: runner selection for synced workflows (v1.13.0, CI-9)

Branch `feat/ci-9-runner-selection`, PR https://github.com/boycepoleonjr/conventions/pull/31 into `main` (base v1.10.0, `786e80e`), opened ready for review. The PR is the source of truth for status. Not tagged; `v1` has not moved; no sync PRs opened in other repos.

## State

Done and verified locally. Waiting on CI, then on Boyce's review and the decisions below.

- The seven synced workflow templates (including `doc-impact-check.yml`, merged from 1.12.0): the one job in each has `runs-on: ${{ fromJSON(vars.CI_RUNS_ON || '"ubuntu-latest"') }}`, with no comment (only exception jobs get one; owner decision of 2026-12-25). Nothing else in them changed.
- `.github/workflows/test.yml` (this repo, public): a one-line comment above its literal `ubuntu-latest` saying why it never uses `CI_RUNS_ON`.
- Docs: STANDARD CI-9, README "Runner selection", `templates/AGENTS.md` (one `agents-core` rule line, one `agents-review` line), CHANGELOG 1.13.0, `VERSION` 1.13.0, spec `docs/specs/2026-12-18-ci-9-runner-selection.md`.
- Tests: new `test/runner-selection.test.mjs`; pinned `runs-on` assertions updated in `test/ai-attribution-check.test.mjs`, `test/ai-attribution-scrub.test.mjs`, `test/ai-attribution-scrub-gate.test.mjs` and `test/sync-check-workflow.test.mjs`.

## Checked

- `node --test test/*.test.mjs`: 312 pass, 0 fail, on Node 22 and Node 20 after merging 1.12.0 (277 after 1.11.1, 289 before it).
- After merging 1.12.0: the CI Prettier step from `test.yml` passes, and `actionlint` 1.7.7 is clean on all seven rendered workflows. The Docker check in `test/runner-selection.test.mjs` was narrowed to Docker commands and `docker/` actions, because the rendered `doc-impact-check.yml` lists `docker-compose.yml` as a file name and was misread as a Docker job.
- `actionlint` 1.7.7 on the rendered workflows of a synced temp repo: exit 0. The CI Prettier step on the same repo: clean. `sync --check`: 0 to write, 0 conflicts.
- Upgrade from v1.10.0: a temp repo synced with `origin/main`, with a Dependabot-style `actions/checkout` bump, then synced with this branch: `UPDATE` of `AGENTS.md`, the six workflows and the usual headers, 0 conflicts, the bumped ref kept, a second `--check` clean.
- GitHub's `@actions/expressions` 0.3.62 (scratchpad only): no variable and an empty variable give `ubuntu-latest`; `["self-hosted","luminon-ci"]` gives that list; `"ubuntu-latest"` gives `ubuntu-latest`; bare `self-hosted` is a JSON error. The in-repo evaluator agrees.
- Mutations that fail the new tests: a template back on a literal `ubuntu-latest`, a different default label, a `services:` job left on the expression, the AGENTS line removed, the README fork warning removed.

## Not checked

- No live run on a self-hosted runner. First live proof: set `CI_RUNS_ON` on one private Luminon-Gaming repo after its sync merges and watch one run of each synced workflow pick up a `luminon-ci` runner, then delete the variable and watch the next run go back to `ubuntu-latest`.
- Whether the runners have `bash`, `git`, `jq` and `gh` on the `PATH` and are v2.327.1 or later (README lists both as prerequisites).

## Decisions (Boyce, 2026-12-25, on the PR)

1. Version 1.13.0 confirmed. Merge order: #28 as 1.12.0, then this PR, then #32 as 1.13.1.
2. This PR merges second, so after `main` has #28 it gives #28's `doc-impact-check.yml` the same `runs-on` expression.
3. This repo's own `test.yml` stays on a literal `ubuntu-latest`.
4. Pointer comments only on exception jobs: the per-job pointer comments on normal jobs are dropped (done), and `test/runner-selection.test.mjs` now fails on a CI-9 comment above a normal job's `runs-on`.
5. CI-9 stays optional ("may") for repo-owned workflows.

## What's left

1. Done on 2026-12-25: `main` with 1.12.0 merged in (normal merge commit), `VERSION` 1.13.0 with the 1.13.0 entry above 1.12.0, and `templates/doc-impact-check.yml` on the `runs-on` expression with no comment, like the other normal jobs.
2. Merge order from here: this PR as 1.13.0, then #32 as 1.13.1.
3. After merge and release (not part of this task): tag, move `v1`, sync the Luminon-Gaming private repos (since 1.11.1 the sync PR needs no `review-waiver`, but gets no Claude review of `claude-code-review.yml`), then set the variable.

## How to resume

```bash
git fetch origin feat/ci-9-runner-selection && git checkout feat/ci-9-runner-selection
```

```bash
node --test test/*.test.mjs
```

Read the PR and its review comments first; the spec has the design reasons.
