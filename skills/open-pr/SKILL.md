---
name: open-pr
description: Use before opening or marking ready any pull request. Runs the repo's checks, writes the PR description from the template, and opens it ready for review.
---

# Open a PR

1. Confirm the branch is `<type>/<slug>` off the right base, and the diff contains only this task's changes.
2. Run every command in the Commands block of `AGENTS.md`. Record the real exit code of each. Fix failures you caused; note pre-existing failures with evidence (the same check failing on the base branch).
3. Open the PR **ready for review** (never draft) so the Claude review runs on every push, unless the shared rules in `AGENTS.md` say to open it as a draft (`pr.draft: true` in `.conventions.json`).
4. Fill `.github/pull_request_template.md`: what, why, the checks table with real results, risk, and decisions needed.
5. Keep every command passing and CI green on each push. Never merge unless explicitly told to merge that PR.
6. Write or update `docs/handoffs/YYYY-MM-DD-<topic>.md` if the work spans sessions.
