# Handoff: let the durable agent's GitHub App trigger the Claude review (v1.9.4)

Branch `fix/allow-durable-agent-bot-review`, draft PR into `main` (v1.9.3, `e664958`). The PR is the source of truth for status. Not released or tagged; `v1` has not moved.

## State

Done and verified locally; waiting on CI and on Boyce's approval of the PR.

- `templates/claude-code-review.yml`: `allowed_bots: "cursor"` is now `allowed_bots: "cursor,durable-agent-bot"`, with a comment saying why. The comment above the job `if:` now names the three skipped authors instead of "bot authors". The `if:` itself, the action seed (v1.0.264, `d70510b174a1244958df0b03166a54912811f3e6`) and every other line are unchanged.
- `STANDARD.md` CI-4: "Bot PRs skip AI review" is now specific (Dependabot, `github-actions[bot]`, Renovate skip; `durable-agent-bot` and `cursor` are reviewed).
- `CHANGELOG.md` 1.9.4, `VERSION` 1.9.4. The real latest release is v1.9.3 (remote tags and GitHub releases agree), and no open PR claims 1.9.4.
- Tests: new `test/claude-review-allowed-bots.test.mjs`; `test/sync.test.mjs` pinned the old value and now pins the new one. README did not mention `allowed_bots`, so it is unchanged.

## How the spelling was decided

I cloned `anthropics/claude-code-action` at tag `v1.0.264` (HEAD is the pinned SHA) and read `isAllowedBot` in `src/github/validation/actor.ts` and `permissions.ts` (the two copies are identical): `allowed_bots` is split on commas, each entry is trimmed, lower-cased and has a trailing `[bot]` removed, and the actor is lower-cased and has `[bot]` removed before an exact match. `*` allows every bot (not used). So `durable-agent-bot` matches the actor `durable-agent-bot[bot]`, written the same way as the existing `cursor`. `[bot]` in the value would also work; I left it out to match `cursor`. A GitHub App actor that ends in `[bot]` also passes the write-permission check without a lookup (`permissions.ts`).

## What I checked

- `node --test test/*.test.mjs`: 239 pass, 0 fail on Node 22.23.5 and on Node 20.20.2 (234 before, plus 5 new).
- `bash -n scripts/cloud-setup.sh`: ok. The CI Prettier step, reproduced locally (`--init`, `claude_review.focus` set, sync, `--check`, `prettier@3 --check`): clean, `--check` 0 to write.
- Mutations, each fails the new tests: value reverted to `"cursor"` (3 failures), `"*"` (4), `"cursor,durable-agent"` (3), `dependabot[bot]` dropped from the skip list (2).
- Consumer pick-up, end to end on a temp repo initialised with v1.9.3: `sync.mjs --check --only claude-review` reports exactly two changes (the workflow and `.conventions.lock.json`), `--only claude-review` applies them (`allowed_bots` changes, repo action refs kept, 0 conflicts), a full sync then makes `--check` clean.

## What I could not verify

- The review has not run on GitHub as `durable-agent-bot[bot]`; that needs the consumer's `CLAUDE_CODE_OAUTH_TOKEN` and a real agent PR. I confirmed the matching from the pinned source and a copy of its function, not from a live run. First live proof: the first durable-agent PR on lumn-web-app after it takes 1.9.4.
- This repo has only the template, not `.github/workflows/claude-code-review.yml`, so this PR needs no `review-waiver`.

## What's left

1. CI green on the PR, then mark it ready (never merge from the session).
2. Boyce approves and merges.
3. Release steps are Aside's: tag `v1.9.4` and move the `v1` branch. Not done here.
4. Roll out to Luminon-Gaming/lumn-web-app (first consumer), after the tag exists. In a clone of the repo, on a fresh branch from `main`:

```bash
git clone --depth 1 --branch v1.9.4 https://github.com/boycepoleonjr/conventions /tmp/conventions
node /tmp/conventions/scripts/sync.mjs --repo . --check --only claude-review   # expect 2 changes: the workflow and the lock
node /tmp/conventions/scripts/sync.mjs --repo . --only claude-review           # writes them
```

   Open that as its own tiny PR. It edits `.github/workflows/claude-code-review.yml`, so Claude cannot review it and the check needs one `review-waiver: <HEAD_SHA>` comment from a repo admin after an independent review (README, "PRs that edit the review workflow"). Then run a full `sync.mjs --repo .` on a fresh branch from `main` for the remaining header updates. lumn-web-app's `claude-code-action` ref is repo-owned and is kept as is.
5. Confirm the next durable-agent PR on lumn-web-app gets a Claude review summary and a green `claude-review`.

## How to resume

```bash
git fetch origin fix/allow-durable-agent-bot-review && git checkout fix/allow-durable-agent-bot-review
node --test test/*.test.mjs
```

## Decisions for Boyce

- Approve the PR (it applies your 2026-12-03 decision for `durable-agent-bot` only; `cursor` is unchanged and nothing else was added).
- Other repos that use the durable agent will also need this release: each one's sync PR is a self-edit PR with a `review-waiver`.
- The required-reviewer config (`bot_reviewers: [claude-review]`) lives in durable-agent; nothing here changes it.
