// node --test test/*.test.mjs
// DOC-5, DOC-6, DOC-7: the charter seed, the doc impact check and the docs drift sweep skill.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { docImpact, docsWaiver, globToRegExp, DOC_IMPACT_DEFAULTS, CHARTER_PATH } from "../scripts/doc-impact.mjs";
import { docImpactConfig, usesRefs, isSha } from "../scripts/sync.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = "templates/doc-impact-check.yml";
const DEST = ".github/workflows/doc-impact-check.yml";
const TEMPLATE = fs.readFileSync(path.join(ROOT, SRC), "utf8");
const SCRIPT = fs.readFileSync(path.join(ROOT, "scripts/doc-impact.mjs"), "utf8");
const MANIFEST = JSON.parse(fs.readFileSync(path.join(ROOT, "manifest.json"), "utf8"));
const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;

const tmp = (p) => fs.mkdtempSync(path.join(os.tmpdir(), p));
const write = (dir, rel, text) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), text); };
const readF = (dir, rel) => fs.readFileSync(path.join(dir, rel), "utf8");
const sync = (repo, args = []) => {
  const r = spawnSync(process.execPath, [path.join(ROOT, "scripts/sync.mjs"), "--repo", repo, ...args], { encoding: "utf8" });
  return { code: r.status, out: r.stdout + r.stderr };
};
function nodeRepo() {
  const repo = tmp("repo-");
  write(repo, "package.json", JSON.stringify({ name: "demo-app", scripts: { test: "jest" } }));
  write(repo, "package-lock.json", "{}");
  return repo;
}

const CFG = DOC_IMPACT_DEFAULTS;
const f = (filename, status = "modified", previous_filename) => (previous_filename ? { filename, status, previous_filename } : { filename, status });
const run = (files, body = "", author = "someone") => docImpact({ files, body, author, config: CFG });

// ---- globs --------------------------------------------------------------------------------------------------------------

test("globs: ** spans segments (also none), * and ? stay in one segment, dots are literal, the whole path must match", () => {
  const g = (glob, p) => globToRegExp(glob).test(p);
  assert.ok(g("docs/**", "docs/a.md") && g("docs/**", "docs/x/y/z.md"));
  assert.ok(!g("docs/**", "docsx/a.md") && !g("docs/**", "src/docs/a.md"));
  assert.ok(g("**/routes/*.ts", "routes/a.ts") && g("**/routes/*.ts", "src/app/routes/a.ts"));
  assert.ok(!g("**/routes/*.ts", "src/routes/x/a.ts"));
  assert.ok(g("src/*.ts", "src/a.ts") && !g("src/*.ts", "src/x/a.ts"));
  assert.ok(g("a?.md", "ab.md") && !g("a?.md", "a/.md") && !g("a?.md", "abc.md"));
  assert.ok(g("package.json", "package.json") && !g("package.json", "packageXjson") && !g("package.json", "web/package.json"));
  assert.ok(!g("README.md", "readme.md"), "case-sensitive");
  assert.ok(g("a+b(c).md", "a+b(c).md"), "regex characters are literal");
});

// ---- the docs rule ------------------------------------------------------------------------------------------------------

test("docs rule: an empty file list or no watched file passes", () => {
  assert.equal(run([]).ok, true);
  const r = run([f("src/a.ts"), f("test/a.test.ts")]);
  assert.equal(r.ok, true);
  assert.deepEqual(r.notes, ["No watched file changed."]);
});

test("docs rule: a watched file without a doc fails and names the files", () => {
  const r = run([f("wrangler.toml"), f("Dockerfile"), f("src/a.ts")]);
  assert.equal(r.ok, false);
  assert.equal(r.reasons.length, 1);
  assert.match(r.reasons[0], /Watched files changed \(wrangler\.toml, Dockerfile\) but no high-level doc did/);
  assert.match(r.reasons[0], /"Docs: none - <reason>"/);
});

test("docs rule: more than ten watched files are summarized", () => {
  const files = Array.from({ length: 12 }, (_, i) => f(`svc${i}/Dockerfile`));
  const r = docImpact({ files, body: "", author: "x", config: { ...CFG, watch: ["**/Dockerfile"] } });
  assert.match(r.reasons[0], /svc9\/Dockerfile and 2 more\)/);
});

test("docs rule: a watched file plus a doc passes (README, AGENTS.md, CONTRIBUTING.md, docs/**)", () => {
  for (const doc of ["README.md", "AGENTS.md", "CONTRIBUTING.md", "docs/deploy.md", "docs/a/b.md"]) {
    const r = run([f("Dockerfile"), f(doc)]);
    assert.equal(r.ok, true, doc);
    assert.match(r.notes[0], new RegExp(`docs were updated: ${doc.replace(/\./g, "\\.")}`));
  }
});

test("docs rule: a spec, a handoff or the charter is not a docs update", () => {
  for (const notDoc of ["docs/specs/2026-01-01-x.md", "docs/handoffs/2026-01-01-x.md", "docs/specs/README.md"]) {
    assert.equal(run([f("Dockerfile"), f(notDoc)]).ok, false, notDoc);
  }
  // The charter added by a first sync does not satisfy the docs rule either.
  assert.equal(run([f("Dockerfile"), f(CHARTER_PATH, "added")]).ok, false);
});

test("docs rule: a rename away from a watched path counts as watched, a rename into docs counts as a doc", () => {
  assert.equal(run([f("old/Dockerfile.bak", "renamed", "Dockerfile")]).ok, false);
  assert.equal(run([f("Dockerfile"), f("docs/new.md", "renamed", "notes/old.md")]).ok, true);
  assert.equal(run([f("Dockerfile"), f("README.md", "removed")]).ok, true, "removing a doc is a docs change");
});

test("waiver: 'Docs: none - <reason>' with -, :, en dash or em dash, in a list or bold, passes", () => {
  for (const line of [
    "Docs: none - dependency bump only",
    "Docs: none: dependency bump only",
    "Docs: none – dependency bump only",
    "Docs: none — dependency bump only",
    "docs: NONE - dependency bump only",
    "- Docs: none - dependency bump only",
    "**Docs:** none - dependency bump only",
    "`Docs: none - dependency bump only`",
  ]) {
    assert.equal(docsWaiver(`## Docs\n\n${line}\n`), "dependency bump only", line);
    const r = run([f("Dockerfile")], `## What\n\nx\n\n${line}`);
    assert.equal(r.ok, true, line);
    assert.match(r.notes[0], /the description says why: dependency bump only/);
  }
  assert.equal(docsWaiver("Docs: none - fine\r\nmore"), "", "short reason with CRLF");
  assert.equal(docsWaiver("x\r\nDocs: none - a reason that is long enough\r\n"), "a reason that is long enough");
});

test("waiver: missing, too short, no reason, not 'none', inside an HTML comment or a code fence does not count", () => {
  for (const body of [
    "",
    null,
    undefined,
    "## Docs\n\nNothing to say.",
    "Docs: none - short",
    "Docs: none -",
    "Docs: none",
    "Docs: updated - see README for details",
    "I think Docs: none - would apply here, maybe",
    "<!-- The README or docs/ files updated for this change. If none were needed, write a line \"Docs: none - <reason>\" outside this comment. -->",
    "<!--\nDocs: none - dependency bump only\n-->",
    "```\nDocs: none - dependency bump only\n```",
    "~~~md\nDocs: none - dependency bump only\n~~~",
  ]) {
    assert.equal(docsWaiver(body), "", String(body));
    assert.equal(run([f("Dockerfile")], body).ok, false, String(body));
  }
});

test("waiver: the synced PR template's hint alone never waives the check", () => {
  const tpl = readF(ROOT, "templates/pull_request_template.md");
  assert.match(tpl, /## Docs\n\n<!-- .*Docs: none - <reason>.* -->\n/);
  assert.equal(docsWaiver(tpl), "");
  assert.equal(run([f("Dockerfile")], tpl).ok, false);
});

// ---- the charter rule ---------------------------------------------------------------------------------------------------

test("charter rule: the charter edited with any other file fails, even with a docs waiver", () => {
  for (const status of ["modified", "removed", "changed"]) {
    const r = run([f(CHARTER_PATH, status), f("src/a.ts")], "Docs: none - the charter covers it all");
    assert.equal(r.ok, false, status);
    assert.match(r.reasons[0], /^docs\/CHARTER\.md changed together with 1 other file\(s\)\. A charter change is its own PR/);
  }
  const r = run([f(CHARTER_PATH), f("README.md"), f("docs/a.md")]);
  assert.equal(r.ok, false, "a docs file is still another file");
  assert.match(r.reasons[0], /together with 2 other file\(s\)/);
});

test("charter rule: a rename to or from the charter path, with other files, fails", () => {
  assert.equal(run([f("docs/PURPOSE.md", "renamed", CHARTER_PATH), f("src/a.ts")]).ok, false);
  assert.equal(run([f(CHARTER_PATH, "renamed", "docs/PURPOSE.md"), f("src/a.ts")]).ok, false);
});

test("charter rule: the charter alone passes, and adding it with other files (first sync) passes", () => {
  assert.deepEqual(run([f(CHARTER_PATH)]).reasons, []);
  assert.deepEqual(run([f(CHARTER_PATH, "removed")]).reasons, []);
  assert.equal(run([f(CHARTER_PATH, "added"), f("AGENTS.md"), f(".github/workflows/doc-impact-check.yml", "added")]).ok, true);
});

test("both rules report together", () => {
  const r = run([f(CHARTER_PATH), f("Dockerfile")]);
  assert.equal(r.ok, false);
  assert.equal(r.reasons.length, 2);
});

test("automation authors are skipped; people and other bots are checked", () => {
  for (const author of ["dependabot[bot]", "renovate[bot]", "github-actions[bot]", "Dependabot[bot]"]) {
    const r = run([f("Dockerfile"), f(CHARTER_PATH), f("src/a.ts")], "", author);
    assert.equal(r.ok, true, author);
    assert.match(r.notes[0], /skipped/);
  }
  for (const author of ["someone", "durable-agent-bot[bot]", "dependabot", "", undefined]) {
    assert.equal(run([f("Dockerfile")], "", author).ok, false, String(author));
  }
});

test("defaults: dependency manifests are not watched, so an everyday dependency bump needs no Docs line", () => {
  assert.deepEqual(DOC_IMPACT_DEFAULTS.watch, ["wrangler.toml", "wrangler.jsonc", "wrangler.json", "Dockerfile", "docker-compose.yml", "docker-compose.yaml", "compose.yml", "compose.yaml", ".env.example"]);
  for (const files of [[f("package.json")], [f("pyproject.toml")], [f("package.json"), f("package-lock.json")], [f("pyproject.toml"), f("uv.lock")]]) {
    const r = run(files);
    assert.equal(r.ok, true, files.map((x) => x.filename).join(", "));
    assert.deepEqual(r.notes, ["No watched file changed."]);
  }
  // Deploy and runtime config stays watched.
  for (const w of DOC_IMPACT_DEFAULTS.watch) assert.equal(run([f(w)]).ok, false, w);
});

test("config: a repo can opt package.json back in", () => {
  const config = { ...DOC_IMPACT_DEFAULTS, watch: ["package.json", ...DOC_IMPACT_DEFAULTS.watch] };
  assert.equal(docImpact({ files: [f("package.json")], body: "", author: "x", config }).ok, false);
  assert.equal(docImpact({ files: [f("package.json"), f("README.md")], body: "", author: "x", config }).ok, true);
  assert.deepEqual(JSON.parse(docImpactConfig({ doc_impact: { watch: config.watch } })).watch, config.watch);
});

test("config: a repo's lists replace the defaults", () => {
  const config = { watch: ["src/routes/**"], docs: ["docs/api.md"], notDocs: [] };
  assert.equal(docImpact({ files: [f("Dockerfile")], body: "", author: "x", config }).ok, true, "Dockerfile no longer watched");
  assert.equal(docImpact({ files: [f("src/routes/a.ts")], body: "", author: "x", config }).ok, false);
  assert.equal(docImpact({ files: [f("src/routes/a.ts"), f("README.md")], body: "", author: "x", config }).ok, false, "README is no longer a doc");
  assert.equal(docImpact({ files: [f("src/routes/a.ts"), f("docs/api.md")], body: "", author: "x", config }).ok, true);
});

// ---- the workflow -------------------------------------------------------------------------------------------------------

function workflowScript(text = TEMPLATE) {
  const m = text.match(/\n {10}script: \|\n((?: {12}.*\n|\n)+)/);
  assert.ok(m, "the workflow has a script block");
  return m[1].replace(/^ {12}/gm, "");
}
const embedded = (text, name) => text.match(new RegExp(`// BEGIN ${name}\\n([\\s\\S]*?)// END ${name}\\n`))[1];

test("workflow: the docImpact block is a verbatim copy of scripts/doc-impact.mjs", () => {
  assert.equal(embedded(workflowScript(), "docImpact"), embedded(SCRIPT, "docImpact").replace(/^export /gm, ""));
});

test("workflow: SHA pin, read-only permissions, the PR events with edited, a stable job name, no checkout or secrets", () => {
  const refs = usesRefs(TEMPLATE);
  assert.deepEqual(refs.map((u) => u.action), ["actions/github-script"]);
  for (const u of refs) { assert.ok(isSha(u.ref)); assert.match(u.comment, /^ # v\d+\.\d+\.\d+$/); }
  assert.match(TEMPLATE, /^on:\n {2}pull_request:\n(?: {4}#.*\n)* {4}types: \[opened, synchronize, reopened, edited, ready_for_review\]\npermissions: \{\}\n/m);
  assert.match(TEMPLATE, /^ {2}doc-impact:\n(?: {4}#.*\n)* {4}name: Doc impact check\n {4}runs-on: \$\{\{ fromJSON\(vars\.CI_RUNS_ON \|\| '"ubuntu-latest"'\) \}\}\n {4}permissions:\n {6}contents: read\n {6}pull-requests: read\n {4}steps:\n/m);
  const code = TEMPLATE.replace(/^\s*#.*$/gm, "");
  assert.ok(!/:\s*write\b|pull_request_target|secrets\.|actions\/checkout/.test(code));
  assert.ok(!code.replace(/^ {4}runs-on: \$\{\{ fromJSON\(vars\.CI_RUNS_ON \|\| '"ubuntu-latest"'\) \}\}$/m, "").includes("${{"), "no GitHub expression but the CI-9 runner selection");
  assert.match(TEMPLATE, /^ {12}const CONFIG = \{\{doc_impact_config\}\};$/m);
});

test("manifest: the workflow (repo-owned refs), the charter seed and the skill", () => {
  const by = (id) => MANIFEST.files.find((x) => x.id === id);
  assert.deepEqual(by("doc-impact"), { id: "doc-impact", src: SRC, dest: DEST, mode: "replace", refs: "repo" });
  assert.deepEqual(by("charter"), { id: "charter", src: "templates/CHARTER.md", dest: "docs/CHARTER.md", mode: "seed" });
  assert.deepEqual(by("skill-docs-drift-sweep"), { id: "skill-docs-drift-sweep", src: "skills/docs-drift-sweep/SKILL.md", dest: ".claude/skills/docs-drift-sweep/SKILL.md", mode: "replace" });
});

async function runScript({ files, error, changed = files ? files.length : 0, body = "", login = "someone", config = CFG }) {
  const out = { errors: [], info: [], failed: [], pages: [] };
  const github = {
    rest: { pulls: { listFiles: Symbol("listFiles") } },
    paginate: async (fn, args) => { out.pages.push([fn, args]); if (error) throw error; return files; },
  };
  const core = { error: (m) => out.errors.push(m), info: (m) => out.info.push(m), setFailed: (m) => out.failed.push(m) };
  const context = { repo: { owner: "octo", repo: "demo" }, payload: { pull_request: { number: 7, changed_files: changed, body, user: { login } } } };
  const script = workflowScript().replace("{{doc_impact_config}}", JSON.stringify(config));
  await new AsyncFunction("github", "context", "core", script)(github, context, core);
  return { ...out, github };
}

test("script: a passing PR does not fail and asks for the files of the right PR", async () => {
  const r = await runScript({ files: [f("Dockerfile"), f("README.md")] });
  assert.deepEqual(r.failed, []);
  assert.deepEqual(r.errors, []);
  assert.equal(r.pages[0][0], r.github.rest.pulls.listFiles);
  assert.deepEqual(r.pages[0][1], { owner: "octo", repo: "demo", pull_number: 7, per_page: 100 });
});

test("script: a failing PR fails with one annotation per reason", async () => {
  const r = await runScript({ files: [f(CHARTER_PATH), f("Dockerfile")] });
  assert.equal(r.errors.length, 2);
  assert.equal(r.failed.length, 1);
  assert.match(r.failed[0], /^Doc impact check failed: 2 problem\(s\)\./);
});

test("script: the waiver in the PR body passes; a null body is handled", async () => {
  assert.deepEqual((await runScript({ files: [f("Dockerfile")], body: "Docs: none - test-only dependency bump" })).failed, []);
  assert.equal((await runScript({ files: [f("Dockerfile")], body: null })).failed.length, 1);
});

test("script: an incomplete file list fails, never passes", async () => {
  const r = await runScript({ files: [f("src/a.ts")], changed: 3001 });
  assert.deepEqual(r.failed, ["Doc impact check could not list every file: got 1 of 3001. Unchecked is a failure, not a pass."]);
});

test("script: an API error fails loudly", async () => {
  const r = await runScript({ error: Object.assign(new Error("boom"), { status: 502 }) });
  assert.deepEqual(r.failed, ["Doc impact check could not list the PR's files (HTTP 502). Unchecked is a failure, not a pass."]);
  const r2 = await runScript({ error: new Error("network") });
  assert.match(r2.failed[0], /\(HTTP error\)/);
});

test("script: a Dependabot PR passes with a notice", async () => {
  const r = await runScript({ files: [f("Dockerfile")], login: "dependabot[bot]" });
  assert.deepEqual(r.failed, []);
  assert.match(r.info[0], /skipped/);
});

// ---- sync ---------------------------------------------------------------------------------------------------------------

test("sync: config defaults render into the workflow; a repo's lists replace them", () => {
  assert.deepEqual(JSON.parse(docImpactConfig({})), DOC_IMPACT_DEFAULTS);
  const mixed = JSON.parse(docImpactConfig({ doc_impact: { watch: ["src/routes/**"] } }));
  assert.deepEqual(mixed, { ...DOC_IMPACT_DEFAULTS, watch: ["src/routes/**"] });
  assert.deepEqual(JSON.parse(docImpactConfig({ doc_impact: { notDocs: [] } })).notDocs, []);

  const repo = nodeRepo();
  assert.equal(sync(repo, ["--init"]).code, 0);
  assert.match(readF(repo, DEST), new RegExp(`const CONFIG = ${JSON.stringify(DOC_IMPACT_DEFAULTS).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")};`));
  const cfg = JSON.parse(readF(repo, ".conventions.json"));
  cfg.doc_impact = { watch: ["src/routes/**", "openapi.yaml"] };
  write(repo, ".conventions.json", JSON.stringify(cfg));
  const r = sync(repo);
  assert.equal(r.code, 0, r.out);
  assert.match(readF(repo, DEST), /const CONFIG = \{"watch":\["src\/routes\/\*\*","openapi\.yaml"\],"docs":/);
  assert.equal(sync(repo, ["--check"]).code, 0);
});

test("sync: invalid doc_impact config exits 3 with the reason", () => {
  for (const [bad, msg] of [
    [[], /doc_impact must be an object/],
    [null, /doc_impact must be an object/],
    ["docs/**", /doc_impact must be an object/],
    [{ watch: "package.json" }, /doc_impact\.watch must be a list of path globs/],
    [{ docs: [""] }, /doc_impact\.docs must be a list/],
    [{ docs: ["a\nb"] }, /doc_impact\.docs must be a list/],
    [{ watch: [1] }, /doc_impact\.watch must be a list/],
    [{ watch: ["${{ github.token }}"] }, /doc_impact\.watch must be a list/],
    [{ docs: [] }, /doc_impact\.docs must name at least one doc path/],
    [{ paths: ["x"] }, /doc_impact\.paths is not a known key/],
  ]) {
    assert.throws(() => docImpactConfig({ doc_impact: bad }), msg, JSON.stringify(bad));
    const repo = nodeRepo();
    assert.equal(sync(repo, ["--init"]).code, 0);
    const cfg = JSON.parse(readF(repo, ".conventions.json"));
    cfg.doc_impact = bad;
    write(repo, ".conventions.json", JSON.stringify(cfg));
    const r = sync(repo);
    assert.equal(r.code, 3, JSON.stringify(bad));
    assert.match(r.out, msg);
  }
});

test("sync: the charter seed is created once with the project name and never overwritten", () => {
  const repo = nodeRepo();
  assert.equal(sync(repo, ["--init"]).code, 0);
  const charter = readF(repo, "docs/CHARTER.md");
  assert.match(charter, /^# Charter: demo-app\n/);
  for (const h of ["## Purpose", "## Who it serves", "## In scope", "## Non-goals", "## Healthy looks like", "## Amendments"]) assert.ok(charter.includes(`\n${h}\n`), h);
  assert.match(charter, /its own `docs\(charter\):` PR/);
  write(repo, "docs/CHARTER.md", "# Charter: demo-app\n\n## Purpose\n\nOwned by the repo.\n");
  const r = sync(repo);
  assert.equal(r.code, 0);
  assert.match(r.out, /OK\s+docs\/CHARTER\.md\s+\(seed exists\)/);
  assert.equal(readF(repo, "docs/CHARTER.md"), "# Charter: demo-app\n\n## Purpose\n\nOwned by the repo.\n");
  assert.equal(sync(repo, ["--check"]).code, 0);
});

test("sync: skipping doc-impact or charter skips only that file", () => {
  for (const [id, dest] of [["doc-impact", DEST], ["charter", "docs/CHARTER.md"]]) {
    const repo = nodeRepo();
    write(repo, ".conventions.json", JSON.stringify({ profile: "node-web", project: { name: "demo-app", summary: "x" }, commands: {}, skip: [id] }));
    const r = sync(repo);
    assert.equal(r.code, 0, r.out);
    assert.ok(!fs.existsSync(path.join(repo, dest)), `${id} not written`);
    assert.ok(fs.existsSync(path.join(repo, id === "charter" ? DEST : "docs/CHARTER.md")), "the other one still is");
  }
});

test("sync: the rule lines, review lines, PR template section, spec README and skill reach a new repo", () => {
  const repo = nodeRepo();
  assert.equal(sync(repo, ["--init"]).code, 0);
  const agents = readF(repo, "AGENTS.md");
  const block = (id) => agents.match(new RegExp(`<!-- conventions:begin ${id} -->([\\s\\S]*?)<!-- conventions:end ${id} -->`))[1];
  const core = block("agents-core");
  assert.match(core, /with a "Charter fit" line naming the goal in `docs\/CHARTER\.md` it serves/);
  assert.match(core, /Read `docs\/CHARTER\.md` before planning\. Work that falls under a non-goal, or outside the stated scope, stops and asks the owner\. Never edit the charter in a feature PR/);
  assert.match(core, /If the charter is still TODO, say so in the PR; do not invent one\./);
  assert.match(core, /or says `Docs: none - <reason>` in its description\. The doc impact check enforces this\./);
  const review = block("agents-review");
  const p1 = review.split("Also check:")[0];
  assert.match(p1, /- A change that does something `docs\/CHARTER\.md` lists as a non-goal, or a PR that edits the charter together with other files\./);
  assert.match(review.split("Also check:")[1], /- A behavior change that the README, `docs\/` or this file now describe wrongly/);
  assert.match(review.split("Also check:")[1], /- Work outside the scope in `docs\/CHARTER\.md` that the PR does not call out\./);
  assert.match(readF(repo, ".github/pull_request_template.md"), /## Docs\n\n<!-- [^\n]*-->\n\n## Risk/);
  assert.match(readF(repo, "docs/specs/README.md"), /charter fit/);
  const skill = readF(repo, ".claude/skills/docs-drift-sweep/SKILL.md");
  assert.match(skill, /^---\nname: docs-drift-sweep\ndescription: .+\n---\n/);
  for (const s of ["## Docs mode", "## Charter mode", "Reviewed up to: <sha", "Never edit `docs/CHARTER.md` in it", "docs(charter): first draft"]) assert.ok(skill.includes(s), s);
  assert.equal(sync(repo, ["--check"]).code, 0);
});
