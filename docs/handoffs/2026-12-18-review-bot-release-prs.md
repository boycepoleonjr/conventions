# Handoff: review release and sync PRs opened by github-actions[bot] (v1.13.1)

Branch `fix/review-bot-release-prs`, PR into `main` (main is v1.10.0, `786e80e`). The PR is the source of truth for status. Not released or tagged; `v1` has not moved.

## State

Done and verified locally. Waiting on CI and Boyce's review. Spec: `docs/specs/2026-12-18-review-bot-release-prs.md`.

- `templates/claude-code-review.yml`: new job `if:`, `workflow_dispatch` and `repository_dispatch` triggers, concurrency that works for dispatches, first step "Resolve the pull request", dispatch-only "Restore Claude config from the base branch", `allowed_bots` adds `github-actions`, prompt and later steps read the PR from the resolve step.
- `scripts/sync.mjs`: `claude_review.integration_branch` (default `dependabot_target_branch`, else `staging`).
- Docs: README "Release and sync PRs opened by github-actions[bot]" and the option, STANDARD CI-4, CHANGELOG 1.13.1, VERSION.
- Version: 1.13.1. `main` is at 1.11.1 (#30 shipped 1.11.0, #33 shipped 1.11.1); open PRs claim 1.12.0 (#28, renumber pending) and 1.13.0 (#31). If the merge order changes, renumber `VERSION` and the CHANGELOG heading together.

## What I checked

- `node --test test/*.test.mjs`: 301 pass, 0 fail on Node 22.23.5 and Node 20.20.2 (270 before, 31 new).
- The CI Prettier step reproduced on a synced temp repo: clean; `--check` 0 to write.
- actionlint 1.7.7 with shellcheck 0.12.0 on the rendered workflow: exit 0.
- GitHub's `@actions/expressions` 0.3.62 against `test/gh-expression.mjs` on the new `if:` and concurrency group: 57,600 contexts (bases and two default branches included), 0 differences (scratch only).
- 26 mutations of the template and sync script (each rule of the `if:`, including the base checks of the release and sync rules, each check of the resolve and restore steps, `allowed_bots`, the verify env, the sync fallback, echoing `pr_number`): each fails at least one test.
- Upgrade from 1.10.0 with a bumped checkout ref: `UPDATE` of the workflow and the lock, 0 conflicts, ref kept, `--check` clean after.

## Follow-up on 2026-12-19

Boyce asked for the approved spec exactly: for `github-actions[bot]` PRs, a release PR (base the default branch, head the integration branch), a sync PR (base the integration branch, head the default branch), a `release/*` or `sync/*` head, or the `release-sync` label. The first commit accepted the integration branch as head into any base and had no sync PR rule. The `if:` now uses `github.event.repository.default_branch`; "Resolve the pull request" applies the same rules with `DEFAULT_BRANCH` from the same payload field and fails loudly if it is empty. The "Base check" decision is settled and dropped from the PR.

## What I could not verify

- A live run. It needs a consumer's `CLAUDE_CODE_OAUTH_TOKEN` and a release PR. In particular: that the action's OIDC exchange and actor check accept a `GITHUB_TOKEN` `workflow_dispatch` as `github-actions[bot]` (read from source, not observed), and that `refs/pull/<n>/merge` is current when the dispatch runs (the restore step fails loudly if not).

## What's left

1. CI green, Boyce's review. Never merge from a session.
2. Release: tag `v1.13.1`, move `v1` (Aside, after merge).
3. lumn-web-app: sync `claude-code-review.yml` alone (`sync.mjs --repo . --only claude-review`, a self-edit PR that passes with a warning since 1.11.1, so review it yourself), then a lumn-web-app PR that adds `claude-code-review.yml` to `DISPATCH_WORKFLOWS` in `scripts/release-checks.mjs`, and drops `claude-review` from the "cannot re-run" list in its spec.
4. Confirm the next lumn-web-app release PR gets a Claude summary and a green `claude-review` on its head.

## How to resume

```bash
git fetch origin fix/review-bot-release-prs && git checkout fix/review-bot-release-prs
node --test test/*.test.mjs
```
