---
name: docs-drift-sweep
description: Use when asked to sweep a repo's docs for drift, or to review whether recent work still fits the repo's charter. Usually run by a scheduled agent, weekly in docs mode and quarterly in charter mode. Opens one PR with what it found and never edits the charter in a feature PR.
---

# Docs drift sweep

The doc impact check catches a PR that changes a watched file without touching the docs. It cannot tell whether the docs are still true. This sweep does, in batches, so you review one small PR instead of chasing drift. Pick the mode from the request: "docs" (default, weekly) or "charter" (quarterly).

Follow `AGENTS.md`: a `<type>/<slug>` branch, Conventional Commits, the PR template, the Commands block, no AI attribution.

## Docs mode

1. Find the last sweep: the newest `docs/handoffs/*-docs-sweep.md`. Its first line names the commit it reviewed up to (`Reviewed up to: <sha>`). With no marker, review the last 30 days.
2. List the PRs merged since that commit (`git log --merges --first-parent <sha>..origin/<default branch>`, or `gh pr list --state merged --search "merged:>=YYYY-MM-DD"`), and the handoffs added since.
3. Read the high-level docs: README, `AGENTS.md` outside the `conventions` blocks (never edit inside them), `CONTRIBUTING.md` and `docs/` except `docs/specs/`, `docs/handoffs/` and `docs/CHARTER.md`. Check every concrete claim against the code as it is now: commands and scripts, environment variables, config keys, routes and interfaces, deploy target and branch, setup steps. Run a command when that is the only way to know.
4. Fold in lasting facts from the new handoffs (a decision, a known issue, a changed command) where they belong in the docs. A handoff stays a log; the docs say what is true now.
5. Fix what is wrong. Keep changes small and factual; do not restyle or reorganize docs that are correct.
6. Write `docs/handoffs/YYYY-MM-DD-docs-sweep.md`: first line `Reviewed up to: <sha of origin/<default branch>>`, then one line per fix with the PR or commit that made the doc wrong.
7. If nothing was wrong, report "no drift since <sha>" and open no PR. Otherwise open one PR titled `docs: sweep for drift since <short sha>`.

## Charter mode

1. Read `docs/CHARTER.md`. If it is still the TODO seed, draft one instead: purpose, who it serves, scope, non-goals and healthy signs, taken from the README, `AGENTS.md`, the specs and the history. Mark each line you inferred with `(inferred)`. Open it as its own PR, `docs(charter): first draft`, containing only that file, and stop. The owner decides what the repo is for.
2. Find the last review: the newest `docs/handoffs/*-charter-review.md` (first line `Reviewed up to: <sha>`); with none, review the last 90 days.
3. For each merged PR since then, name the charter goal or scope item it serves. Mark it **fits**, **outside scope** (serves no stated goal) or **non-goal** (does something the charter rules out).
4. Write `docs/handoffs/YYYY-MM-DD-charter-review.md`: the `Reviewed up to:` line, counts per mark, and for every item that does not fit, the PR, what it added, and three options for the owner to choose from: stop or revert it, amend the charter on purpose (say the exact line), or split it into its own repo.
5. Open a PR with that file only, titled `docs: charter review since <short sha>`. Never edit `docs/CHARTER.md` in it; propose amendments as text in the review. If everything fits, still open the PR: the review is the record that someone checked.

## Never

- Edit inside `<!-- conventions:begin ... -->` blocks: those come from the conventions repo.
- Edit `docs/CHARTER.md` together with any other file.
- Decide that drift is fine on the owner's behalf. Report it, propose the change, and let the owner choose.
