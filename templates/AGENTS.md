# AGENTS.md: {{project.name}}

Instructions for any coding agent (Claude Code, Cursor, Codex) and for people working in this repo. The blocks between `conventions` markers are synced from https://github.com/boycepoleonjr/conventions; edit everything else here.

<!-- conventions:begin agents-core -->

## Shared rules (conventions v{{conventions.version}})

- Read this file, the README, `package.json` or equivalent, and `.github/workflows/` before changing code. Use the repo's real commands.
- One branch per task (`<type>/<slug>`), Conventional Commits, minimal diffs: no refactors or unrelated edits in a fix PR.
{{pr_policy_line}}
- PR description follows `.github/pull_request_template.md`: what, why, every command run with its real pass/fail, risk, and decisions needed.
- Bug fixes add regression tests for every path of the fix (empty, invalid, valid input, and any guard you add), not just the reported repro. See `.claude/skills/fix-with-regression-tests`.
- Files managed by conventions sync are tested upstream in boycepoleonjr/conventions; sync-only PRs should not be asked to add repo-level tests for them.
- Dependency changes are declared openly in the manifest. Never hide a version change in `overrides` or `resolutions` while the manifest claims a different range. See `.claude/skills/dependency-update`.
- Do not pin or cap versions to satisfy conventions or to avoid work; the lockfile and Dependabot own versions. Pin or set a floor only for a documented major security issue, and declare it in the manifest.
- Non-trivial work gets a plan in `docs/specs/` first, with a "Charter fit" line naming the goal in `docs/CHARTER.md` it serves. End each session with a handoff in `docs/handoffs/YYYY-MM-DD-<topic>.md`.
- Read `docs/CHARTER.md` before planning. Work that falls under a non-goal, or outside the stated scope, stops and asks the owner. Never edit the charter in a feature PR: a charter change is its own `docs(charter):` PR. If the charter is still TODO, say so in the PR; do not invent one.
- A PR that changes commands, configuration, interfaces or deploy updates the README or `docs/` that describe them in the same PR, or says `Docs: none - <reason>` in its description. The doc impact check enforces this.
- No AI attribution in commits, PR bodies or comments.
- Never commit secrets, real customer data or `.env` files. Use synthetic data in tests and fixtures.
- Runner selection (STANDARD CI-9): synced workflow jobs use `runs-on: ${{ fromJSON(vars.CI_RUNS_ON || '"ubuntu-latest"') }}`, so they run on `ubuntu-latest` unless the repo or org Actions variable `CI_RUNS_ON` is set (the repo variable overrides the org one). `["self-hosted","luminon-ci"]` moves them to the Luminon self-hosted runners; deleting the variable switches back. Jobs that need Docker (Supabase start, db tests), jobs with `services:` containers and release or publish workflows stay on a literal `ubuntu-latest` with a one-line comment saying why. Never set `CI_RUNS_ON` on a public repo (the runner group does not allow public repos, so jobs would queue forever) or on a repo whose workflows run untrusted fork code.
- Deploy secrets (cloud tokens, account ids) live only in GitHub Environments restricted to specific branches (plus required reviewers where the plan allows), never as repository or organization secrets. Every job that reads them declares `environment:`; a new deploy branch is added to the environment's branch rule by an owner first; never reference them from `pull_request_target` or at workflow level.
{{ci_cost_line}}
- Standard: https://github.com/boycepoleonjr/conventions/blob/v{{conventions.version}}/STANDARD.md

<!-- conventions:end agents-core -->

<!-- conventions:begin agents-review -->

## Review guidelines

For the Claude reviewer and people. Report real defects with a concrete failing scenario. Skip style nits that lint already covers.

Treat as P1 (blocking):

- Secrets, API or write keys, tokens or credentials in source, config or client bundles, even if they look like placeholders.
- User-controlled input (query params, form fields, headers) reaching HTML (`dangerouslySetInnerHTML`, `innerHTML`), SQL, shell commands, redirects or file paths without escaping or validation.
- Personal data (names, emails, phone numbers, addresses, IDs) written to logs, `console.*`, analytics events or error reporters.
- A request or promise with no error handling, where failure shows a success message, leaves the UI stuck or causes an unhandled rejection.
- Validation that an alternate path skips (a second submit button, an API route, a shortcut).
- Version changes hidden in `overrides` or `resolutions`, or any other break of the shared rules above.
- A change that does something `docs/CHARTER.md` lists as a non-goal, or a PR that edits the charter together with other files.

Also check:

- Off-by-one errors in indexes, ranges, modulo wraparound and pagination.
- Stale closures in React effects, intervals and handlers; missing cleanup.
- Bug fixes without a regression test for each path of the fix.
- Non-trivial features without a plan in `docs/specs/`.
- A behavior change that the README, `docs/` or this file now describe wrongly, or a `Docs: none` reason that does not hold.
- Work outside the scope in `docs/CHARTER.md` that the PR does not call out.
- In a workflow that runs `anthropics/claude-code-action`, an `actions/checkout` step without `persist-credentials: false`. Any checkout version is fine; flag the missing setting, not the version.
- A job on the `CI_RUNS_ON` runner expression that needs Docker, has `services:` or a `container:`, or releases or publishes (STANDARD CI-9: those stay on a literal `ubuntu-latest` with a comment saying why).

Do not flag behavior-preserving refactors (renames, function style, reordering).

<!-- conventions:end agents-review -->

## Project

{{project.summary}}

- Stack: TODO
- Hosting and deploy: TODO
- Default branch and protection: TODO

<!-- conventions:begin agents-commands -->

## Commands

Run all of these before marking a PR ready, and report each with pass/fail:

{{commands_list}}

<!-- conventions:end agents-commands -->

## Repo rules

Repo-specific rules and known issues go here. They override the shared rules where they conflict.
