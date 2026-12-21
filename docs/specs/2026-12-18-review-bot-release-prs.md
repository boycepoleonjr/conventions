# Claude review on release and sync PRs opened by github-actions[bot] (v1.13.1)

## Problem

Luminon-Gaming/lumn-web-app's "Release PR (staging → main)" workflow opens and refreshes the release PR with `GITHUB_TOKEN`, so its author is `github-actions[bot]` (lumn-web-app PR 693, head `staging`, base `main`). The synced `claude-code-review.yml` (v1.10.0) skips every PR whose author is `dependabot[bot]`, `github-actions[bot]` or `renovate[bot]`, so the release PR never gets a Claude review.

Changing the `if:` alone is not enough. GitHub starts no workflow run for an event caused by `GITHUB_TOKEN`, except `workflow_dispatch` and `repository_dispatch`. A release PR that is opened, refreshed and moved by workflows (Automerge into `staging`, the release PR workflow) gets no `pull_request` run at all. lumn-web-app PR 690 (`release-checks`) already works around this for `pr-checks.yml` and `promote-gate.yml`: after each bot merge or release PR refresh, and hourly, it sends `POST .../actions/workflows/<file>/dispatches` with `{"ref": "staging"}` and no inputs, once per staging tip. Its spec lists `claude-review` among the checks it cannot re-run, because the synced workflow has no dispatch trigger.

## Facts checked in the pinned action (claude-code-action v1.0.264, `d70510b174a1244958df0b03166a54912811f3e6`)

- `src/github/context.ts`: `workflow_dispatch` and `repository_dispatch` are automation events, not entity events: `isPR` and `entityNumber` are unset.
- `src/modes/agent/index.ts`: agent mode runs `checkHumanActor` for every event. A dispatch sent with `GITHUB_TOKEN` has the actor `github-actions[bot]`, so it is refused unless `github-actions` is in `allowed_bots` (same matcher as in 1.9.4: lower-cased, `[bot]` stripped).
- `src/entrypoints/run.ts`: the write-permission check runs only for entity and `workflow_run` contexts. `restoreConfigFromBase` (`.claude`, `.mcp.json`, `CLAUDE.md` and the rest) runs only for an entity PR context, so a dispatch would let the PR's `.claude/settings.json` hooks and MCP servers load.
- `src/mcp/install-mcp-server.ts`: the inline comment MCP server is installed only for an entity PR context, so a dispatch has no `mcp__github_inline_comment__create_inline_comment`.
- The OIDC token exchange still refuses a workflow file that differs from the default branch's, on any event. A release PR whose diff includes `claude-code-review.yml` is caught by "Detect self-edit" as for any PR.

## Design

1. Job `if:`: `github.event_name != 'pull_request' || (<draft and fork rules as before> && author not dependabot[bot] or renovate[bot] && (author != github-actions[bot] || (base.ref == repository.default_branch && head.ref == '<integration branch>') || (base.ref == '<integration branch>' && head.ref == repository.default_branch) || startsWith(head.ref, 'release/') || startsWith(head.ref, 'sync/') || contains(labels.*.name, 'release-sync')))`. That is the approved spec: release PR (integration branch into the default branch, e.g. base `main` / head `staging`), sync PR (default branch into the integration branch, e.g. base `staging` / head `main`), a `release/*` or `sync/*` head into any base, or the label. The default branch is `github.event.repository.default_branch`; the resolve step gets the same value from the dispatch payload and fails loudly if it is missing.
2. Integration branch: new `claude_review.integration_branch`, default `dependabot_target_branch`, else `staging`; validated as a plain branch name because it is rendered into a quoted expression.
3. Triggers: `workflow_dispatch` (optional `pr_number`) and `repository_dispatch` (type `claude-review`). No `labeled` trigger: a workflow-level concurrency group would let any label event cancel a review in progress.
4. First step "Resolve the pull request": on `pull_request`, copy the event's number and head SHA. On a dispatch, find the PR (given number, or the one open same-repo PR whose head is the dispatched branch), apply the same rules as the `if:` (in jq, case-insensitive like the expression), and for `workflow_dispatch` require the run to be on the PR's head branch at its head commit, so the check run it creates belongs to the PR head. Fail loudly otherwise: a dispatch cannot become a skipped job, and a green check without a review is worse than a red one. All later steps read the PR from its outputs.
5. Dispatch checkout: `refs/pull/<n>/merge` at depth 2. A new step, dispatch only, checks `HEAD^2` is the resolved head, snapshots the PR's config paths into `.claude-pr/` as plain files and restores the base versions, mirroring the action. The list is the action's `SENSITIVE_PATHS` as of v1.0.286 (adds `AGENTS.md`), which is also what the prompt names.
6. `allowed_bots`: add `github-actions`. Prompt step 4: on a dispatch, findings go in the summary.

`repository_dispatch` always runs on the default branch, so its check run lands there; it is documented as a way to post the review, not to satisfy a required check on the PR.

## Not changed

Job id and check name `claude-review`, workflow name, job permissions, the `pull_request` trigger types, `pull_request` checkout, the review rules, the `review-status` contract, the verify script (apart from where its PR number and head SHA come from), the self-edit handling (since 1.11.1 a warning, no waiver) and the action seed.

## Rollout

Release 1.13.1. In lumn-web-app: sync `claude-code-review.yml` alone (`--only claude-review`, a self-edit PR that passes with a warning, so review it yourself), then add `claude-code-review.yml` to `DISPATCH_WORKFLOWS` in `scripts/release-checks.mjs` (a lumn-web-app PR, not part of this one).
