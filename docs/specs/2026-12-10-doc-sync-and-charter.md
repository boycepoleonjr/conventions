# Docs that keep up, and a charter that holds the purpose (v1.10.0)

## Problem

Repos here change every day, mostly through local and cloud agents. Two things drift as a result:

1. **High-level docs.** README, AGENTS.md and `docs/` describe commands, config, deploy and interfaces that a PR has since changed. Nothing asks the PR to update them, so they fall behind silently.
2. **Purpose.** Each PR is reasonable by itself, but a repo slowly takes on work it was never meant to do. Nothing written down says what the repo is *not* for, so neither agents nor reviewers can tell when a change crosses a line.

Agents follow explicit, checkable rules well and infer unstated limits badly. The fix is a small fixed home for each concern plus a check that fires on its own.

## Goals

- A PR that changes a watched path (manifests, deploy config, anything the repo lists) also updates a high-level doc, or says in its description why it does not need to (`Docs: none - <reason>`). Checked in CI, not by AI judgment.
- Each repo has one charter, `docs/CHARTER.md`: purpose, who it serves, scope, **non-goals**, and what healthy looks like.
- The charter changes only on purpose: a PR that edits it edits nothing else, so the owner reviews a purpose change by itself.
- Agents read the charter before planning, name the goal a spec serves ("Charter fit"), and stop and ask when work hits a non-goal.
- AI reviewers flag non-goal work and docs that a change contradicts.
- A shared skill, run by a scheduled agent, does the slow part: a weekly docs sweep (one `docs:` PR for drift the per-PR check missed) and a quarterly charter review (which merged work does not map to the charter).

## Non-goals

- Generating docs from code. Each stack does that differently; the doc impact check only asks that a doc moved, or that someone said why not.
- Judging whether a doc edit is *correct*. That is the reviewer's job (the review guideline), and the sweep's.
- Enforcing who approves a charter change. That is CODEOWNERS or the ruleset, which belong to the repo; the README says how.
- Creating the scheduled agents. The skill holds the procedure; each repo's owner schedules it (`/schedule`), since schedules belong to an account, not to a repo.
- Filling in charters for existing repos. The seed is a TODO skeleton; the sweep's charter mode can draft one as its own PR.

## Design

### `docs/CHARTER.md` (DOC-5, seed)

New manifest entry `charter`, mode `seed` (created once, never updated, wholly repo-owned). Sections: Purpose, Who it serves, In scope, Non-goals, Healthy looks like, Amendments (a dated list). The header says how it changes. An unfilled seed still says TODO; agents do not invent a charter, they mention the gap in the PR.

### Doc impact check (DOC-6, synced workflow)

`templates/doc-impact-check.yml` -> `.github/workflows/doc-impact-check.yml`, id `doc-impact`, `refs: repo`, job name `Doc impact check`. It runs on `pull_request` `opened, synchronize, reopened, edited, ready_for_review` (`edited` so fixing the description re-runs it). Permissions `{}` at the workflow level; the job gets `contents: read`, `pull-requests: read`. No checkout, no secrets.

The logic is a pure function, `docImpact` in `scripts/doc-impact.mjs`, copied between `// BEGIN docImpact` and `// END docImpact` into the workflow, like `scripts/ai-attribution.mjs`. A test fails if the copies drift.

Rules, in order:

1. PRs authored by `dependabot[bot]`, `renovate[bot]` or `github-actions[bot]` pass with a notice (version bumps do not change documented behavior; Dependabot cannot write a description line).
2. The file list must be complete: fewer files than the PR's `changed_files` fails. A failed API call fails. Unchecked is never a pass.
3. **Charter rule.** If `docs/CHARTER.md` is modified, removed or renamed (as either name) and the PR changes any other file, it fails. Adding the file (the first sync) is allowed with other files. No waiver.
4. **Docs rule.** If a changed file matches `watch` and no changed file matches `docs` (minus `notDocs`), the PR fails unless its description has a line `Docs: none - <reason>` (`-`, `:`, en or em dash; reason of at least 10 characters). Text inside `<!-- -->` comments does not count, so the PR template's hint cannot waive the check.

Defaults, in `DOC_IMPACT_DEFAULTS`:

- `watch`: `wrangler.toml`, `wrangler.jsonc`, `wrangler.json`, `Dockerfile`, `docker-compose.yml`, `docker-compose.yaml`, `compose.yml`, `compose.yaml`, `.env.example`. Dependency manifests (`package.json`, `pyproject.toml`) are opt-in: most of their changes are version bumps, and a waiver on every bump would train agents to write one by reflex (decided in review, 2026-12-11).
- `docs`: `README.md`, `AGENTS.md`, `CONTRIBUTING.md`, `docs/**`.
- `notDocs`: `docs/specs/**`, `docs/handoffs/**`, `docs/CHARTER.md` (a plan, a session note or the charter is not a description of current behavior).

`.conventions.json` may set `doc_impact.watch`, `doc_impact.docs`, `doc_impact.notDocs`. A key that is set replaces that default list (so a repo can opt `package.json` in, or add `src/routes/**`). `sync.mjs` validates them (arrays of non-empty strings, no newline, no `${{`) and renders the final lists into the workflow as one JSON line, so the workflow needs nothing at run time.

Globs: `**` matches any number of path segments, `*` anything but `/`, `?` one character but `/`; everything else is literal; matching is on the whole path, case-sensitive.

### Shared rules and review guidelines

`agents-core`:

- The spec line gains: specs name the charter goal they serve ("Charter fit").
- New: read `docs/CHARTER.md` before planning; work under a non-goal or outside scope stops and asks; never edit the charter in a feature PR; an unfilled charter is mentioned, not invented.
- New: a PR that changes commands, config, interfaces or deploy updates the docs that describe them, or says `Docs: none - <reason>`.

`agents-review`:

- P1: a change that does something `docs/CHARTER.md` lists as a non-goal; a PR that edits the charter together with other files.
- Also check: a behavior change that README, `docs/` or AGENTS.md now describe wrongly.

### PR template

New `## Docs` section with a comment hint: which docs were updated, or `Docs: none - <reason>`.

### Skill `docs-drift-sweep` (DOC-7)

`skills/docs-drift-sweep/SKILL.md` -> `.claude/skills/docs-drift-sweep/SKILL.md`. Two modes:

- **docs** (weekly): read the last sweep marker (`docs/handoffs/*-docs-sweep.md`, the commit it reviewed up to), list merged PRs since, compare README, AGENTS.md (outside the managed blocks) and `docs/` with the code, fold lasting facts from new handoffs into the docs, and open one `docs:` PR with a new marker. No drift means a marker-only PR is skipped: it reports "no drift" and changes nothing.
- **charter** (quarterly): map each merged PR since the last review to a charter goal; list those that map to none or to a non-goal; write `docs/handoffs/YYYY-MM-DD-charter-review.md` with three options per item (stop or revert, amend the charter on purpose, split into its own repo) in a PR. Never edit the charter in that PR. If the charter is still the TODO seed, draft one from README, AGENTS.md and history as its own `docs(charter):` PR instead.

## Risks

- **Friction vs coverage.** Watching `package.json` by default would ask for a waiver on every dependency bump made by a person or agent, and a waiver written on most PRs stops meaning anything. So manifests are opt-in. Cost: a renamed or new npm script is not caught per PR by default; the weekly sweep catches it, and repos whose README lists scripts opt in.
- **Sync PRs.** The first sync adds the workflow, a seed charter (`added`, allowed) and AGENTS.md changes (a doc), so it passes. Later syncs touch only managed files and AGENTS.md.
- **Required check.** Not required by default. Making it required is a repo choice (README).
- **Waiver abuse.** An agent can always write `Docs: none`. The reviewer guideline and the sweep catch wrong ones; the check makes the claim visible.

## Acceptance criteria

- A synced repo gets the workflow, the seed charter, the skill, the new rule lines and the PR template section; `sync.mjs --check` is clean afterwards and every rendered file passes Prettier (CI step).
- The pure function and the workflow script, against a fake GitHub, give the results in the test plan.
- Invalid `doc_impact` config makes `sync.mjs` exit 3 with a clear message.

## Test plan

`test/doc-impact.test.mjs`:

- globs: `**`, `*`, `?`, literal dots, whole-path match.
- docs rule: no watched file passes; watched without docs fails (names the files); watched plus a doc passes; a spec, handoff or the charter does not count as a doc; a rename from a watched path counts; waiver valid with each separator; waiver too short, missing, or only inside an HTML comment fails.
- charter rule: modified with another file fails; modified alone passes; removed or renamed with others fails; added with others passes; no waiver lifts it.
- bots pass; empty file list passes.
- copy of `docImpact` in the workflow equals the script's.
- workflow: permissions, events, job name, SHA pin, no checkout or secrets.
- script against a fake GitHub: pass, fail with annotations, incomplete list fails, API error fails, bot skip.
- sync: config rendered into the workflow, each invalid config exits 3, charter seed created once and never overwritten, the rule lines and review lines present.
- Mutations: removing the charter rule, the comment stripping, or the completeness check each fail a test.
