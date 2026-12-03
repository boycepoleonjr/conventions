# Handoff: Claude review on large PRs (v1.9.5)

Branch `fix/claude-review-large-prs`, draft PR into `main` (v1.9.4, `1794d00`). The PR is the source of truth for status. Not tagged; `v1` has not moved.

## State

Done and verified locally; waiting on CI and Boyce's approval.

- `templates/claude-code-review.yml`: prompt steps 2, 3 and 5 rewritten (read every file from the checkout in chunks, filtered `gh` calls, no GraphQL default fields). Nothing else in the file changed.
- `docs/specs/2026-12-03-claude-review-large-prs.md`: the evidence (run log numbers, action source lines, measured output sizes) and the design.
- `CHANGELOG.md` 1.9.5, `VERSION` 1.9.5, `STANDARD.md` CI-4 sentence.
- Tests: new `test/claude-review-large-prs.test.mjs`; two old assertions updated.

## Checked

- `node --test test/*.test.mjs`: all pass on Node 22 (250). The CI Prettier step on a synced temp repo: clean, `--check` 0 to write, workflow YAML parses.
- Seven mutations each fail the new tests (see CHANGELOG).

## Not checked

- No live run. The prompt needs a repo's `CLAUDE_CODE_OAUTH_TOKEN`. Live proof is luminon-bot PR 114's next head after the sync merges.
- `gh pr view --json comments` with the Claude App token: inferred from the field list, not run (this session cannot call GraphQL).
- Node 20 run of the tests: not run here.

## What's left

1. CI green, mark ready, Boyce approves and merges (never merge from the session).
2. Tag `v1.9.5` and move the `v1` branch (cloud sessions cannot push tags).
3. luminon-bot sync PR (Luminon-Gaming/luminon-bot, branch `ci/review-sync-node24`) uses `v1.9.5`; it was prepared against this branch's code and must be re-synced from the tag if the template changes in review.
4. If the first live review on PR 114 is still incomplete, read its reason line and see "What this does not prove" in the spec for the next steps.

## How to resume

```bash
git fetch origin fix/claude-review-large-prs && git checkout fix/claude-review-large-prs
node --test test/*.test.mjs
```

## Decisions for Boyce

- Approve the prompt change (higher cost per large PR: about 200,000 input tokens instead of a truncated 0.16 USD run).
- Whether to also raise `BASH_MAX_OUTPUT_LENGTH` and `CLAUDE_CODE_FILE_READ_MAX_OUTPUT_TOKENS` in the step's `env:` (not done: not needed for the procedure, and it relies on the action passing the environment to the CLI).
