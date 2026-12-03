# Claude review on large PRs (v1.9.5)

## Problem

On Luminon-Gaming/luminon-bot PR 114 (feat/rob-run-mvp: 19 files, 6,290 added lines, 36 commits) `claude-review` was red on every push after the PR passed about 15 files. Every run wrote `review-status: incomplete <sha> ...` (heads 248caa8, 2db0d21, e4ee045, ae01818, ff91c51, c450e3d). The verify step did its job: it failed an incomplete review. On 9c4b1bb (15 files) the same reviewer wrote `complete`, while its own summary said it had not read the 1,650-line cog or the tests line by line, so that "complete" was not reliable either. Every run also warned about Node 20 (a luminon-bot pin issue, handled in that repo's PR, not here).

## Evidence

Run https://github.com/Luminon-Gaming/luminon-bot/actions/runs/47205451400 (head ae01818), step "Run Claude Code Review":

- `"subtype": "success"`, `"num_turns": 7`, `"duration_ms": 26827`, `"permission_denials_count": 0`, cost 0.16 USD. The SDK options printed by the action have no `maxTurns` key. So the run did not hit a turn, time, cost or permission limit. The model chose to stop.
- Action source at the pinned SHA acfe7992852970efb4fee683d63d628e3e52df67 (v1.0.286): `base-action/src/parse-sdk-options.ts` passes `maxTurns` only when `--max-turns` or `INPUT_MAX_TURNS` is given, and neither is. No default turn cap exists in the action.
- What the prompt told the reviewer to run, and what that prints for PR 114 (measured with the REST API on 2026-12-03):

| Command (as the 1.9.4 prompt names it) | Output | Claude Code cut-off |
|---|---|---|
| `gh pr diff 114` | 308,988 characters | 30,000 (`BASH_MAX_OUTPUT_LENGTH`, default; max 150,000) |
| `gh api repos/<repo>/pulls/114/files --paginate` | 306,069 characters of `patch`, plus JSON overhead | 30,000 |
| `gh api repos/<repo>/pulls/114/comments --paginate` | 1,420,931 characters | 30,000 |

  So the reviewer saw about one tenth of the diff through the commands the prompt chose, and could not tell from the output alone what it had missed. Nothing in the prompt told it to read the files themselves.
- `Read` refuses a file above 25,000 tokens (`CLAUDE_CODE_FILE_READ_MAX_OUTPUT_TOKENS`, default). The two biggest PR 114 files are 97,100 and 52,678 characters of patch, so `cogs/robrun.py` needs chunked reads. The prompt did not say so.
- Whether the checked-out tree holds the PR's files: for `pull_request` events `actions/checkout` checks out the merge commit, and agent mode does not change that (`src/modes/agent/index.ts`: `checkedOutPrHead = modeName !== "tag"`). One exception: `restoreConfigFromBase` (`src/github/operations/restore-config.ts`) replaces `.claude`, `.mcp.json`, `.claude.json`, `.gitmodules`, `.ripgreprc`, `CLAUDE.md`, `CLAUDE.local.md`, `AGENTS.md` and `.husky` with the base branch's version and keeps the PR's copy under `.claude-pr/`. PR 114 changes `CLAUDE.md`, so a reviewer that reads `CLAUDE.md` from disk reads the old one.
- The GraphQL error. `gh` runs inside the action with the Claude GitHub App token (`src/entrypoints/run.ts` sets `GH_TOKEN` to it), not with the workflow's `GITHUB_TOKEN`, so the workflow's `permissions:` block does not apply to it. The app's permissions (`github-app-manifest.json`) are contents, issues and pull requests write, actions and metadata read: no `checks` or `statuses`. `gh pr view` (and `gh pr view --comments`) request `statusCheckRollup` by default (`defaultFields` in cli/cli `pkg/cmd/pr/view/view.go`), which GraphQL refuses without check-run read access. The reviewer reported exactly that: "`gh pr view` could not read the check runs (GraphQL permission error)". With `--json` only the named fields are requested, so `--json changedFiles,...` and `--json comments` do not touch check runs. Because step 5 counted any unrecovered failed `gh` call as incomplete, this alone made a review incomplete.
- A re-review was read as an incremental review: the ae01818 summary says it read "the PR's Dec 3 review changes (D31 to D34)" and "did NOT read the full ~5.7k-line diff". The 1.9.4 prompt says to review the full diff on every run, but with only a truncated view the reviewer had no way to do it and the prompt gave it no plan.

## Not the cause

- A turn limit: none is set, and the run ended `success`. No `--max-turns` is added. A cap would only add a new way to stop early.
- Missing permission to read files: `Read`, `Glob` and `Grep` are allowed and `permission_denials_count` is 0.
- Workflow `permissions:`. The model's `gh` does not use them.
- Fetch depth: nothing in the review procedure needs history now. (A `git diff origin/main...HEAD` fails on a depth-1 checkout, but the review never uses git.)

## Design

Prompt only. The completeness rule, the `review-status` contract, the verify step, the tool list, the permissions and the action inputs are unchanged. The prompt keeps six steps.

- **Step 2** replaces "run `gh pr view` and `gh pr diff`, fall back to the files API when the diff fails". New: say that Bash output is cut at about 30,000 characters and that plain `gh pr view` fails on this token; get `changedFiles` with `gh pr view N --json changedFiles,additions,deletions,baseRefName,title,body`; get a one-line-per-file list with `gh api .../pulls/N/files --paginate --jq '.[] | [.status, .changes, (.patch != null), .filename] | @tsv'` and keep it as the checklist, its length equal to `changedFiles`; `Read` every file in full from the checkout in chunks (`offset`, `limit`), several per turn; removed files from their patch; the nine restored paths from `.claude-pr/<path>`; the patch of a modified file one file per call (`select(.filename == "PATH")`); an added file needs no patch call. Then three sentences against stopping early: large PRs take dozens of calls and that is expected, do not stop to summarize first, and a re-review or a big PR is not a reason to narrow the review.
- **Step 3** reads earlier comments with filters: `gh pr view N --json comments --jq '.comments[-20:][] | ...body[0:600]'` and the inline comments with `--jq` and `body[0:300]`. PR 114's inline listing falls from 1.4 MB to 9 KB; the conversation to 9 KB.
- **Step 5** keeps its text and adds two things: "every file on the list from step 2, to its last line", and "a file was read only in part" as a reason for incomplete. The exemption for a failed `gh pr diff` now also covers a plain `gh pr view` that was replaced by the step-2 procedure; a failure of the procedure itself still counts. There is no size or effort excuse.
- **Nothing else changes.** `allowedTools` is the same list. No new token scope, no `--max-turns`, `timeout-minutes` stays 30.

Cost: a full read of a 6,000-line PR is on the order of 40 to 60 tool calls and about 200,000 input tokens (the model's context window is 1,000,000), against 0.16 USD for the truncated 7-turn run. Small PRs cost about what they did.

## What this does not prove

The prompt cannot be run in CI (it needs the repo's `CLAUDE_CODE_OAUTH_TOKEN`), and a PR that edits the review workflow cannot be reviewed by it. So the fix is checked by tests on the template and on the filters (below) and by the source reading above, and the live proof is: after the sync reaches luminon-bot's `main`, `claude-review` on PR 114's next head says `review-status: complete`. If it still says incomplete, the reason line names the unread files, which says which step of the procedure to harden next (candidates: raise `CLAUDE_CODE_FILE_READ_MAX_OUTPUT_TOKENS` and `BASH_MAX_OUTPUT_LENGTH` in the step's `env:`, or pre-write the patches to files in an earlier step).

## Tests

`test/claude-review-large-prs.test.mjs`: the steps and their wording; the `.claude-pr/` paths equal the action's list; every `gh` command in the prompt is filtered, paged or PR-scoped; the real `jq` programs from the prompt run on a fixture shaped like PR 114 (19 files, 306,000 characters of patch) and print under 30,000 characters (the file list, one file's patch, 60 inline comments of 20,000 characters, a 30-comment thread), including a 400-file PR; the `gh pr view` fields do not include check-run fields; the completeness rule's clauses and the absence of a size excuse in step 5; the verify step by SHA-256 against 1.9.4; `allowedTools`, permissions and the absence of any turn cap. Two older assertions that pinned the old wording (`test/claude-review-fail-loudly.test.mjs`, `test/sync.test.mjs`) were updated. Seven mutations (bash warning removed, plain `--comments` back, unfiltered file list, "read only in part" removed, a turn cap added, a blanket `gh api` allowed, the verify step weakened) each fail the tests.

## Rollout

Next sync does `UPDATE` of `claude-code-review.yml` plus the version header in every synced file. Repo-owned action refs are kept. The file changes, so each repo's sync PR is a self-edit PR that needs one `review-waiver` after an independent review (README, "PRs that edit the review workflow"); put it in its own tiny PR with `--only claude-review`.
