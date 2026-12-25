// node --test test/*.test.mjs
// STANDARD CI-9, runner selection (1.13.0). Every job in every synced workflow template runs on
//   runs-on: ${{ fromJSON(vars.CI_RUNS_ON || '"ubuntu-latest"') }}
// so a repo or org Actions variable CI_RUNS_ON moves the jobs (["self-hosted","luminon-ci"] for the Luminon runners) and
// no variable means ubuntu-latest. Exceptions (Docker, services or container jobs, release and publish workflows) stay on a
// literal ubuntu-latest with a one-line comment saying why. The list of synced workflows comes from manifest.json, so a new
// workflow template is checked without editing this file.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { evaluate } from "./gh-expression.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");

const EXPR = `fromJSON(vars.CI_RUNS_ON || '"ubuntu-latest"')`;
const RUNS_ON = `runs-on: \${{ ${EXPR} }}`;
const LITERAL = "runs-on: ubuntu-latest";
const LUMINON = '["self-hosted","luminon-ci"]';

const MANIFEST = JSON.parse(read("manifest.json"));
const SYNCED_WORKFLOWS = MANIFEST.files.filter((f) => f.dest.startsWith(".github/workflows/")).map((f) => f.src);

// ---- a small line-based reader for the block-style, 2-space workflows the templates use ------------------------------------

// [{ id, lines: the job's lines after `  id:`, body: the same lines joined }]
function jobs(text) {
  const after = text.split(/^jobs:\n/m)[1];
  if (after === undefined) return [];
  const lines = after.split("\n");
  const out = [];
  for (const line of lines) {
    if (/^\S/.test(line)) break; // the next top-level key ends `jobs:`
    const m = line.match(/^ {2}([A-Za-z0-9_-]+):\s*(#.*)?$/);
    if (m) { out.push({ id: m[1], lines: [] }); continue; }
    if (out.length) out[out.length - 1].lines.push(line);
  }
  return out.map((j) => ({ id: j.id, lines: j.lines, body: j.lines.join("\n") }));
}

// Why a job must stay on a literal ubuntu-latest, or null when it must use the CI_RUNS_ON expression.
function exceptionReason(file, text, job) {
  const code = job.body.replace(/^\s*#.*$/gm, "");
  if (/^ {4}services:/m.test(code)) return "services";
  if (/^ {4}container:/m.test(code)) return "container";
  // Docker as a command or an action, not the word in a file name such as `docker-compose.yml` in a config list.
  if (/\bdocker(?:-compose)?\s+(?:run|build|buildx|compose|pull|push|login|exec|up|start)\b|uses:\s*docker\/|\bsupabase\s+(start|db\b|test\b)/i.test(code)) return "docker";
  const on = (text.match(/^on:.*\n(?:(?: {2,}.*)?\n)*/m) || [""])[0];
  if (/(release|publish)/i.test(path.basename(file)) || /^on:.*\brelease\b/m.test(on) || /^ {2}release:/m.test(on)) return "release";
  if (/\bnpm\s+publish\b|\bgh\s+release\s+create\b|\bchangesets\/action\b|\bsoftprops\/action-gh-release\b/.test(code)) return "release";
  return null;
}

// Problems with one workflow file; [] means it follows CI-9.
function check(file, text) {
  const problems = [];
  const all = jobs(text);
  if (!all.length) problems.push(`${file}: no jobs found`);
  for (const job of all) {
    const at = `${file} job ${job.id}`;
    const runs = job.lines.map((l, i) => [l, i]).filter(([l]) => /^\s*runs-on:/.test(l));
    if (runs.length !== 1) { problems.push(`${at}: ${runs.length} runs-on lines, expected 1`); continue; }
    const [line, i] = runs[0];
    if (!line.startsWith("    runs-on:")) { problems.push(`${at}: runs-on is not a job-level key`); continue; }
    const value = line.trim();
    const comment = i > 0 ? job.lines[i - 1].trim() : "";
    const reason = exceptionReason(file, text, job);
    if (reason) {
      if (value !== LITERAL) problems.push(`${at}: a ${reason} job must use a literal ubuntu-latest, found "${value}"`);
      if (!/^#.*\bCI-9\b.*\S/.test(comment)) problems.push(`${at}: the literal ubuntu-latest needs a one-line CI-9 comment above it saying why`);
    } else {
      if (value !== RUNS_ON) problems.push(`${at}: expected "${RUNS_ON}", found "${value}"`);
      // Owner decision of 2026-12-25: only exception jobs carry a CI-9 comment.
      if (/^#.*\bCI-9\b/.test(comment)) problems.push(`${at}: a normal job has no CI-9 pointer comment above runs-on`);
    }
  }
  return problems;
}

// ---- the synced templates -----------------------------------------------------------------------------------------------

test("the synced workflow list comes from manifest.json and covers every workflow template", () => {
  const templates = fs.readdirSync(path.join(ROOT, "templates")).filter((n) => n.endsWith(".yml") && n !== "dependabot.yml").map((n) => `templates/${n}`).sort();
  assert.deepEqual([...SYNCED_WORKFLOWS].sort(), templates, "every workflow template is synced, and every synced workflow is a template");
  assert.ok(SYNCED_WORKFLOWS.length >= 6, `found ${SYNCED_WORKFLOWS.length} synced workflows`);
});

for (const file of SYNCED_WORKFLOWS) {
  test(`${file}: every job uses the CI-9 runner expression unless it is an allowed exception`, () => {
    const text = read(file);
    assert.deepEqual(check(file, text), []);
    for (const job of jobs(text)) {
      if (exceptionReason(file, text, job)) continue;
      assert.equal(job.lines.filter((l) => l === `    ${RUNS_ON}`).length, 1, `${job.id}: the exact expression, once`);
    }
    assert.ok(!/runs-on:\s*\[|runs-on:\s*\n\s+(group|labels):/.test(text), "no runner group or label list hard-coded in a synced template");
    assert.ok(!/self-hosted|luminon-ci/.test(text.replace(/^\s*#.*$/gm, "")), "the template never names a self-hosted label itself");
  });
}

test("no synced job is an exception today, so every job in every synced workflow uses the expression", () => {
  let n = 0;
  for (const file of SYNCED_WORKFLOWS) {
    const text = read(file);
    for (const job of jobs(text)) {
      assert.equal(exceptionReason(file, text, job), null, `${file} job ${job.id}`);
      n++;
    }
  }
  assert.equal(n, SYNCED_WORKFLOWS.length, "one job per synced workflow (workflow-permissions.test.mjs pins the job ids)");
});

// ---- the expression: default ubuntu-latest, the variable wins ---------------------------------------------------------------

test("the expression is ubuntu-latest when CI_RUNS_ON is unset or empty", () => {
  for (const vars of [{}, { CI_RUNS_ON: "" }, { OTHER: '["x"]' }]) {
    assert.equal(evaluate(EXPR, { vars }), "ubuntu-latest", JSON.stringify(vars));
  }
  assert.equal(evaluate(EXPR, {}), "ubuntu-latest", "no vars context at all");
});

test("CI_RUNS_ON set to the Luminon value selects the self-hosted labels; a quoted string selects one label", () => {
  assert.deepEqual(evaluate(EXPR, { vars: { CI_RUNS_ON: LUMINON } }), ["self-hosted", "luminon-ci"]);
  assert.equal(evaluate(EXPR, { vars: { CI_RUNS_ON: '"ubuntu-latest"' } }), "ubuntu-latest", "the per-repo override back to GitHub-hosted");
  assert.deepEqual(evaluate(EXPR, { vars: { CI_RUNS_ON: '["ubuntu-latest"]' } }), ["ubuntu-latest"]);
});

test("a value that is not JSON fails instead of silently picking a runner", () => {
  for (const v of ["self-hosted", "ubuntu-latest", "[self-hosted, luminon-ci]"]) {
    assert.throws(() => evaluate(EXPR, { vars: { CI_RUNS_ON: v } }), SyntaxError, v);
  }
});

// ---- the checker itself, on synthetic workflows (the real templates have no exception yet) -----------------------------------

const wf = (jobsText, on = "on:\n  pull_request:\n") => `name: demo\n${on}permissions: {}\njobs:\n${jobsText}`;
const job = (id, runsOn, extra = "", comment = "") => `  ${id}:\n${comment ? `    ${comment}\n` : ""}    ${runsOn}\n    steps:\n      - run: echo hi\n${extra}`;
const WHY = "# Literal ubuntu-latest (STANDARD CI-9 exception): supabase start needs Docker.";

test("checker: a normal job on the expression passes; on a literal ubuntu-latest or another runner it fails", () => {
  assert.deepEqual(check("t.yml", wf(job("build", RUNS_ON))), []);
  assert.match(check("t.yml", wf(job("build", LITERAL))).join("\n"), /expected "runs-on: \$\{\{ fromJSON/);
  assert.match(check("t.yml", wf(job("build", "runs-on: [self-hosted, luminon-ci]"))).join("\n"), /expected/);
  assert.match(check("t.yml", wf(job("build", `runs-on: \${{ fromJSON(vars.CI_RUNS_ON || '"ubuntu-22.04"') }}`))).join("\n"), /expected/, "a different default");
  assert.match(check("t.yml", wf(job("build", `runs-on: \${{ fromJSON(vars.RUNNER || '"ubuntu-latest"') }}`))).join("\n"), /expected/, "a different variable");
  assert.match(check("t.yml", wf("  build:\n    steps:\n      - run: echo\n")).join("\n"), /0 runs-on lines/);
  assert.match(check("t.yml", wf(job("build", RUNS_ON, "", "# Runner (STANDARD CI-9): see the README."))).join("\n"), /a normal job has no CI-9 pointer comment/);
  assert.deepEqual(check("t.yml", wf(job("build", RUNS_ON, "", "# Build the app."))), [], "an unrelated comment is fine");
});

test("checker: Docker, Supabase, services and container jobs are exceptions that need a literal ubuntu-latest and a comment", () => {
  const cases = [
    ["docker", "      - run: docker compose up -d\n"],
    ["docker", "      - run: docker-compose up -d\n"],
    ["docker", "      - run: docker build -t app .\n"],
    ["docker", "      - uses: docker/login-action@0123456789abcdef0123456789abcdef01234567 # v3.0.0\n"],
    ["docker", "      - run: npx supabase start\n"],
    ["docker", "      - run: supabase db reset\n"],
    ["services", "    services:\n      postgres:\n        image: postgres:16\n"],
    ["container", "    container:\n      image: node:22\n"],
  ];
  for (const [reason, extra] of cases) {
    const ok = wf(job("db", LITERAL, extra, WHY));
    assert.deepEqual(check("t.yml", ok), [], `${reason} with literal and comment`);
    assert.equal(exceptionReason("t.yml", ok, jobs(ok)[0]), reason);
    assert.match(check("t.yml", wf(job("db", RUNS_ON, extra, WHY))).join("\n"), new RegExp(`a ${reason} job must use a literal ubuntu-latest`));
    assert.match(check("t.yml", wf(job("db", LITERAL, extra))).join("\n"), /needs a one-line CI-9 comment/);
    assert.match(check("t.yml", wf(job("db", LITERAL, extra, "# because"))).join("\n"), /needs a one-line CI-9 comment/, "the comment names CI-9");
  }
});

test("checker: release and publish workflows are exceptions, by file name, trigger or step", () => {
  const rel = [
    ["release.yml", wf(job("ship", LITERAL, "", WHY))],
    ["npm-publish.yml", wf(job("ship", LITERAL, "", WHY))],
    ["tag.yml", wf(job("ship", LITERAL, "", WHY), "on:\n  release:\n    types: [published]\n")],
    ["tag.yml", wf(job("ship", LITERAL, "", WHY), "on: [release]\n")],
    ["ci.yml", wf(job("ship", LITERAL, "      - run: npm publish\n", WHY))],
    ["ci.yml", wf(job("ship", LITERAL, "      - run: gh release create v1.0.0\n", WHY))],
  ];
  for (const [file, text] of rel) {
    assert.equal(exceptionReason(file, text, jobs(text)[0]), "release", file);
    assert.deepEqual(check(file, text), [], file);
    assert.match(check(file, text.replace(LITERAL, RUNS_ON)).join("\n"), /a release job must use a literal ubuntu-latest/, file);
  }
});

test("checker: comments and a word inside another word do not make a job an exception", () => {
  for (const extra of ["      # docker is not used here\n", "      - run: echo dockerfile-lint\n", "      - run: echo prerelease\n", "      - run: echo '[\"Dockerfile\",\"docker-compose.yml\",\"compose.yaml\"]'\n"]) {
    const text = wf(job("build", RUNS_ON, extra));
    assert.equal(exceptionReason("ci.yml", text, jobs(text)[0]), null, extra);
    assert.deepEqual(check("ci.yml", text), []);
  }
});

test("checker: every job in a multi-job workflow is checked, and the expression must be at job level", () => {
  const text = wf(job("a", RUNS_ON) + job("b", LITERAL) + job("c", LITERAL, "    services:\n      redis:\n        image: redis\n", WHY));
  const problems = check("t.yml", text);
  assert.equal(problems.length, 1, problems.join("\n"));
  assert.match(problems[0], /job b: expected/);
  assert.match(check("t.yml", wf(`  a:\n    strategy:\n      matrix:\n        x: [1]\n      ${RUNS_ON}\n    steps:\n      - run: echo\n`)).join("\n"), /not a job-level key/);
});

// ---- the rendered files a repo receives ---------------------------------------------------------------------------------

test("sync renders the expression unchanged into every synced workflow, and the AGENTS.md rule with it", () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "runner-"));
  fs.writeFileSync(path.join(repo, "package.json"), JSON.stringify({ name: "demo-app", scripts: { test: "jest" } }));
  fs.writeFileSync(path.join(repo, "package-lock.json"), "{}");
  const r = spawnSync(process.execPath, [path.join(ROOT, "scripts/sync.mjs"), "--repo", repo, "--init"], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  for (const f of MANIFEST.files.filter((x) => x.dest.startsWith(".github/workflows/"))) {
    const text = fs.readFileSync(path.join(repo, f.dest), "utf8");
    assert.deepEqual(check(f.dest, text), [], f.dest);
  }
  const agents = fs.readFileSync(path.join(repo, "AGENTS.md"), "utf8");
  const core = agents.match(/<!-- conventions:begin agents-core -->([\s\S]*?)<!-- conventions:end agents-core -->/)[1];
  const line = core.split("\n").find((l) => l.startsWith("- Runner selection (STANDARD CI-9): "));
  assert.ok(line, "the agents-core block has the CI-9 line");
  assert.ok(line.includes(`\`${RUNS_ON}\``), "with the exact expression");
  assert.ok(line.includes(`\`${LUMINON}\``), "with the exact Luminon value");
  assert.match(line, /repo variable overrides the org one/);
  assert.match(line, /deleting the variable switches back/);
  assert.match(line, /Docker .*`services:` containers and release or publish workflows stay on a literal `ubuntu-latest`/);
  assert.match(line, /Never set `CI_RUNS_ON` on a public repo .*queue forever.* untrusted fork code\./);
  const review = agents.match(/<!-- conventions:begin agents-review -->([\s\S]*?)<!-- conventions:end agents-review -->/)[1];
  assert.match(review, /`CI_RUNS_ON` runner expression that needs Docker/);
});

// ---- the docs -------------------------------------------------------------------------------------------------------------

test("STANDARD CI-9 and the README section document the variable, the value, precedence, switching back, exceptions and the warnings", () => {
  const std = read("STANDARD.md").split("\n").find((l) => l.startsWith("- **CI-9** Runner selection."));
  assert.ok(std, "STANDARD has CI-9");
  const readme = read("README.md").split(/^## /m).find((s) => s.startsWith("Runner selection\n"));
  assert.ok(readme, "README has a Runner selection section");
  for (const [name, doc] of [["STANDARD", std], ["README", readme]]) {
    assert.ok(doc.includes(`\`${RUNS_ON}\``) || doc.includes(RUNS_ON), `${name}: the expression`);
    assert.ok(doc.includes(LUMINON), `${name}: the Luminon value`);
    assert.match(doc, /repo(sitory)? variable overrides an organi[sz]ation variable/i, `${name}: precedence`);
    assert.match(doc, /delet/i, `${name}: delete to switch back`);
    assert.match(doc, /Docker/, `${name}: Docker exception`);
    assert.match(doc, /`services:`/, `${name}: services exception`);
    assert.match(doc, /release (and|or) publish workflows/i, `${name}: release exception`);
    assert.match(doc, /public repositor/i, `${name}: public repo warning`);
    assert.match(doc, /forever/, `${name}: why public repos break`);
    assert.match(doc, /untrusted fork code/, `${name}: fork warning`);
  }
  assert.match(readme, /gh variable set CI_RUNS_ON --repo OWNER\/REPO --body '\["self-hosted","luminon-ci"\]'/);
  assert.match(readme, /gh variable delete CI_RUNS_ON --repo OWNER\/REPO/);
  assert.match(readme, /--org ORG --visibility private/);
  assert.match(readme, /--body '"ubuntu-latest"'/, "the per-repo override is quoted JSON");
  JSON.parse(LUMINON);
});

test("this repository is public, so its own workflows keep a literal ubuntu-latest with a CI-9 comment", () => {
  const dir = path.join(ROOT, ".github/workflows");
  for (const f of fs.readdirSync(dir).filter((n) => /\.ya?ml$/.test(n))) {
    const text = fs.readFileSync(path.join(dir, f), "utf8");
    assert.ok(!text.replace(/^\s*#.*$/gm, "").includes("CI_RUNS_ON"), `${f} never reads CI_RUNS_ON`);
    for (const j of jobs(text)) {
      const i = j.lines.findIndex((l) => /^ {4}runs-on:/.test(l));
      assert.equal(j.lines[i].trim(), LITERAL, `${f} job ${j.id}`);
      assert.match(j.lines[i - 1], /^ {4}#.*\bCI-9\b.*public/, `${f} job ${j.id}: comment says why`);
    }
  }
});
