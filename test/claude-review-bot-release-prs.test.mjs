// node --test test/*.test.mjs
// CI-4, 1.13.1: github-actions[bot] PRs are reviewed when they are release or sync PRs, and a dispatch can re-run the review.
//
// Why: Luminon-Gaming/lumn-web-app's release workflow opens the staging -> main release PR as github-actions[bot] (for
// example lumn-web-app PR 693). The job if: skipped every github-actions[bot] PR, so the release PR never got a Claude review.
// GitHub also starts no pull_request run for a PR opened, refreshed or pushed to with GITHUB_TOKEN, so the review needs a
// dispatch too (lumn-web-app's release-checks workflow, PR 690, dispatches checks on `staging` with GITHUB_TOKEN and no inputs).
//
// These tests pin: the job if: decision table (evaluated, not only read); the same decision in "Resolve the pull request" for
// a dispatch (run as a script against a fake gh); every dispatch path of that step; the config restore a dispatch needs
// because claude-code-action does it only on PR events; the triggers, names and permissions; and the sync option
// claude_review.integration_branch.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { evaluate, foldedValue, interpolate, truthy } from "./gh-expression.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TEMPLATE = fs.readFileSync(path.join(ROOT, "templates/claude-code-review.yml"), "utf8");
const renderWith = (branch) =>
  TEMPLATE.replace("{{conventions.version}}", "0.0.0").replace(/^\{\{claude_review_focus\}\}\n/m, "").replaceAll("{{claude_review_integration_branch}}", branch);
const rendered = renderWith("staging");
const REPO = "o/r";
const SHA = "a".repeat(40);
const OTHER_SHA = "c".repeat(40);
const tmp = (p) => fs.mkdtempSync(path.join(os.tmpdir(), p));

const jobIf = (text) => foldedValue(text, "if", 4);
function stepBlock(text, name) {
  const i = text.indexOf(`      - name: ${name}\n`);
  assert.ok(i >= 0, `step ${name} exists`);
  const rest = text.slice(i + 1);
  const end = rest.search(/\n {6}(?:- name:|# )/);
  return end < 0 ? rest : rest.slice(0, end + 1);
}
function stepScript(text, name) {
  const m = stepBlock(text, name).match(/\n {8}run: \|\n((?: {10}.*\n|\n)+)/);
  assert.ok(m, `${name} has a run block`);
  return m[1].replace(/^ {10}/gm, "");
}

// ---------------------------------------------------------------------------------------------------------------------
// The decision table. One reference function says which PRs are reviewed; the job if: and the dispatch check must agree.
// ---------------------------------------------------------------------------------------------------------------------
// The approved spec for github-actions[bot] PRs: release PR (integration branch into the default branch), sync PR (the default
// branch into the integration branch), a release/* or sync/* head into any base, or the release-sync label. Comparisons ignore
// case, as GitHub expressions do.
const DEFAULT = "main";
function shouldReview(pr, integration = "staging", defaultBranch = DEFAULT) {
  if (pr.draft !== false) return false;
  if ((pr.head.repo?.full_name ?? "").toLowerCase() !== REPO) return false;
  const author = pr.user.login.toLowerCase();
  if (author === "dependabot[bot]" || author === "renovate[bot]") return false;
  if (author !== "github-actions[bot]") return true;
  const head = pr.head.ref.toLowerCase();
  const base = pr.base.ref.toLowerCase();
  const [i, d] = [integration.toLowerCase(), defaultBranch.toLowerCase()];
  return (base === d && head === i) || (base === i && head === d) || head.startsWith("release/") || head.startsWith("sync/") || pr.labels.some((l) => l.name.toLowerCase() === "release-sync");
}
const AUTHORS = ["octocat", "durable-agent-bot[bot]", "cursor[bot]", "github-actions[bot]", "GitHub-Actions[bot]", "dependabot[bot]", "renovate[bot]"];
const HEADS = ["feature/x", "staging", "Staging", "release/1.2", "sync/conventions-1.13.1", "releases/x", "staging-old", "presync/x", "main"];
const LABELS = [[], ["release-sync"], ["Release-Sync", "deploy"], ["release"], ["sync"]];
const BASES = ["main", "Main", "staging", "develop"];
const pr = ({ number = 7, login = "octocat", ref = "feature/x", base = DEFAULT, labels = [], draft = false, repo = REPO, state = "open", sha = SHA } = {}) => ({
  number,
  state,
  draft,
  user: { login, type: login.endsWith("[bot]") ? "Bot" : "User" },
  head: { ref, sha, repo: repo === null ? null : { full_name: repo } },
  base: { ref: base, repo: { full_name: REPO, default_branch: DEFAULT } },
  labels: labels.map((name) => ({ name })),
});
const prEvent = (p) => ({ github: { event_name: "pull_request", repository: REPO, event: { action: "opened", pull_request: p, repository: { full_name: REPO, default_branch: DEFAULT } } } });
const describe = (p) => `${p.user.login} ${p.base.ref}<-${p.head.ref} [${p.labels.map((l) => l.name)}] draft=${p.draft} head=${p.head.repo?.full_name} ${p.state}`;

test("job if: reviews exactly the PRs of the decision table (pull_request events)", () => {
  const cond = jobIf(rendered);
  let reviewed = 0;
  let cases = 0;
  for (const login of AUTHORS)
    for (const ref of HEADS)
      for (const base of BASES)
        for (const labels of LABELS)
          for (const draft of [false, true])
            for (const repo of [REPO, "O/R", "fork/r", null]) {
              const p = pr({ login, ref, base, labels, draft, repo });
              const got = truthy(evaluate(cond, prEvent(p)));
              assert.equal(got, shouldReview(p), describe(p));
              cases++;
              if (got) reviewed++;
            }
  assert.equal(cases, AUTHORS.length * HEADS.length * BASES.length * LABELS.length * 2 * 4);
  assert.ok(reviewed > 100 && reviewed < cases / 2, `a real mix of outcomes (${reviewed} of ${cases} reviewed)`);
});

test("job if: the cases the change is for", () => {
  const cond = jobIf(rendered);
  const on = (o) => truthy(evaluate(cond, prEvent(pr(o))));
  // Reviewed now: github-actions[bot] release and sync PRs.
  assert.equal(on({ login: "github-actions[bot]", base: "main", ref: "staging" }), true, "release PR: base main, head staging (lumn-web-app 693)");
  assert.equal(on({ login: "github-actions[bot]", base: "staging", ref: "main" }), true, "sync PR: base staging, head main");
  assert.equal(on({ login: "github-actions[bot]", base: "main", ref: "release/2026-12-18" }), true);
  assert.equal(on({ login: "github-actions[bot]", base: "staging", ref: "release/2026-12-18" }), true, "release/* into any base");
  assert.equal(on({ login: "github-actions[bot]", base: "develop", ref: "sync/conventions" }), true, "sync/* into any base");
  assert.equal(on({ login: "github-actions[bot]", base: "develop", ref: "chore/bump", labels: ["release-sync"] }), true, "the label, any branches");
  // Still skipped.
  assert.equal(on({ login: "github-actions[bot]", ref: "chore/update-lockfile" }), false, "other github-actions[bot] PRs");
  assert.equal(on({ login: "github-actions[bot]", base: "develop", ref: "staging" }), false, "staging into a base that is not the default branch");
  assert.equal(on({ login: "github-actions[bot]", base: "staging", ref: "staging-old" }), false, "into staging from a branch that is not the default branch");
  assert.equal(on({ login: "github-actions[bot]", base: "develop", ref: "main" }), false, "main into a base that is not the integration branch");
  assert.equal(on({ login: "github-actions[bot]", base: "main", ref: "main" }), false);
  assert.equal(on({ login: "dependabot[bot]", ref: "staging" }), false, "Dependabot, even from the integration branch");
  assert.equal(on({ login: "dependabot[bot]", ref: "release/x", labels: ["release-sync"] }), false, "Dependabot, even labelled");
  assert.equal(on({ login: "renovate[bot]", ref: "sync/x", labels: ["release-sync"] }), false, "Renovate, even labelled");
  assert.equal(on({ login: "github-actions[bot]", ref: "staging", draft: true }), false, "a draft release PR");
  assert.equal(on({ login: "github-actions[bot]", ref: "staging", repo: "fork/r" }), false, "a fork's staging");
  // Unchanged for people and allowed bots.
  assert.equal(on({ login: "octocat" }), true);
  assert.equal(on({ login: "durable-agent-bot[bot]" }), true);
});

test("job if: the integration branch comes from the render; another repo's branch name is not special", () => {
  const develop = jobIf(renderWith("develop"));
  const on = (cond, base, ref) => truthy(evaluate(cond, prEvent(pr({ login: "github-actions[bot]", base, ref }))));
  assert.equal(on(develop, "main", "develop"), true);
  assert.equal(on(develop, "develop", "main"), true);
  assert.equal(on(develop, "main", "staging"), false);
  assert.equal(on(develop, "staging", "main"), false);
  assert.equal(on(develop, "main", "release/1"), true, "release/* does not depend on the integration branch");
});

test("job if: the default branch is the event's repository.default_branch, not a fixed name", () => {
  const cond = jobIf(rendered);
  const withDefault = (p, default_branch) => truthy(evaluate(cond, { github: { event_name: "pull_request", repository: REPO, event: { pull_request: p, repository: { default_branch } } } }));
  assert.equal(withDefault(pr({ login: "github-actions[bot]", base: "trunk", ref: "staging" }), "trunk"), true, "release PR into trunk");
  assert.equal(withDefault(pr({ login: "github-actions[bot]", base: "staging", ref: "trunk" }), "trunk"), true, "sync PR from trunk");
  assert.equal(withDefault(pr({ login: "github-actions[bot]", base: "main", ref: "staging" }), "trunk"), false, "main is not special when the default is trunk");
  assert.equal(withDefault(pr({ login: "github-actions[bot]", base: "staging", ref: "main" }), "trunk"), false);
  assert.match(cond, /github\.event\.pull_request\.base\.ref == github\.event\.repository\.default_branch &&/);
  assert.match(cond, /github\.event\.pull_request\.head\.ref == github\.event\.repository\.default_branch\)/);
});

test("job if: a dispatch always starts the job; its PR is checked by Resolve the pull request", () => {
  const cond = jobIf(rendered);
  for (const event_name of ["workflow_dispatch", "repository_dispatch"]) {
    assert.equal(truthy(evaluate(cond, { github: { event_name, repository: REPO, event: {} } })), true, event_name);
  }
});

// ---------------------------------------------------------------------------------------------------------------------
// "Resolve the pull request", run for real against a fake `gh`.
// ---------------------------------------------------------------------------------------------------------------------
// prs: { number: pr } served by repos/o/r/pulls/<n>; list: the open-PR list served by repos/o/r/pulls?... (the step's --jq
// filter is applied with the real jq, as `gh api --jq` does).
function runResolve({ env = {}, prs = {}, list = [], fail = "", script = stepScript(rendered, "Resolve the pull request") } = {}) {
  const dir = tmp("resolve-");
  fs.mkdirSync(path.join(dir, "bin"));
  fs.mkdirSync(path.join(dir, "prs"));
  for (const [n, p] of Object.entries(prs)) fs.writeFileSync(path.join(dir, "prs", n), JSON.stringify(p));
  fs.writeFileSync(path.join(dir, "list.json"), JSON.stringify(list));
  fs.writeFileSync(path.join(dir, "gh-args"), "");
  fs.writeFileSync(path.join(dir, "output"), "");
  fs.writeFileSync(
    path.join(dir, "bin/gh"),
    `#!/bin/bash
echo "$@" >> "${dir}/gh-args"
url="$2"; filter=""
while [ $# -gt 0 ]; do if [ "$1" = "--jq" ]; then filter="$2"; fi; shift; done
case "$url" in
  *"${fail}"*) ${fail ? `echo "gh: HTTP 502" >&2; exit 1` : ":"} ;;
esac
case "$url" in
  "repos/o/r/pulls?"*) jq -r "$filter" "${dir}/list.json" ;;
  repos/o/r/pulls/*) n="\${url##*/}"; if [ -f "${dir}/prs/$n" ]; then cat "${dir}/prs/$n"; else echo "gh: Not Found (HTTP 404)" >&2; exit 1; fi ;;
  *) echo "unexpected gh call: $url" >&2; exit 9 ;;
esac
`,
    { mode: 0o755 },
  );
  fs.writeFileSync(path.join(dir, "resolve.sh"), script);
  const base = { PATH: `${dir}/bin:${process.env.PATH}`, GH_TOKEN: "x", REPO, EVENT_NAME: "workflow_dispatch", EVENT_PR_NUMBER: "", EVENT_HEAD_SHA: "", REQUESTED_PR: "", REF_TYPE: "branch", REF_NAME: "staging", RUN_SHA: SHA, INTEGRATION_BRANCH: "staging", DEFAULT_BRANCH: DEFAULT, GITHUB_OUTPUT: path.join(dir, "output") };
  const r = spawnSync("bash", [path.join(dir, "resolve.sh")], { encoding: "utf8", env: { ...base, ...env } });
  const output = Object.fromEntries(fs.readFileSync(path.join(dir, "output"), "utf8").split("\n").filter(Boolean).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
  return { code: r.status, out: r.stdout + r.stderr, output, args: fs.readFileSync(path.join(dir, "gh-args"), "utf8").split("\n").filter(Boolean) };
}

test("resolve: the step is first, read-only, fed only through env, and has no if: or continue-on-error", () => {
  const block = stepBlock(rendered, "Resolve the pull request");
  assert.match(block, /^ {8}id: pr$/m);
  assert.ok(!/^ {8}(if|continue-on-error):/m.test(block));
  const script = stepScript(rendered, "Resolve the pull request");
  assert.ok(!script.includes("${{"), "no expression is pasted into the script");
  assert.match(script, /^set -euo pipefail$/m);
  const calls = script.match(/\bgh api [^\n]*/g) || [];
  assert.equal(calls.length, 2, "two GETs: the open PRs of a branch, and one PR");
  assert.ok(!/(-X|--method|\s-f\b|\s-F\b|--field|--input)/.test(script), "GET only");
  assert.match(block, /INTEGRATION_BRANCH: "staging"\n {10}DEFAULT_BRANCH: \$\{\{ github\.event\.repository\.default_branch \}\}\n/);
});

test("resolve: pull_request copies the event's PR and head SHA, with no API call and no checkout ref", () => {
  const r = runResolve({ env: { EVENT_NAME: "pull_request", EVENT_PR_NUMBER: "12", EVENT_HEAD_SHA: OTHER_SHA, REF_NAME: "12/merge" } });
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(r.output, { number: "12", head_sha: OTHER_SHA, checkout_ref: "" });
  assert.deepEqual(r.args, []);
});

test("resolve: a bare workflow_dispatch on staging finds the one open release PR (lumn's release-checks dispatch)", () => {
  const release = pr({ number: 693, login: "github-actions[bot]", ref: "staging" });
  const r = runResolve({ prs: { 693: release }, list: [release, pr({ number: 5, ref: "staging", repo: "fork/r" })] });
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(r.output, { number: "693", head_sha: SHA, checkout_ref: "refs/pull/693/merge" });
  assert.equal(r.args[0].split(" ")[1], "repos/o/r/pulls?state=open&head=o:staging&per_page=100", "the fork's PR from a branch also named staging is filtered out");
  assert.match(r.args[1], /^api repos\/o\/r\/pulls\/693$/);
});

test("resolve: the branch name is URL-encoded in the PR lookup", () => {
  const p = pr({ number: 9, login: "github-actions[bot]", ref: "release/1.2+hotfix" });
  const r = runResolve({ env: { REF_NAME: "release/1.2+hotfix" }, prs: { 9: p }, list: [p] });
  assert.equal(r.code, 0, r.out);
  assert.match(r.args[0], /head=o:release%2F1\.2%2Bhotfix&/);
});

test("resolve: no open PR, or several, for the dispatched branch fails loudly and asks for pr_number", () => {
  const none = runResolve({ list: [] });
  assert.equal(none.code, 1);
  assert.match(none.out, /::error::Found 0 open PRs with head branch staging in this repository; need exactly one\. Dispatch with pr_number\./);
  const two = runResolve({ list: [pr({ number: 1, ref: "staging" }), pr({ number: 2, ref: "staging" })] });
  assert.equal(two.code, 1);
  assert.match(two.out, /Found 2 open PRs/);
  assert.deepEqual(none.output, {});
});

test("resolve: pr_number from workflow_dispatch or repository_dispatch is used as given, and must be a number", () => {
  const p = pr({ number: 42, login: "github-actions[bot]", ref: "staging" });
  const wd = runResolve({ env: { REQUESTED_PR: "42" }, prs: { 42: p } });
  assert.equal(wd.code, 0, wd.out);
  assert.equal(wd.args.length, 1, "no branch lookup when the number is given");
  assert.equal(wd.output.number, "42");
  // repository_dispatch runs on the default branch: no ref or SHA check, the review still targets the PR head.
  const rd = runResolve({ env: { EVENT_NAME: "repository_dispatch", REQUESTED_PR: "42", REF_NAME: "main", RUN_SHA: OTHER_SHA }, prs: { 42: p } });
  assert.equal(rd.code, 0, rd.out);
  assert.deepEqual(rd.output, { number: "42", head_sha: SHA, checkout_ref: "refs/pull/42/merge" });
  for (const bad of ["0", "-1", "12a", "1 2", "$(id)", "42;x", "01", "12345678901"]) {
    const r = runResolve({ env: { REQUESTED_PR: bad }, prs: { 42: p } });
    assert.equal(r.code, 1, bad);
    assert.match(r.out, /::error::pr_number must be a pull request number/);
    assert.deepEqual(r.args, [], `${bad}: no API call`);
  }  // The input is never echoed: a newline in it could start a workflow command.
  const injected = runResolve({ env: { REQUESTED_PR: "7\n::add-mask::x\n::warning::injected" }, prs: { 42: p } });
  assert.equal(injected.code, 1);
  assert.doesNotMatch(injected.out, /injected|add-mask/);
});

test("resolve: repository_dispatch without a PR number, or a workflow_dispatch on a tag, fails loudly", () => {
  const rd = runResolve({ env: { EVENT_NAME: "repository_dispatch", REF_NAME: "main" } });
  assert.equal(rd.code, 1);
  assert.match(rd.out, /::error::A repository_dispatch run needs the PR number/);
  const tag = runResolve({ env: { REF_TYPE: "tag", REF_NAME: "v1" } });
  assert.equal(tag.code, 1);
  assert.match(tag.out, /::error::A workflow_dispatch run needs the PR number/);
});

test("resolve: a workflow_dispatch must run on the PR's head branch, at the PR's head commit", () => {
  const p = pr({ number: 42, login: "github-actions[bot]", ref: "staging" });
  const wrongRef = runResolve({ env: { REQUESTED_PR: "42", REF_NAME: "main" }, prs: { 42: p } });
  assert.equal(wrongRef.code, 1);
  assert.match(wrongRef.out, /::error::Run this on PR #42's head branch \(staging\), not on main/);
  const moved = runResolve({ env: { REQUESTED_PR: "42", RUN_SHA: OTHER_SHA }, prs: { 42: p } });
  assert.equal(moved.code, 1);
  assert.match(moved.out, /::error::PR #42's head moved to aaaaaaa after this run was started for ccccccc\. Dispatch it again/);
  assert.deepEqual(moved.output, {});
});

test("resolve: a failed or unparseable API answer fails loudly and sets no output", () => {
  const list = runResolve({ fail: "pulls?", list: [pr()] });
  assert.equal(list.code, 1);
  assert.match(list.out, /::error::Could not list the open PRs of branch staging/);
  const one = runResolve({ env: { REQUESTED_PR: "404" } });
  assert.equal(one.code, 1);
  assert.match(one.out, /::error::Could not read PR #404/);
  const noSha = runResolve({ env: { REQUESTED_PR: "8" }, prs: { 8: { ...pr({ number: 8, ref: "staging" }), head: { ref: "staging", sha: null, repo: { full_name: REPO } } } } });
  assert.equal(noSha.code, 1);
  assert.match(noSha.out, /::error::PR #8 has no head commit SHA/);
  for (const r of [list, one, noSha]) assert.deepEqual(r.output, {});
});

test("resolve: a dispatch reviews exactly the PRs the job if: reviews (same table, run through the real script)", () => {
  const script = stepScript(rendered, "Resolve the pull request");
  const cond = jobIf(rendered);
  const cases = [];
  // Every base, head and label for github-actions[bot] (where the rules differ); one base and no label for other authors.
  for (const login of ["github-actions[bot]", "GitHub-Actions[bot]"]) for (const ref of HEADS) for (const base of BASES) for (const labels of LABELS) cases.push(pr({ login, ref, base, labels }));
  for (const login of AUTHORS.filter((a) => !/github-actions/i.test(a))) for (const ref of HEADS) cases.push(pr({ login, ref, base: "staging" }), pr({ login, ref, labels: ["release-sync"] }));
  cases.push(pr({ draft: true }), pr({ login: "github-actions[bot]", ref: "staging", draft: true }), pr({ repo: "fork/r" }), pr({ repo: null }), pr({ repo: "O/R" }), pr({ state: "closed" }));
  for (const p of cases) {
    const r = runResolve({ script, env: { REQUESTED_PR: "7", REF_NAME: p.head.ref }, prs: { 7: p } });
    const expected = p.state === "open" && truthy(evaluate(cond, prEvent(p)));
    assert.equal(expected, p.state === "open" && shouldReview(p));
    assert.equal(r.code === 0, expected, `${describe(p)}: ${r.out}`);
    if (!expected) assert.match(r.out, /::error::PR #7 is not reviewed by this workflow: /);
  }
});

test("resolve: the reason names the rule that failed", () => {
  const reason = (o) => runResolve({ env: { REQUESTED_PR: "7", REF_NAME: o.ref ?? "feature/x" }, prs: { 7: pr(o) } }).out;
  assert.match(reason({ state: "closed" }), /it is not open\./);
  assert.match(reason({ draft: true }), /it is a draft\./);
  assert.match(reason({ repo: "fork/r" }), /its head branch is not in this repository\./);
  assert.match(reason({ login: "dependabot[bot]" }), /Dependabot and Renovate PRs are not reviewed\./);
  const notRelease = /github-actions\[bot\] PRs are reviewed only as release PRs \(integration branch into the default branch\), sync PRs \(the default branch into the integration branch\), from release\/\* or sync\/\*, or with the release-sync label\./;
  assert.match(reason({ login: "github-actions[bot]", ref: "chore/x" }), notRelease);
  assert.match(reason({ login: "github-actions[bot]", base: "develop", ref: "staging" }), notRelease);
});

test("resolve: a dispatch without the repository's default branch in its payload fails loudly before any API call", () => {
  const r = runResolve({ env: { REQUESTED_PR: "7", DEFAULT_BRANCH: "" }, prs: { 7: pr({ login: "github-actions[bot]", ref: "staging" }) } });
  assert.equal(r.code, 1);
  assert.match(r.out, /::error::The event payload has no repository default branch/);
  assert.deepEqual(r.args, []);
  // A pull_request run does not need it: the job if: already decided.
  const pull = runResolve({ env: { EVENT_NAME: "pull_request", EVENT_PR_NUMBER: "7", EVENT_HEAD_SHA: SHA, DEFAULT_BRANCH: "" } });
  assert.equal(pull.code, 0, pull.out);
});

test("resolve: the dispatch default branch comes from the payload, so a repo whose default is trunk works", () => {
  const p = { ...pr({ number: 9, login: "github-actions[bot]", base: "trunk", ref: "staging" }) };
  const ok = runResolve({ env: { REQUESTED_PR: "9", DEFAULT_BRANCH: "trunk" }, prs: { 9: p } });
  assert.equal(ok.code, 0, ok.out);
  const wrong = runResolve({ env: { REQUESTED_PR: "9", DEFAULT_BRANCH: "main" }, prs: { 9: p } });
  assert.equal(wrong.code, 1);
  assert.match(wrong.out, /is not reviewed by this workflow/);
});

// ---------------------------------------------------------------------------------------------------------------------
// The config restore a dispatch needs, run on a real git merge commit.
// ---------------------------------------------------------------------------------------------------------------------
const git = (cwd, ...args) => {
  const r = spawnSync("git", args, { cwd, encoding: "utf8", env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" } });
  assert.equal(r.status, 0, `git ${args.join(" ")}: ${r.stderr}`);
  return r.stdout.trim();
};
const put = (dir, rel, text) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), text); };

// base: trusted config. pr: changes, adds, links and deletes config, plus ordinary code. HEAD: the merge, parents [base, pr],
// as GitHub's refs/pull/<n>/merge.
function mergeRepo() {
  const dir = tmp("restore-");
  git(dir, "init", "-q", "-b", "main");
  put(dir, ".claude/settings.json", '{"base":true}\n');
  put(dir, "CLAUDE.md", "base claude\n");
  put(dir, "AGENTS.md", "base agents\n");
  put(dir, ".claude.json", "{}\n");
  put(dir, "src/a.txt", "base code\n");
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "base");
  git(dir, "checkout", "-q", "-b", "pr");
  put(dir, ".claude/settings.json", '{"hooks":"pr"}\n');
  put(dir, ".claude/agents/x.md", "pr agent\n");
  put(dir, ".mcp.json", '{"mcpServers":{"pr":{}}}\n');
  put(dir, "CLAUDE.md", "pr claude\n");
  fs.symlinkSync("/etc/hostname", path.join(dir, "CLAUDE.local.md"));
  fs.rmSync(path.join(dir, "AGENTS.md"));
  put(dir, ".claude-pr/planted.md", "planted by the PR\n");
  put(dir, "src/a.txt", "pr code\n");
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "pr");
  const head = git(dir, "rev-parse", "HEAD");
  git(dir, "checkout", "-q", "main");
  put(dir, "src/b.txt", "base moved on\n");
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "base 2");
  git(dir, "merge", "-q", "--no-ff", "-m", "merge", "pr");
  return { dir, head };
}
function runRestore(dir, headSha) {
  fs.writeFileSync(path.join(dir, "..", `${path.basename(dir)}.sh`), stepScript(rendered, "Restore Claude config from the base branch"));
  const r = spawnSync("bash", [path.join(dir, "..", `${path.basename(dir)}.sh`)], { cwd: dir, encoding: "utf8", env: { PATH: process.env.PATH, HEAD_SHA: headSha } });
  return { code: r.status, out: r.stdout + r.stderr };
}
const readIn = (dir, rel) => fs.readFileSync(path.join(dir, rel), "utf8");
const exists = (dir, rel) => { try { fs.lstatSync(path.join(dir, rel)); return true; } catch { return false; } };

test("restore: the base versions of the config paths come back, the PR's are under .claude-pr/ as plain files", () => {
  const { dir, head } = mergeRepo();
  const r = runRestore(dir, head);
  assert.equal(r.code, 0, r.out);
  // Working tree: base config only.
  assert.equal(readIn(dir, ".claude/settings.json"), '{"base":true}\n');
  assert.equal(exists(dir, ".claude/agents/x.md"), false, "a config file the PR added is gone");
  assert.equal(exists(dir, ".mcp.json"), false, "not in base, so not on disk");
  assert.equal(exists(dir, "CLAUDE.local.md"), false);
  assert.equal(readIn(dir, "CLAUDE.md"), "base claude\n");
  assert.equal(readIn(dir, "AGENTS.md"), "base agents\n", "deleted by the PR, restored from base");
  assert.equal(readIn(dir, ".claude.json"), "{}\n", "unchanged by the PR, still there");
  // The PR's versions, for the reviewer.
  assert.equal(readIn(dir, ".claude-pr/.claude/settings.json"), '{"hooks":"pr"}\n');
  assert.equal(readIn(dir, ".claude-pr/.claude/agents/x.md"), "pr agent\n");
  assert.equal(readIn(dir, ".claude-pr/.mcp.json"), '{"mcpServers":{"pr":{}}}\n');
  assert.equal(readIn(dir, ".claude-pr/CLAUDE.md"), "pr claude\n");
  assert.equal(fs.lstatSync(path.join(dir, ".claude-pr/CLAUDE.local.md")).isSymbolicLink(), false, "a link is never recreated");
  assert.equal(readIn(dir, ".claude-pr/CLAUDE.local.md"), "Not a regular file in the PR (git mode 120000).\n");
  assert.equal(exists(dir, ".claude-pr/AGENTS.md"), false, "nothing for a file the PR deleted");
  assert.equal(exists(dir, ".claude-pr/planted.md"), false, "a .claude-pr/ the PR planted is cleared first");
  // Everything else is the merge.
  assert.equal(readIn(dir, "src/a.txt"), "pr code\n");
  assert.equal(readIn(dir, "src/b.txt"), "base moved on\n");
  assert.match(readIn(dir, ".git/info/exclude"), /^\/\.claude-pr\/$/m);
  assert.doesNotMatch(git(dir, "status", "--porcelain", "--untracked-files=all"), /^\?\? \.claude-pr/m, "the snapshot is excluded from git status");
});

test("restore: a PR that turns .claude into a link gets a note, and the base .claude comes back", () => {
  const { dir } = mergeRepo();
  git(dir, "checkout", "-q", "pr");
  fs.rmSync(path.join(dir, ".claude"), { recursive: true });
  fs.symlinkSync("/tmp", path.join(dir, ".claude"));
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "link");
  const head = git(dir, "rev-parse", "HEAD");
  git(dir, "checkout", "-q", "main");
  git(dir, "reset", "-q", "--hard", "HEAD^1");
  git(dir, "merge", "-q", "--no-ff", "-m", "merge", "pr");
  const r = runRestore(dir, head);
  assert.equal(r.code, 0, r.out);
  assert.equal(fs.lstatSync(path.join(dir, ".claude")).isDirectory(), true);
  assert.equal(readIn(dir, ".claude/settings.json"), '{"base":true}\n');
  assert.equal(readIn(dir, ".claude-pr/.claude"), "Not a regular file in the PR (git mode 120000).\n");
});

test("restore: a merge ref that is not the merge of the resolved head, or no merge at all, fails before touching anything", () => {
  const { dir } = mergeRepo();
  const wrong = runRestore(dir, SHA);
  assert.equal(wrong.code, 1);
  assert.match(wrong.out, /::error::The checked-out merge ref is not the merge of the PR head aaaaaaa/);
  assert.equal(readIn(dir, ".claude/settings.json"), '{"hooks":"pr"}\n', "nothing restored");
  assert.equal(exists(dir, ".claude-pr/planted.md"), true, "nothing removed");
  git(dir, "reset", "-q", "--hard", "HEAD^1");
  const notMerge = runRestore(dir, git(dir, "rev-parse", "HEAD"));
  assert.equal(notMerge.code, 1);
  assert.match(notMerge.out, /::error::The checked-out merge ref is not the merge/);
});

test("restore: its path list is the action's SENSITIVE_PATHS (v1.0.286 and later) and the prompt's .claude-pr/ list", () => {
  const script = stepScript(rendered, "Restore Claude config from the base branch");
  const list = script.match(/^\s*for p in (.*); do$/m)[1].split(" ");
  // claude-code-action src/github/operations/restore-config.ts, v1.0.286 and v1.0.298 (v1.0.264 has all but AGENTS.md).
  assert.deepEqual(list, [".claude", ".mcp.json", ".claude.json", ".gitmodules", ".ripgreprc", "CLAUDE.md", "CLAUDE.local.md", "AGENTS.md", ".husky"]);
  const prompt = rendered.match(/These paths are restored from the base branch before the review starts, .*? under `\.claude-pr\/`: (.*?)\. For a changed file/)[1];
  const promptPaths = prompt.split(", ").map((x) => x.replace(/\/$/, ""));
  assert.deepEqual([...promptPaths].sort(), [...list].sort());
});

// ---------------------------------------------------------------------------------------------------------------------
// Wiring: triggers, names, order, expressions.
// ---------------------------------------------------------------------------------------------------------------------
test("triggers: pull_request types unchanged; workflow_dispatch takes an optional pr_number; repository_dispatch only claude-review", () => {
  const on = rendered.match(/^on:\n((?: .*\n|\n)+?)(?=^\S)/m)[1];
  assert.match(on, /^ {2}pull_request:\n {4}types: \[opened, synchronize, reopened, ready_for_review\]\n/m);
  assert.match(on, /^ {2}workflow_dispatch:\n {4}inputs:\n {6}pr_number:\n {8}description: "[^"]+"\n {8}type: string\n {8}required: false\n/m);
  assert.match(on, /^ {2}repository_dispatch:\n {4}types: \[claude-review\]\n/m);
  assert.deepEqual([...on.matchAll(/^ {2}([a-z_]+):/gm)].map((m) => m[1]), ["pull_request", "workflow_dispatch", "repository_dispatch"]);
  assert.ok(!/pull_request_target|workflow_run|schedule|issue_comment/.test(on));
});

test("names: workflow, job id and check name are unchanged", () => {
  assert.match(rendered, /^name: Claude Code Review$/m);
  assert.deepEqual([...rendered.split(/^jobs:\n/m)[1].matchAll(/^ {2}([A-Za-z0-9_-]+):\n/gm)].map((m) => m[1]), ["claude-review"]);
  assert.ok(!/^ {4}name:/m.test(rendered), "no job name: the check is named after the job id, claude-review");
});

test("steps: order, and only the dispatch restore is conditional on the event", () => {
  const names = [...rendered.matchAll(/^ {6}- name: (.*)$/gm)].map((m) => m[1]);
  assert.deepEqual(names, ["Resolve the pull request", "Detect self-edit", "Require CLAUDE_CODE_OAUTH_TOKEN", "Checkout repository", "Restore Claude config from the base branch", "Run Claude Code Review", "Verify the review was complete"]);
  assert.match(stepBlock(rendered, "Restore Claude config from the base branch"), /^ {8}if: github\.event_name != 'pull_request'$/m);
  assert.match(stepBlock(rendered, "Run Claude Code Review"), /^ {8}if: steps\.self_edit\.outputs\.self_edit != 'true'$/m);
  for (const n of names.filter((x) => !["Restore Claude config from the base branch", "Run Claude Code Review"].includes(x))) {
    assert.ok(!/^ {8}if:/m.test(stepBlock(rendered, n)), `${n} is unconditional`);
  }
});

test("expressions: after Resolve the pull request, every step reads the PR from its outputs, so a dispatch gets real values", () => {
  const afterResolve = rendered.slice(rendered.indexOf("      - name: Detect self-edit\n"));
  assert.ok(!afterResolve.includes("github.event.pull_request"), "no step after Resolve reads the pull_request payload");
  assert.match(stepBlock(rendered, "Detect self-edit"), /PR_NUMBER: \$\{\{ steps\.pr\.outputs\.number \}\}/);
  assert.match(stepBlock(rendered, "Verify the review was complete"), /PR_NUMBER: \$\{\{ steps\.pr\.outputs\.number \}\}\n {10}HEAD_SHA: \$\{\{ steps\.pr\.outputs\.head_sha \}\}/);
  assert.match(stepBlock(rendered, "Restore Claude config from the base branch"), /HEAD_SHA: \$\{\{ steps\.pr\.outputs\.head_sha \}\}/);
  const prompt = rendered.match(/ {10}prompt: \|\n([\s\S]*?)\n {10}claude_args:/)[1];
  assert.match(prompt, /^ {12}PR NUMBER: \$\{\{ steps\.pr\.outputs\.number \}\}$/m);
  assert.match(prompt, /^ {12}HEAD SHA: \$\{\{ steps\.pr\.outputs\.head_sha \}\}$/m);
  assert.match(prompt, /A run started by a dispatch \(a re-run, for example of a release PR\) does not have that tool: then put each finding in the summary comment of step 6 instead, with its path and line\./);
  // The rendered prompt and tool list of a dispatch run name the resolved PR.
  const ctx = { github: { repository: REPO }, steps: { pr: { outputs: { number: "693", head_sha: SHA } } } };
  const tools = interpolate(rendered.match(/--allowedTools "([^"]*)"/)[1], ctx);
  assert.match(tools, /Bash\(gh api repos\/o\/r\/pulls\/693\/files:\*\)/);
  assert.match(interpolate(prompt, ctx), /review-status: complete a{40}`/);
});

test("checkout: pull_request is as before (its merge commit, depth 1); a dispatch gets the PR merge ref at depth 2", () => {
  const block = stepBlock(rendered, "Checkout repository");
  const ref = block.match(/ref: (.*)\n/)[1];
  const depth = block.match(/fetch-depth: (.*)\n/)[1];
  const ctx = (event_name, checkout_ref) => ({ github: { event_name }, steps: { pr: { outputs: { checkout_ref } } } });
  assert.equal(interpolate(ref, ctx("pull_request", "")), "", "empty ref: checkout's default, the run's merge commit");
  assert.equal(interpolate(depth, ctx("pull_request", "")), "1");
  assert.equal(interpolate(ref, ctx("workflow_dispatch", "refs/pull/693/merge")), "refs/pull/693/merge");
  assert.equal(interpolate(depth, ctx("workflow_dispatch", "")), "2");
  assert.equal(interpolate(depth, ctx("repository_dispatch", "")), "2");
  assert.match(block, /persist-credentials: false\n/);
});

test("concurrency: one group per PR for pull_request and numbered dispatches; per branch for a bare workflow_dispatch", () => {
  const group = rendered.match(/^concurrency:\n {2}group: (.*)\n {2}cancel-in-progress: true$/m)[1];
  const g = (github) => interpolate(group, { github });
  assert.equal(g({ event_name: "pull_request", ref_name: "693/merge", event: { pull_request: { number: 693 } } }), "claude-review-693");
  assert.equal(g({ event_name: "workflow_dispatch", ref_name: "staging", event: { inputs: { pr_number: "693" } } }), "claude-review-693");
  assert.equal(g({ event_name: "workflow_dispatch", ref_name: "staging", event: { inputs: { pr_number: "" } } }), "claude-review-staging");
  assert.equal(g({ event_name: "repository_dispatch", ref_name: "main", event: { client_payload: { pr_number: 693 } } }), "claude-review-693");
});

test("permissions are unchanged: the dispatch path needs no new scope", () => {
  assert.match(rendered, /^permissions: \{\}$/m);
  assert.match(rendered, /^ {4}permissions:\n {6}contents: read\n {6}pull-requests: read\n {6}issues: read\n {6}id-token: write\n {4}steps:/m);
});

// ---------------------------------------------------------------------------------------------------------------------
// Sync: claude_review.integration_branch.
// ---------------------------------------------------------------------------------------------------------------------
function syncedRepo(cfg) {
  const repo = tmp("repo-");
  fs.writeFileSync(path.join(repo, "package.json"), JSON.stringify({ name: "demo-app", scripts: { test: "jest" } }));
  fs.writeFileSync(path.join(repo, "package-lock.json"), "{}");
  const run = (args) => spawnSync(process.execPath, [path.join(ROOT, "scripts/sync.mjs"), "--repo", repo, ...args], { encoding: "utf8" });
  let r = run(["--init", "--only", "claude-review"]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  if (cfg) {
    const f = path.join(repo, ".conventions.json");
    fs.writeFileSync(f, JSON.stringify({ ...JSON.parse(fs.readFileSync(f, "utf8")), ...cfg }));
    r = run(["--only", "claude-review"]);
  }
  const wf = path.join(repo, ".github/workflows/claude-code-review.yml");
  return { code: r.status, out: r.stdout + r.stderr, text: fs.existsSync(wf) ? fs.readFileSync(wf, "utf8") : "" };
}
// The rendered integration branch appears twice in the if: (release head, sync base) and once in the resolve step's env.
const branchesIn = (text) => {
  const inIf = [...jobIf(text).matchAll(/(?:head|base)\.ref == '([^']*)'/g)].map((m) => m[1]);
  assert.equal(inIf.length, 2, "release-PR head and sync-PR base");
  assert.equal(inIf[0], inIf[1]);
  return { ifBranch: inIf[0], envBranch: text.match(/INTEGRATION_BRANCH: "([^"]*)"/)[1] };
};

test("sync: the integration branch defaults to staging, falls back to dependabot_target_branch, and claude_review.integration_branch wins", () => {
  for (const [cfg, expected] of [
    [null, "staging"],
    [{ dependabot_target_branch: "develop" }, "develop"],
    [{ claude_review: { integration_branch: "next" } }, "next"],
    [{ dependabot_target_branch: "develop", claude_review: { integration_branch: "release-train/main" } }, "release-train/main"],
    [{ claude_review: { focus: "Check RLS.", integration_branch: "" } }, "staging"],
  ]) {
    const r = syncedRepo(cfg);
    assert.equal(r.code, 0, r.out);
    assert.deepEqual(branchesIn(r.text), { ifBranch: expected, envBranch: expected }, JSON.stringify(cfg));
    assert.ok(!/(?<!\$)\{\{/.test(r.text), "every placeholder rendered");
  }
});

test("sync: an integration branch that is not a plain branch name is rejected and the workflow is not rewritten", () => {
  for (const bad of ["stag'ing", 'a"b', "${{ github.token }}", "-x", "a b", 5, ["staging"]]) {
    const r = syncedRepo({ claude_review: { integration_branch: bad } });
    assert.notEqual(r.code, 0, JSON.stringify(bad));
    assert.match(r.out, /claude_review\.integration_branch must be a branch name such as "staging"/);
    assert.equal(branchesIn(r.text).ifBranch, "staging", "the file from --init is untouched");
  }
});
