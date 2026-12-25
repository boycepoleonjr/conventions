// Pure core of the doc impact check (DOC-6). No I/O, no network.
// The synced workflow runs inside actions/github-script in other repos, where this file does not exist, so the docImpact block is
// copied verbatim (minus `export `) between its BEGIN/END markers into templates/doc-impact-check.yml.
// test/doc-impact.test.mjs fails if the copy drifts from this file. Keep the block plain JavaScript.

// Defaults for .conventions.json `doc_impact`. A key the repo sets replaces that list. sync.mjs renders the result into the workflow.
export const DOC_IMPACT_DEFAULTS = {
  // A change to one of these usually changes what the docs say: runtime, deploy, configuration. Dependency manifests
  // (package.json, pyproject.toml) are left out on purpose: most of their changes are version bumps, and a check that needs
  // a "Docs: none" line on every bump trains agents to write one by reflex. A repo whose docs list its scripts opts them in.
  watch: ["wrangler.toml", "wrangler.jsonc", "wrangler.json", "Dockerfile", "docker-compose.yml", "docker-compose.yaml", "compose.yml", "compose.yaml", ".env.example"],
  // High-level docs: a change to one of these counts as updating the docs.
  docs: ["README.md", "AGENTS.md", "CONTRIBUTING.md", "docs/**"],
  // Never counts as a docs update: a plan, a session note and the charter do not describe current behavior.
  notDocs: ["docs/specs/**", "docs/handoffs/**", "docs/CHARTER.md"],
};

// BEGIN docImpact
export const CHARTER_PATH = "docs/CHARTER.md";
export const DOC_IMPACT_SKIP_AUTHORS = ["dependabot[bot]", "renovate[bot]", "github-actions[bot]"];

export function globToRegExp(glob) {
  // `**` matches any number of path segments (also none), `*` anything but "/", `?` one character but "/". Everything else is literal.
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const ch = glob[i];
    if (ch === "*" && glob[i + 1] === "*") {
      i++;
      if (glob[i + 1] === "/") { i++; re += "(?:.*/)?"; } else re += ".*";
    } else if (ch === "*") re += "[^/]*";
    else if (ch === "?") re += "[^/]";
    else re += ch.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp("^" + re + "$");
}

export function docsWaiver(body) {
  // The reason from a line "Docs: none - <reason>" in the PR description, or "" when there is none. "-", ":", "–" and "—" all work.
  // HTML comments are removed first, so the PR template's hint cannot waive the check. A reason shorter than 10 characters does not count.
  // Inside a fenced code block a line is ignored too, so a quoted example does not waive it.
  const text = String(body || "").replace(/<!--[\s\S]*?-->/g, "");
  let fenced = false;
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) { fenced = !fenced; continue; }
    if (fenced) continue;
    // Markdown emphasis is ignored, so "**Docs:** none - ..." works too.
    const m = line.replace(/[*_`]/g, "").match(/^\s*(?:-\s+)?Docs\s*:\s*none\s*[-:–—]\s*(.*)$/i);
    if (m && m[1].trim().length >= 10) return m[1].trim();
  }
  return "";
}

export function docImpact({ files, body, author, config }) {
  // `files` are the PR's files as GET /repos/{owner}/{repo}/pulls/{number}/files returns them ({ filename, status, previous_filename }).
  // `config` is { watch, docs, notDocs }: lists of globs. Returns { ok, reasons, notes }; `reasons` say why it failed.
  const notes = [];
  const reasons = [];
  if (DOC_IMPACT_SKIP_AUTHORS.includes(String(author || "").toLowerCase())) {
    notes.push(`PR by ${author}: skipped (dependency and automation PRs do not change documented behavior).`);
    return { ok: true, reasons, notes };
  }
  const match = (globs) => {
    const res = globs.map(globToRegExp);
    return (p) => typeof p === "string" && res.some((r) => r.test(p));
  };
  const isWatched = match(config.watch);
  const isDoc = match(config.docs);
  const isNotDoc = match(config.notDocs);
  const namesOf = (f) => [f.filename, f.previous_filename].filter((n) => typeof n === "string" && n);

  // Charter rule: a purpose change is reviewed by itself. Adding the file (the first sync) is allowed alongside other files.
  const charter = files.filter((f) => namesOf(f).includes(CHARTER_PATH) && f.status !== "added");
  if (charter.length > 0 && files.length > charter.length) {
    reasons.push(`${CHARTER_PATH} changed together with ${files.length - charter.length} other file(s). A charter change is its own PR (docs(charter): ...) so the owner reviews the purpose change by itself. Move the charter edit to its own PR.`);
  }

  // Docs rule: a watched change needs a docs change, or a stated reason why not.
  const watched = files.filter((f) => namesOf(f).some(isWatched)).map((f) => f.filename);
  const docs = files.filter((f) => namesOf(f).some((n) => isDoc(n) && !isNotDoc(n))).map((f) => f.filename);
  if (watched.length > 0 && docs.length === 0) {
    const reason = docsWaiver(body);
    if (reason) notes.push(`Watched files changed without a docs change; the description says why: ${reason}`);
    else {
      const shown = watched.slice(0, 10).join(", ") + (watched.length > 10 ? ` and ${watched.length - 10} more` : "");
      reasons.push(`Watched files changed (${shown}) but no high-level doc did (${config.docs.join(", ")}). Update the docs that describe this change, or add a line "Docs: none - <reason>" to the PR description.`);
    }
  } else if (watched.length > 0) notes.push(`Watched files changed and docs were updated: ${docs.slice(0, 10).join(", ")}.`);
  else notes.push("No watched file changed.");

  return { ok: reasons.length === 0, reasons, notes };
}
// END docImpact
