# Handoff: doc impact check, charter and docs drift sweep (v1.10.0)

Branch `feat/docs-sync-and-charter`, draft PR into `main` (from v1.9.5, `f319785`). The PR is the source of truth for status. Not tagged; `v1` has not moved.

## State

Done and verified locally; waiting on CI and the owner's review.

- Spec: `docs/specs/2026-12-10-doc-sync-and-charter.md`.
- New: `scripts/doc-impact.mjs`, `templates/doc-impact-check.yml`, `templates/CHARTER.md`, `skills/docs-drift-sweep/SKILL.md`, `test/doc-impact.test.mjs`.
- Changed: `manifest.json` (3 entries), `scripts/sync.mjs` (`docImpactConfig`), `templates/AGENTS.md` (3 rule lines, 3 review lines), PR template (`## Docs`), specs README seed, STANDARD DOC-5 to DOC-7, README section, CHANGELOG, VERSION, CI Prettier list, three enumeration tests.

## Checked

- `node --test test/*.test.mjs` on Windows (Node 24): 282 tests, 41 fail, and that is exactly the set of 41 that fails on `main` on this machine (bash and jq scripts under Windows paths). All 30 new tests pass.
- Same suite under WSL (Node 22): 23 fail. 22 need `jq` (not installed there) and match `main`; the other one, the git trailers test, fails only because WSL git cannot read a Windows worktree's `.git` file. It passes in a normal clone.
- The CI Prettier step, run on a freshly synced repo with `doc_impact` and `claude_review` set: clean, and `--check` shows 0 to write.
- Eight mutations each fail a behavior test (see CHANGELOG).

## Not checked

- No live run of the workflow on GitHub. First live proof: the first repo that syncs 1.10.0.
- Node 20: not run here; CI runs it.

## What's left

1. CI green, then mark the PR ready; the owner merges.
2. Tag `v1.10.0`, move the `v1` branch.
3. Per repo: sync, fill in `docs/CHARTER.md` in its own PR (or let the sweep's charter mode draft one), add a CODEOWNERS line for the charter, optionally require `Doc impact check`, and schedule the sweep (weekly docs mode, quarterly charter mode).
