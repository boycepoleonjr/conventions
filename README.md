# conventions

Engineering conventions for my repositories, written for both people and coding agents (Claude Code, Cursor, Codex). Public on purpose: it holds no secrets, and cloud agent sessions can fetch it without credentials.

## What's here

| Path | Purpose |
|---|---|
| `STANDARD.md` | The baseline every repo is measured against, with stable IDs |
| `templates/` | Files synced into repos (agent docs, PR template, Dependabot, drift check) |
| `profiles/` | Stack defaults: commands and Dependabot ecosystems |
| `skills/` | Shared Claude Code skills, synced to each repo's `.claude/skills/` |
| `global/CLAUDE.md` | User-level agent rules, installed into `~/.claude/` locally and in cloud sessions |
| `scripts/sync.mjs` | Applies the conventions to a repo. Node 20+, no dependencies |
| `scripts/ai-attribution.mjs` | Pure functions behind the AI attribution scrub and check (copied into their workflow templates; tests keep the copies identical) |
| `scripts/doc-impact.mjs` | Pure function behind the doc impact check, and its default path lists (copied into the workflow template the same way) |
| `scripts/cloud-setup.sh` | Setup script for Claude Code cloud environments |

## Use it in a repo

```bash
git clone --depth 1 --branch v1.1.0 https://github.com/boycepoleonjr/conventions /tmp/conventions
node /tmp/conventions/scripts/sync.mjs --repo . --init   # first time: writes .conventions.json, then syncs
node /tmp/conventions/scripts/sync.mjs --repo .          # later: update to the checked-out version
node /tmp/conventions/scripts/sync.mjs --repo . --check  # report drift, exit 1 if anything would change
```

`sync.mjs` never touches repo-owned content:

- **block** files (for example `AGENTS.md`) only change between `<!-- conventions:begin <id> -->` and `<!-- conventions:end <id> -->` markers. Everything outside the markers belongs to the repo.
- **replace** files are fully managed. If a managed file was edited by hand since the last sync, sync reports `CONFLICT` and leaves it alone unless you pass `--force`.
- **seed** files are created once and never updated.
- **json-merge** files (`.claude/settings.json`) are merged key by key: the managed keys are set, objects merge, arrays are unioned, and every other key in the file is kept. A file that is not a JSON object is a `CONFLICT`. Sync rewrites the file with 2-space JSON only when a managed key is missing or different, so run your formatter afterwards if it reflows arrays.

## Versions belong to the repo

Conventions never choose dependency, runtime, action or tool versions for a repo (STANDARD SUP-7). Each repo's lockfile and Dependabot choose them. The synced `dependabot.yml` has no `ignore` rule.

In the seven synced workflows (`ai-attribution-check.yml`, `ai-attribution-scrub.yml`, `claude-code-review.yml`, `conventions-check.yml`, `conventions-sync-check.yml`, `deploy-secrets-lint.yml`, `doc-impact-check.yml`, marked `"refs": "repo"` in `manifest.json`), the version refs are repo-owned after the first write:

- A new file gets the template's refs as seeds.
- Runner floor: the current checkout and setup-node seeds run on the node24 runtime, which needs GitHub Actions runner v2.327.1 or later. GitHub-hosted runners qualify. A repo on an older self-hosted runner updates the runner, or sets an older ref in its own workflow; refs are repo-owned, so sync keeps it (SUP-7).
- On later syncs, each `uses: owner/action@<sha> # <version>` keeps the repo's ref and version comment. Actions are matched by their `uses` path. The repo's `node-version` values are kept too. Everything else in the file is still managed.
- An action that is new to the template gets the template's ref.
- `--check`, the lock hashes and conflict detection ignore those refs. A Dependabot bump is never drift, never a `CONFLICT`, and never needs `--force`, and a sync never downgrades it.
- The pin form is still required (SUP-1). A ref that is not a full 40-hex commit SHA (for example `@v4`) is not ignored: it shows up as drift with a `not a full commit SHA (SUP-1)` note, and the template seed replaces it on the next write.
- Only plain `uses: owner/action@ref` lines are recognized. A quoted ref is treated as ordinary content.

The only exception to SUP-7 is a major security issue: the exception names the advisory, sets a minimum safe version as a floor (not an exact pin), and says when it will be removed.

Each repo records its settings in `.conventions.json` and the last applied version and hashes in `.conventions.lock.json`. Opt out of a file by adding its id to `"skip"`.

## Partial adoption

To adopt only some managed files without full onboarding, pass `--only` with manifest ids (the `id` fields in `manifest.json`, comma-separated):

```bash
node /tmp/conventions/scripts/sync.mjs --repo . --init --only claude-review   # first time: writes .conventions.json, installs and locks only that file
node /tmp/conventions/scripts/sync.mjs --repo . --check --only claude-review  # drift for that file only
node /tmp/conventions/scripts/sync.mjs --repo . --only claude-review --force  # overwrite it if edited by hand
```

`--only` works with `--init`, `--check`, `--force` and plain apply. Files outside the list are neither written nor reported, and the lock keeps their existing entries. A later full `sync.mjs --repo .` works normally and treats files that already match as clean. Unknown ids exit 3.

Repos with a staging-first flow can point Dependabot version updates at that branch. The option is unset by default, so Dependabot targets the default branch:

```json
{ "dependabot_target_branch": "staging" }
```

It adds `target-branch: "staging"` to every ecosystem in the synced `dependabot.yml`. Per GitHub's reference, `target-branch` applies to version updates only; security updates still target the default branch.

The Claude review workflow (`claude-review`, CI-4) reads optional repo-specific focus from `.conventions.json`:

```json
{ "claude_review": { "focus": "Check RLS policies on every new table.\nFlag any new public route without auth." } }
```

It also reads the repo's integration branch: a PR from it into the default branch is a release PR, and a PR from the default branch into it is a sync PR (see "Release and sync PRs opened by github-actions[bot]" below). Unset, it is `dependabot_target_branch` if that is set, else `staging`. It must be a plain branch name (letters, digits, `.`, `_`, `-`, `/`); anything else is a usage error and nothing is written:

```json
{ "claude_review": { "integration_branch": "develop" } }
```

PRs are opened ready for review by default (never draft), so the Claude review runs on every push. A repo that wants draft-first sets the PR policy instead of keeping a hand-written line outside the managed block:

```json
{ "pr": { "draft": true } }
```

The default is `false`, which opens PRs ready for review. Only `true` and `false` are accepted.

The synced `agents-core` block carries the CI cost rule (STANDARD CI-8, see "CI cost" below) by default. A repo that does not want it there turns it off:

```json
{ "ci_cost": { "recommend": false } }
```

The default is `true`. Only `true` and `false` are accepted; any other value, or a `ci_cost` that is not an object, is a usage error (exit 3) and nothing is written.

## Conventions sync check

The synced `conventions-sync-check.yml` workflow (CI-6) runs on every PR and on pushes to `main`. It clones the conventions tag pinned in `.conventions.lock.json`, runs `sync.mjs --repo . --check`, and fails on any `CONFLICT`: a managed file edited by hand. Being behind the pinned release (files that would be updated) is a notice, and Dependabot bumps of action refs or `node-version` are never edits (SUP-7). If the clone fails, or `sync.mjs` does not finish, the job fails; it is never a pass. Opt out with `"sync-check"` in `skip`.

### Make the check required

The check is named `Conventions sync check` (the job name). Every repo that syncs it makes it a required check on the default branch (STANDARD SET-1), so a hand-edited managed file cannot merge. Being behind the pinned release only produces a notice, so requiring it does not block repos that are merely out of date.

1. Merge the sync PR that adds `.github/workflows/conventions-sync-check.yml` first. GitHub only offers a check that has run in the repo, and a required check that never reports leaves every PR stuck on "Expected".
2. Add the check to the default branch's protection:
   - **Branch protection rule** (Settings, Branches, edit the rule for the default branch): turn on "Require status checks to pass before merging", search for `Conventions sync check` and select it, then save.
   - **Ruleset** (Settings, Rules, Rulesets): in the ruleset for the default branch, turn on "Require status checks to pass" and add `Conventions sync check`.
   - **From the command line**, for a classic rule that already exists (needs admin rights on the repo; replace `OWNER/REPO` and the branch):

```bash
echo '{"contexts":["Conventions sync check"]}' | gh api -X POST repos/OWNER/REPO/branches/main/protection/required_status_checks/contexts --input -
```

3. A repo that has `sync-check` in `skip` must not require the check, and must remove it from the required list if it was added.

If the check goes red, its log names the managed file: revert the edit, change the template in this repo, or add that file's id to `skip`. Dependabot bumps of action refs and `node-version` never fail it.

To resolve a failure, revert the hand edit, change the template in this repo instead, or skip the file id in `.conventions.json`.

## AI attribution scrub and check

Cloud coding sessions append a footer to the PR descriptions, comments and reviews they write (`🤖 Generated with [Claude Code](...)`, a `Co-Authored-By` line, a `claude.ai/code/session_...` link), and to commits they make (`Co-Authored-By` and `Claude-Session` trailers, a bot author). There is no setting that turns this off everywhere, and the rule "no AI attribution" (in `AGENTS.md`) cannot stop a footer the platform adds after the agent has finished. So nobody, human or agent, should clean this up by hand. Two synced workflows (CI-7) do it:

- **`ai-attribution-scrub.yml`** (job `scrub`) runs when a PR, issue, comment or review is opened, created, submitted or edited, and removes the footer. It cuts only from the end of the body: a trailing `Generated with/by <tool>` line for Claude Code, Codex, Cursor, Copilot or Jules (with or without the robot emoji and the link), any `---` separator and blank lines directly above it, trailing `Co-Authored-By:` lines naming one of those agents, and a trailing `claude.ai/code/session_...` link line. A body that is only a footer is left as is, with a notice, instead of being edited to empty. Text in the middle of a body is never touched, and a body with no footer is not edited. It reads the body again right before editing, so a newer edit is not overwritten. Edits made with `GITHUB_TOKEN` do not start new workflow runs, so it cannot loop. On a fork PR, or any run whose token cannot write (Dependabot), it exits 0 with a notice and edits nothing. Permissions are denied at the workflow level and granted to the job: `contents: read`, `issues: write`, `pull-requests: write`.
- **`ai-attribution-check.yml`** (job `AI attribution check`) runs on every PR update and fails, in red, naming each bad commit by its short SHA and saying why by role and tool (never repeating an email, name or login), if any commit in the PR was authored or committed by an AI coding agent (Claude, Codex, Cursor Agent, Copilot, Jules or Gemini, by name, GitHub login or email, for example `noreply@anthropic.com`, `codex@openai.com`, `cursoragent@cursor.com`, `198982749+Copilot@users.noreply.github.com`, `google-labs-jules[bot]`), or has a `Co-Authored-By` trailer naming one, or a `Claude-Session` trailer. Only the final trailer block of a message counts. Dependabot, `github-actions[bot]` and merge commits made by GitHub are ignored. A commit list the API did not return in full also fails: unchecked is not a pass. Read-only (`contents: read`, `pull-requests: read`). The list of agents is one data structure, `AI_AGENTS` in `scripts/ai-attribution.mjs`; any `@openai.com` address counts as an agent identity.

The scrub cannot rewrite commits, which is why the check exists. When it fails, no force push is needed: re-push the same changes on a new branch with commits authored by the repo owner, open a new PR from it, and close the old one. The failure message prints the steps:

```bash
git fetch origin && git switch -c <new-branch> origin/main
git merge --squash origin/<old-branch>
git commit    # with the repo owner's user.name and user.email, and no AI Co-Authored-By or Claude-Session lines
git push -u origin <new-branch>
```

### When the scrub job runs (1.10.0)

The scrub used to start a job for every comment, review, review comment and PR or issue edit, including every bot comment (Claude review, Codex, Vercel, Supabase, bundle size, `github-actions[bot]`). Each job bills at least a full minute in a private repo. Since 1.10.0 the job has a job-level `if:`, and a skipped job bills nothing. The job runs only when both hold:

1. The sender is a person, or a bot whose login is an AI agent in `AI_AGENTS` (each one-word name, with and without `[bot]`: `claude[bot]`, `chatgpt-codex-connector[bot]`, `Copilot`, `copilot-swe-agent[bot]`, `google-labs-jules[bot]`, `gemini-code-assist[bot]` and the rest). Any other bot is skipped.
2. The text the event can edit contains an attribution marker, ignoring case: `Generated by`, `Generated with`, `Co-Authored-By`, `claude.ai/code`, `claude.com/code`, `chatgpt.com/codex` or `cursor.com`. The text is the PR description for `pull_request`, the issue description for `issues`, the comment for `issue_comment` and `pull_request_review_comment`, and the review for `pull_request_review`. A footer in the PR description does not make a comment on that PR run. Titles are not read, because the script never edits a title.

Every footer the script removes contains one of the first five markers, so a footer that would have been removed is never skipped; a test checks this against `scrubBody()` for every tool and variant. The other two markers only add runs. When the job does run, the script is the 1.9.5 script byte for byte.

The job also has a concurrency group per edited text (`ai-attribution-scrub-<PR or issue number>-<comment or review id, or "body">`) with `cancel-in-progress: true`. A newer run for the same comment or description cancels an older one, and two different comments on one PR never cancel each other. Only runs that pass the `if:` join the group: an edit that removes every marker is skipped and cancels nothing. The script reads the body and then writes it back in two separate API calls (as in 1.9.5), so an edit that lands between them, a window of well under a second, can still be overwritten by the older run. The concurrency group does not protect against that; it only cuts repeated runs.

Opt out of either file by adding its id (`ai-attribution-scrub`, `ai-attribution-check`) to `skip` in `.conventions.json`.

### Make the check required

Like the sync check, a repo can make `AI attribution check` a required check on the default branch, so a PR with AI-authored commits cannot merge. Use the same steps as "Make the check required" above, with the name `AI attribution check`: merge the sync PR that adds `.github/workflows/ai-attribution-check.yml` first (GitHub only offers a check that has run), then add it to the branch protection rule or ruleset. From the command line, for a classic rule that already exists:

```bash
echo '{"contexts":["AI attribution check"]}' | gh api -X POST repos/OWNER/REPO/branches/main/protection/required_status_checks/contexts --input -
```

A repo that has `ai-attribution-check` in `skip` must not require it.

## CI cost

Private repos pay per job, and each job is rounded up to a full minute. Two patterns cut most of the waste in a repo's own `pull_request` workflows (STANDARD CI-8). The synced `AGENTS.md` states them as a rule (turn it off with `ci_cost.recommend: false`, above); sync never edits a repo's own workflows.

**Skip heavy jobs on draft PRs.** Build, e2e and preview jobs do not need to run on every push to a draft. Add `ready_for_review` to the trigger so they run when the PR is marked ready, and skip the job while it is a draft. Listing `types` replaces GitHub's default list, so keep `opened`, `synchronize` and `reopened`:

```yaml
on:
  pull_request:
    types: [opened, synchronize, reopened, ready_for_review]
jobs:
  build:
    if: github.event.pull_request.draft == false
```

In a workflow that also runs on `push`, use `if: github.event_name != 'pull_request' || github.event.pull_request.draft == false` so pushes still build.

**Cancel superseded PR runs.** A new push makes the run for the previous commit useless. Group runs by workflow and PR, and cancel only PR runs, so a push to the default branch (a deploy) is never cancelled:

```yaml
concurrency:
  group: ${{ github.workflow }}-${{ github.event.pull_request.number || github.ref }}
  cancel-in-progress: ${{ github.event_name == 'pull_request' }}
```

Things to know before applying them:

- Never rename a job or its `name:`. The check name is what branch protection requires; a renamed check leaves every PR waiting on "Expected".
- A job skipped by `if:` reports success, so a required check passes on a draft. Drafts cannot merge, and marking the PR ready starts a new run for the same commit, so wait for that run before merging. Where a skipped required check must block (the Claude review, CI-4), do not use this pattern.
- A cancelled run shows as cancelled on the old commit only; the newest commit's run is the one branch protection reads.
- `claude-code-review.yml` already skips drafts; leave it as synced.

## Runner selection

Every job in the seven synced workflows chooses its runner with one Actions variable (STANDARD CI-9):

```yaml
runs-on: ${{ fromJSON(vars.CI_RUNS_ON || '"ubuntu-latest"') }}
```

With no `CI_RUNS_ON` variable, `vars.CI_RUNS_ON` is empty, the `||` falls through to the JSON string `"ubuntu-latest"`, and the job runs on GitHub-hosted `ubuntu-latest` exactly as before. Nothing changes in a repo until someone sets the variable.

**Move a private repo to the Luminon self-hosted runners.** Set the variable to the runner labels as JSON. The value for the Luminon runners is exactly `["self-hosted","luminon-ci"]`:

```bash
gh variable set CI_RUNS_ON --repo OWNER/REPO --body '["self-hosted","luminon-ci"]'
```

For every private repo in an organization at once, set it on the organization and keep it away from public repos (`private` is the `gh` default; `selected` with `--repos` names them):

```bash
gh variable set CI_RUNS_ON --org ORG --visibility private --body '["self-hosted","luminon-ci"]'
```

**Precedence.** A repository variable overrides an organization variable with the same name. To keep one repo on GitHub-hosted runners while the organization variable is set, give the repo its own value, with the double quotes, since it is read as JSON:

```bash
gh variable set CI_RUNS_ON --repo OWNER/REPO --body '"ubuntu-latest"'
```

**Switch back.** Delete the variable (repo, then organization if it is set there); the next run uses `ubuntu-latest`:

```bash
gh variable delete CI_RUNS_ON --repo OWNER/REPO
```

```bash
gh variable delete CI_RUNS_ON --org ORG
```

The value must be valid JSON: an array of labels, or one label as a string in double quotes. A bare word such as `self-hosted` makes `fromJSON` fail and the run errors before any job starts. A job only runs on a runner that has every label in the array.

**Exceptions** stay on a literal `runs-on: ubuntu-latest`, with a one-line comment saying why, because they need something the self-hosted runners do not promise:

- jobs that need Docker, for example `supabase start` or database tests against a local stack;
- jobs with `services:` containers, or a job-level `container:`;
- release and publish workflows (`release.yml` or any job that publishes a package or creates a release).

For example:

```yaml
    # Literal ubuntu-latest (STANDARD CI-9 exception): supabase start needs Docker.
    runs-on: ubuntu-latest
```

None of the seven synced workflows is an exception today. `test/runner-selection.test.mjs` fails if a synced job leaves the expression without being one, or if an exception uses the expression.

**Never set `CI_RUNS_ON`:**

- on a public repository. The `luminon-ci` runner group does not allow public repositories, so every job would wait for a runner forever. This repository is public, so its own `test.yml` keeps a literal `ubuntu-latest`.
- on a repository whose workflows run untrusted fork code (fork pull requests with "Run workflows from fork pull requests" turned on, `pull_request_target` that checks out the PR head, and the like). A self-hosted runner is a persistent machine, and fork code could change it for every later job.

Before setting the variable, check the runners:

- Linux runners with `bash`, `git`, `jq` and `gh` on the `PATH` (the synced workflows call them). `actions/setup-node` and `actions/github-script` bring Node.
- Runner v2.327.1 or later for the node24 action seeds ("Runner floor", above).

Job ids and job names are unchanged, so required checks and branch protection are unaffected. Sync never edits a repo's own workflows; a repo may use the same `runs-on` line in them, with the same exceptions.

## Docs that keep up, and the charter

Agents change repos daily, and two things drift: the high-level docs, and the repo's purpose. Three synced pieces handle them (DOC-5 to DOC-7; design in `docs/specs/2026-12-10-doc-sync-and-charter.md`).

**Charter.** `docs/CHARTER.md` is a seed: written once as a TODO skeleton, then owned by the repo. Fill in the purpose, scope and especially the non-goals: agents respect an explicit "this repo does not do X" and do not reliably infer it. The shared rules tell agents to read it before planning, to stop and ask when work falls under a non-goal, and never to edit it in a feature PR. To make the owner's approval binding, add a CODEOWNERS line such as `docs/CHARTER.md @<owner>` and require code owner review in the ruleset.

**Doc impact check** (`doc-impact-check.yml`, job `Doc impact check`). On every PR it compares the changed files with three glob lists:

- `watch`: changes that usually change what the docs say. Default: `wrangler.toml`, `wrangler.jsonc`, `wrangler.json`, `Dockerfile`, `docker-compose.yml`, `docker-compose.yaml`, `compose.yml`, `compose.yaml`, `.env.example`.
- `docs`: high-level docs. Default: `README.md`, `AGENTS.md`, `CONTRIBUTING.md`, `docs/**`.
- `notDocs`: never counts as a docs update. Default: `docs/specs/**`, `docs/handoffs/**`, `docs/CHARTER.md`.

A watched change with no docs change fails, unless the PR description has a line `Docs: none - <reason>` (a reason of 10 characters or more; `-`, `:`, an en dash or an em dash after `none`; HTML comments and code fences do not count, so the PR template's hint never waives it). The check re-runs when the description is edited. A PR that modifies, removes or renames `docs/CHARTER.md` together with any other file fails, with no waiver; adding the file in a first sync is fine. Dependabot, Renovate and `github-actions[bot]` PRs pass with a notice. Globs: `**` spans path segments, `*` and `?` stay inside one, the rest is literal, and the whole path must match.

Dependency manifests (`package.json`, `pyproject.toml`) are not watched by default. Most of their changes are version bumps, and a check that asks for a `Docs: none` line on every bump teaches agents to write one by reflex, which makes the line meaningless. A repo whose README documents its scripts or commands opts them back in, accepting a waiver line on dependency bumps made by people or agents (Dependabot and Renovate PRs are skipped anyway); the weekly sweep catches the rest.

Set any list in `.conventions.json`; a list you set replaces that default, so repeat the defaults you want to keep:

```json
{ "doc_impact": { "watch": ["package.json", "wrangler.toml", ".env.example", "src/routes/**", "openapi.yaml"], "docs": ["README.md", "docs/**"] } }
```

The check is not required by default. To require it, follow "Make the check required" above with the name `Doc impact check`. Opt out with `doc-impact` (or `charter`) in `skip`; the shared rule lines still mention the charter, so a repo that skips it says so in its Repo rules.

**Docs drift sweep** (skill `docs-drift-sweep`). The check proves a doc moved, not that it is right. Schedule a cloud agent per repo to run the skill weekly ("run the docs-drift-sweep skill in docs mode") and quarterly ("... in charter mode"). Docs mode opens one `docs:` PR for drift since its last marker in `docs/handoffs/`; charter mode writes a review of merged work against the charter, with options for each item that does not fit, and never edits the charter. On a repo whose charter is still TODO, charter mode drafts one as its own PR for the owner to correct.

## PRs that edit the review workflow

`claude-code-action` refuses to run when a PR changes `.github/workflows/claude-code-review.yml`, so Claude cannot review that PR. The synced workflow detects it from the PR file list, skips the action, and passes the check with a warning that no Claude review ran. Since 1.11.1 no `review-waiver` comment is needed (owner decision 2026-12-21); review such a PR yourself before merging, because the check no longer stops it.

In sync PRs you can still put the update to `claude-code-review.yml` in its own tiny PR (`sync.mjs --repo . --only claude-review`), so the rest of the sync gets a real Claude review.

## Release and sync PRs opened by github-actions[bot]

Since 1.13.1 the Claude review skips a PR authored by `github-actions[bot]` only when it is not a release or sync PR. It reviews one when any of these holds:

- it is a release PR: base is the default branch and head is the integration branch (`claude_review.integration_branch`, default `staging`), as in base `main`, head `staging`;
- it is a sync PR: base is the integration branch and head is the default branch, as in base `staging`, head `main`;
- its head branch starts with `release/` or `sync/` (any base);
- it has the `release-sync` label.

The default branch is the event's `repository.default_branch`, not a fixed name. A `github-actions[bot]` PR from `staging` into any other base, or from `main` into any other base, is skipped.

Dependabot and Renovate PRs are still always skipped, and so are drafts and fork PRs. Branch names and the label compare without case, as GitHub expressions do. A label added after a run takes effect at the next run (a push, a reopen or a dispatch); `labeled` is not a trigger, because a label event would cancel a review in progress.

**Re-running the review with a dispatch.** GitHub starts no `pull_request` run for a PR opened, refreshed or pushed to with `GITHUB_TOKEN`, so a release PR that a workflow maintains gets no review from those events. A dispatch does start one, from `GITHUB_TOKEN` too. The workflow takes two:

- `workflow_dispatch` on the PR's head branch. With no input it reviews the one open PR in the repo whose head is that branch; with `pr_number` it reviews that PR, which must have that head branch. The run must be for the PR's current head commit, so its `claude-review` check run lands on the PR. A release workflow re-runs it with `POST repos/<repo>/actions/workflows/claude-code-review.yml/dispatches` and `{"ref": "staging"}`, or by hand:

```bash
gh workflow run claude-code-review.yml --ref staging
```

- `repository_dispatch` with `event_type` `claude-review` and `client_payload` `{"pr_number": <n>}`. It always runs on the default branch, so it posts the review on the PR but its check run lands on the default branch's tip, not on the PR. Use `workflow_dispatch` where a required check must show on the PR.

A dispatch follows the same rules as a `pull_request` run. If the PR is closed, a draft, from a fork, from Dependabot or Renovate, or a `github-actions[bot]` PR that is not a release or sync PR, or if the head moved since the dispatch, the run fails with the reason (it cannot be a skipped job). A dispatch sent with `GITHUB_TOKEN` runs as `github-actions[bot]`, which is why `github-actions` is in the workflow's `allowed_bots`. A dispatch has no inline comment tool (claude-code-action adds it for PR events only), so the reviewer puts its findings in the summary comment. claude-code-action also restores `.claude/`, `CLAUDE.md`, `AGENTS.md` and the other config paths from the base branch only for PR events, so on a dispatch the workflow does it in its own step before the review, with the PR's versions under `.claude-pr/`.

Luminon-Gaming/lumn-web-app: its `release-checks` workflow (lumn-web-app PR 690) already dispatches `pr-checks.yml` and `promote-gate.yml` on `staging` once per staging tip. After this release reaches lumn-web-app, adding `claude-code-review.yml` to its `DISPATCH_WORKFLOWS` gives the release PR a `claude-review` check on each new head. A release PR whose diff includes `claude-code-review.yml` (a conventions sync that reached `staging`) is a self-edit PR like any other: its check passes with a warning and no Claude review, so review it yourself.

## Deploy secrets lint

The synced `deploy-secrets-lint` workflow (DEP-3) runs `scripts/lint-workflow-secrets.mjs` on every PR. It fails when a job reads `secrets.CLOUDFLARE_*` without a job-level `environment:`, when the secret is referenced above `jobs:`, or from a `pull_request_target` workflow. Widen the pattern with `--secret`, for example:

```bash
node /tmp/conventions/scripts/lint-workflow-secrets.mjs --repo . --secret 'CLOUDFLARE_[A-Z0-9_]+|FLY_API_TOKEN'
```

The check is line based (no YAML parser) and expects block-style workflows with 2-space indentation. It fails closed: a secret reference it cannot attribute to a job (4-space indentation, flow-style `jobs: {...}`, a key after `jobs:`) is an error, not a pass. Secret names match case-insensitively, `secrets['NAME']` counts, and `toJSON(secrets)` or `secrets[<expression>]` count as reading every secret. A job that calls a reusable workflow cannot declare `environment:`, so passing a deploy secret to one is flagged (read it in the called workflow's job instead), and `secrets: inherit` into an external reusable workflow is flagged; a local callee is linted as its own file.

Limits: this is a guardrail against mistakes, not a security boundary. A PR can edit or delete the workflow or the script's pinned version, so make the `Deploy secrets lint` check required in branch protection. `workflow_run` workflows (they run with secrets after an untrusted workflow) are not checked beyond the job rules. It cannot see repository or environment settings.

## Cloud sessions

Point a Claude Code cloud environment's setup script at:

```bash
curl -fsSL https://raw.githubusercontent.com/boycepoleonjr/conventions/v1/scripts/cloud-setup.sh | CONVENTIONS_REF=v1 bash || true
```

## Versioning

SemVer tags (`v1.0.0`), plus a moving major **branch** (`v1`, not a tag) that always points at the latest 1.x release. It is a branch because cloud sessions cannot push tags (403); the exact `vX.Y.Z` tags are pushed separately. Cloud environments and the drift check track `v1`; repos record the exact version they applied in `.conventions.lock.json`. Patch: wording fixes. Minor: new rules, files or profiles. Major: a change that needs manual work in repos (renamed markers, removed files). See `CHANGELOG.md`.

## Release

1. Bump `VERSION`, add a `CHANGELOG.md` entry, and run `node --test test/*.test.mjs` on Node 20 and 22.
2. After the PR is approved and merged, push the `vX.Y.Z` tag and move the `v1` branch to it.

The SHAs in the workflow templates are seeds for new files only. Changing a seed alone does not need a release, does not change the template's normalized hash, and causes no `UPDATE` in synced repos: those repos keep their own refs, and Dependabot keeps them current. Update a seed when it is convenient, in any release.
