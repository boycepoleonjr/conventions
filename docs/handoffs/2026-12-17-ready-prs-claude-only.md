# 2026-12-17 Ready-for-review PRs by default, Claude-only review

## State
- Branch `chore/ready-prs-claude-only`, PR into `main` (ready for review, not a draft). Release 1.11.0.
- `scripts/sync.mjs`: `pr.draft` defaults to `false`; `true` opts back into drafts. Tests updated; `node --test test/*.test.mjs` passes (250 of 250, exit 0, Node 22).
- Wording updated in `global/CLAUDE.md`, `skills/open-pr/SKILL.md`, STANDARD FLOW-2 and CI-4, `templates/AGENTS.md`, README. CHANGELOG 1.11.0 and `VERSION` bumped.
- Kept on purpose: Codex/ChatGPT patterns in the ai-attribution scripts and templates, `allowed_bots: "cursor,durable-agent-bot"`, older CHANGELOG entries and dated specs/handoffs.

## What is left
- Owner review and merge of the PR (I do not merge).
- After merge: push the `v1.11.0` tag and move the `v1` branch to it (cloud sessions cannot push tags).
- Sync PRs to other repos are out of scope here.
- Node 20 was not run (only Node 22 available); CI runs the matrix.

## How to resume
1. `git checkout chore/ready-prs-claude-only`
2. `node --test test/*.test.mjs`
3. After merge, tag and advance `v1`, then run the sync in each repo.
