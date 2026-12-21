// node --test test/*.test.mjs
// CI-4: a large PR (about 6,000 changed lines, 20 files) must get a complete review, not an "incomplete" one.
//
// Cause, from a failing run (Luminon-Gaming/luminon-bot PR 114, 19 files, 6,290 added lines): the reviewer was told to run
// `gh pr diff` and an unfiltered `gh api .../files --paginate`. Claude Code cuts a Bash result at 30,000 characters
// (BASH_MAX_OUTPUT_LENGTH), and that PR's diff is about 309,000 characters, so the reviewer saw one tenth of it. The review
// itself ran with no turn limit (claude-code-action sets none): the run ended "success" after 7 turns, and the model wrote
// "review-status: incomplete ... only X was read in full". Plain `gh pr view` (and `--comments`) also failed on the action's
// GitHub App token, because gh asks for check-run status through GraphQL by default.
//
// The fix is in the prompt only. These tests pin it: the file list is the checklist, each file is read from the checkout in
// chunks, every gh command in the prompt is filtered or scoped so its output fits under the cut-off, and the completeness
// rule, the verify step, the tool list and the permissions are exactly what they were in 1.9.4.
import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TEMPLATE = fs.readFileSync(path.join(ROOT, "templates/claude-code-review.yml"), "utf8");
const rendered = TEMPLATE.replace("{{conventions.version}}", "0.0.0").replace(/^\{\{claude_review_focus\}\}\n/m, "");
const prompt = rendered.match(/ {10}prompt: \|\n([\s\S]*?)\n {10}claude_args:/)[1];
const N = "${{ steps.pr.outputs.number }}";
const R = "${{ github.repository }}";
const BASH_CUTOFF = 30000; // BASH_MAX_OUTPUT_LENGTH default in Claude Code

const step = (n) => {
  const m = prompt.match(new RegExp(`^ {12}${n}\\. ([\\s\\S]*?)(?=\\n {12}\\d\\. |(?![\\s\\S]))`, "m"));
  assert.ok(m, `step ${n} exists`);
  return m[1];
};
// Every `...` code span in the prompt that starts with gh.
// The two expressions become <N> and <R>, so a command has no spaces except between words.
const ghCommands = [...prompt.matchAll(/`(gh [^`]*)`/g)].map((m) => m[1].replaceAll(N, "<N>").replaceAll(R, "<R>"));
const jqOf = (cmd) => cmd.match(/--jq '([^']*)'/)?.[1];

function jq(program, input) {
  const r = spawnSync("jq", ["-r", program], { input: JSON.stringify(input), encoding: "utf8" });
  assert.equal(r.status, 0, `jq failed on ${program}: ${r.stderr}`);
  return r.stdout;
}

test("the prompt keeps its six steps and says why the diff is not read through Bash", () => {
  assert.deepEqual([...prompt.matchAll(/^ {12}(\d)\. /gm)].map((m) => m[1]), ["1", "2", "3", "4", "5", "6"]);
  const s2 = step(2);
  assert.match(s2, /Do not read the diff through Bash/);
  assert.match(s2, /cut off at about 30,000 characters/);
  assert.match(s2, /`gh pr diff`/);
});

test("step 2: the file list is the checklist, and every file on it is read from the checkout with Read", () => {
  const s2 = step(2);
  assert.match(s2, /`gh pr view [^`]* --json changedFiles,/);
  assert.match(s2, /for the file list, one line per file/);
  assert.match(s2, /it is your checklist/i);
  assert.match(s2, /Its length must equal `changedFiles`/);
  assert.match(s2, /Read every file on the list with the Read tool, from the working directory/);
  assert.match(s2, /merge of this PR into its base branch/);
  assert.match(s2, /Read refuses a file above about 25,000 tokens/);
  assert.match(s2, /`offset` and `limit`/);
  assert.match(s2, /until you have seen its last line/);
  assert.match(s2, /status `removed` is not on disk: use its patch/);
});

test("step 2: files the action restores from the base branch are read under .claude-pr/", () => {
  const s2 = step(2);
  assert.match(s2, /`\.claude-pr\/`/);
  assert.match(s2, /read `\.claude-pr\/<path>`/);
  // The list is the action's SENSITIVE_PATHS (claude-code-action v1.0.286, src/github/operations/restore-config.ts).
  for (const p of ["CLAUDE.md", "CLAUDE.local.md", "AGENTS.md", ".claude/", ".mcp.json", ".claude.json", ".gitmodules", ".ripgreprc", ".husky/"]) {
    assert.ok(s2.includes(p), `${p} is named`);
  }
});

test("step 2: a re-review or a big PR is not a reason to read less", () => {
  const s2 = step(2);
  assert.match(s2, /dozens of tool calls\. That is expected/);
  assert.match(s2, /Do not stop to summarize before then/);
  assert.match(s2, /do not narrow the review to the latest commit or to the findings of earlier reviews because this is a re-review or the PR is big/);
  assert.match(s2, /A partial read is what step 5 reports as incomplete/);
});

test("no gh command in the prompt can print more than the cut-off by itself: each is filtered, paged or scoped", () => {
  assert.ok(ghCommands.length >= 5, "the prompt names its gh commands");
  const named = new Set(["gh api", "gh pr view", "gh pr diff"]); // bare names: "never modify anything with `gh api`", "a `gh pr diff` or plain `gh pr view` that you ran"
  for (const c of ghCommands.filter((x) => !named.has(x))) {
    // Plain `gh pr view N` and `--comments` only appear in the sentence that says they fail; `gh pr diff` only in the one that says not to use it.
    if (/^gh pr view \S+$/.test(c) || /^gh pr view \S+ --comments$/.test(c) || /^gh pr diff$/.test(c) || /^gh pr comment /.test(c)) continue;
    assert.ok(/--json |--jq /.test(c) || /-f per_page=100/.test(c), `unfiltered gh command: ${c}`);
  }
  // gh pr view is only used with --json, outside the sentence that names the failing forms.
  const s2 = step(2), s3 = step(3);
  assert.match(s2, /Plain `gh pr view [^`]*` and `gh pr view [^`]* --comments` also fail on this token: they ask for check-run status through GraphQL/);
  for (const c of ghCommands.filter((x) => x.startsWith("gh pr view"))) {
    if (named.has(c) || /^gh pr view \S+( --comments)?$/.test(c)) continue;
    assert.match(c, / --json /, `gh pr view needs --json: ${c}`);
  }
  assert.ok(ghCommands.some((c) => c.startsWith("gh pr view <N> --json comments --jq ")));
  // No gh api call without a --jq filter or a page size, and every one is PR-scoped (the allowedTools list is unchanged below).
  for (const c of ghCommands.filter((x) => x.startsWith("gh api") && !named.has(x))) {
    assert.ok(/--jq '/.test(c) || /-f per_page=100/.test(c), `gh api without a filter: ${c}`);
    assert.ok(c.startsWith("gh api repos/<R>/pulls/<N>/"), `gh api outside this PR: ${c}`);
  }
});

test("the gh filters keep a 6,000-line, 20-file PR and a busy PR thread under the Bash cut-off", () => {
  const manifestCmd = ghCommands.find((c) => c.includes("@tsv"));
  const oneFileCmd = ghCommands.find((c) => c.includes("select(.filename"));
  const conversationCmd = ghCommands.find((c) => c.startsWith("gh pr view") && c.includes("--json comments"));
  const inlineCmd = ghCommands.find((c) => c.includes("/comments --paginate --jq"));
  for (const [name, c] of Object.entries({ manifestCmd, oneFileCmd, conversationCmd, inlineCmd })) assert.ok(c && jqOf(c), `${name} found`);

  // Fixture shaped like luminon-bot PR 114: 19 files, about 306,000 characters of patch, the biggest 97,000.
  const sizes = [97100, 52678, 30045, 18722, 17497, 13586, 12550, 12330, 12142, 9638, 8106, 7926, 6408, 2351, 2122, 1392, 614, 478, 123];
  const files = sizes.map((n, i) => ({ filename: `dir/file_${i}.py`, status: i % 4 === 0 ? "modified" : "added", changes: Math.round(n / 40), patch: "+x\n".repeat(Math.ceil(n / 3)).slice(0, n) }));
  assert.ok(files.reduce((a, f) => a + f.patch.length, 0) > 10 * BASH_CUTOFF, "the unfiltered listing is more than ten times the cut-off");
  assert.ok(Math.max(...files.map((f) => f.patch.length)) > BASH_CUTOFF * 3, "the largest patch alone is over three cut-offs");

  const manifest = jq(jqOf(manifestCmd), files);
  assert.equal(manifest.trim().split("\n").length, 19, "one line per file");
  assert.ok(manifest.length < BASH_CUTOFF);
  assert.match(manifest.split("\n")[0], /^(added|modified)\t\d+\ttrue\tdir\/file_0\.py$/);
  assert.match(jq(jqOf(manifestCmd), [{ filename: "img.png", status: "added", changes: 0 }]).trim(), /^added\t0\tfalse\timg\.png$/, "a file without a patch shows false");

  // A PR with 400 files still fits one listing.
  const many = Array.from({ length: 400 }, (_, i) => ({ filename: `src/some/deeper/path/module_${i}.ts`, status: "modified", changes: 120, patch: "x" }));
  assert.ok(jq(jqOf(manifestCmd), many).length < BASH_CUTOFF);

  // One file's patch, with the filename swapped in for PATH.
  const one = jq(jqOf(oneFileCmd).replace("PATH", "dir/file_5.py"), files);
  assert.equal(one, files[5].patch + "\n");
  assert.ok(one.length < BASH_CUTOFF);
  assert.equal(jq(jqOf(oneFileCmd).replace("PATH", "dir/missing.py"), files), "");

  // A thread with 60 comments of 20,000 characters each (the unfiltered inline-comments listing of PR 114 was 1.4 MB).
  const inline = Array.from({ length: 60 }, (_, i) => ({ path: `cogs/f${i}.py`, line: i % 3 ? i + 1 : null, original_line: 7, user: { login: "claude[bot]" }, body: "B".repeat(20000) }));
  const inlineOut = jq(jqOf(inlineCmd), inline);
  assert.equal(inlineOut.trim().split("\n").length, 60);
  assert.ok(inlineOut.split("\n").every((l) => l.length < 360));
  assert.match(inlineOut.split("\n")[0], /^cogs\/f0\.py:7 claude\[bot\]: B+$/, "line is null, so original_line is used");
  assert.match(inlineOut.split("\n")[1], /^cogs\/f1\.py:2 /);
  const thread = { comments: Array.from({ length: 30 }, (_, i) => ({ author: { login: "claude" }, createdAt: `2026-12-03T00:00:${String(i).padStart(2, "0")}Z`, body: `c${i} ` + "x".repeat(3000) })) };
  const threadOut = jq(jqOf(conversationCmd), thread);
  assert.equal(threadOut.trim().split("\n").length, 20, "the newest 20");
  assert.match(threadOut.split("\n")[0], /^claude 2026-12-03T00:00:10Z: c10 /);
  assert.ok(threadOut.length < BASH_CUTOFF);
});

test("every gh api call with request parameters says --method GET (gh switches to POST on -f/-F)", () => {
  const withParams = ghCommands.filter((c) => /(^| )-[fF] /.test(c));
  assert.ok(withParams.length >= 1, "the paged file-list command is in the prompt");
  for (const c of withParams) assert.match(c, /^gh api \S+ --method GET /, `needs --method GET: ${c}`);
  assert.match(step(2), /`--method GET` is required: `gh api` switches to POST/);
  // No gh api command in the prompt is a write: no -X/--method other than GET, no --input.
  for (const c of ghCommands.filter((x) => x.startsWith("gh api"))) {
    assert.ok(!/(-X|--method)[ =](?!GET\b)/.test(c) && !/--input/.test(c), `write-capable gh api: ${c}`);
  }
});

test("the gh pr view fields are not the ones that need check-run status", () => {
  const cmd = ghCommands.find((c) => c.startsWith("gh pr view") && c.includes("changedFiles"));
  const fields = cmd.match(/--json (\S+)/)[1].split(",");
  assert.deepEqual(fields, ["changedFiles", "additions", "deletions", "baseRefName", "title", "body"]);
  for (const bad of ["statusCheckRollup", "commits", "reviews", "reviewRequests", "projectItems", "projectCards", "autoMergeRequest"]) assert.ok(!fields.includes(bad));
});

test("the completeness rule is unchanged in substance: every changed file, in full, or incomplete", () => {
  const s5 = step(5);
  assert.match(s5, /It is complete only when you read every changed file in full/);
  assert.match(s5, /to its last line/);
  assert.match(s5, /a file has no `patch` in the file list \(binary or too large; a pure rename with `changes` 0 and nothing to read is the one exception\)/);
  assert.match(s5, /a file was read only in part/);
  assert.match(s5, /any `gh` call failed and was not recovered/);
  assert.match(s5, /a failure of that procedure itself does/);
  assert.match(s5, /the number of files read differs from `changedFiles` \(the API returns at most 3000 files\)/);
  assert.match(s5, /or you could not finish for any other reason/);
  assert.match(s5, /Never present an incomplete review as a clean one/);
  // The rule must not gain a size or effort escape hatch.
  assert.ok(!/too (large|big)|large PR|big PR|budget|enough time|skip/i.test(s5.replace("binary or too large", "")), "no size excuse in step 5");
});

test("the verify step is byte for byte what 1.11.1 ships (1.9.4 plus the owner's 2026-12-21 removal of the review-waiver), except where its PR number and head SHA come from (1.13.1)", () => {
  const m = rendered.match(/(- name: Verify the review was complete\n[\s\S]*)$/);
  assert.ok(m);
  // 1.13.1: PR_NUMBER and HEAD_SHA come from "Resolve the pull request", which also serves a dispatch. Mapping those two
  // env values back must give the 1.11.1 bytes, so nothing else in the step changed.
  assert.match(m[1], /\n {10}PR_NUMBER: \$\{\{ steps\.pr\.outputs\.number \}\}\n {10}HEAD_SHA: \$\{\{ steps\.pr\.outputs\.head_sha \}\}\n/);
  const asShipped = m[1]
    .replace("PR_NUMBER: ${{ steps.pr.outputs.number }}", "PR_NUMBER: ${{ github.event.pull_request.number }}")
    .replace("HEAD_SHA: ${{ steps.pr.outputs.head_sha }}", "HEAD_SHA: ${{ github.event.pull_request.head.sha }}");
  const sha = crypto.createHash("sha256").update(asShipped).digest("hex");
  assert.equal(sha, "f4f50ac737b7e0969810504ac2fcee038871618f36b8e8019cd8a5d549b5bc08", "the verify step changed: it must not weaken (CI-4)");
});

test("the tools, permissions and action settings are unchanged: no new scope, no turn limit, same action inputs", () => {
  const args = rendered.match(/--allowedTools "([^"]*)"/)[1].split(",");
  assert.deepEqual(args, [
    "mcp__github_inline_comment__create_inline_comment",
    "Bash(gh pr view:*)",
    "Bash(gh pr diff:*)",
    "Bash(gh pr comment:*)",
    `Bash(gh api repos/${R}/pulls/${N}/comments:*)`,
    `Bash(gh api repos/${R}/pulls/${N}/files:*)`,
    "Read",
    "Glob",
    "Grep",
  ]);
  assert.match(rendered, /^ {4}permissions:\n {6}contents: read\n {6}pull-requests: read\n {6}issues: read\n {6}id-token: write\n/m);
  // claude-code-action sets no turn limit and the last failing run ended "success" after 7 turns, so a turn cap is not the fix.
  assert.ok(!/max-turns|max_turns|CLAUDE_CODE_MAX_TURNS/.test(rendered));
  assert.match(rendered, /timeout-minutes: 30\n/);
  assert.match(rendered, /fetch-depth: \$\{\{ github\.event_name == 'pull_request' && 1 \|\| 2 \}\}\n {10}persist-credentials: false/);
});
