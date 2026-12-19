// node --test test/*.test.mjs
// CI-4: the durable agent's GitHub App (durable-agent-bot, login durable-agent-bot[bot]) must be able to trigger the Claude
// review, or every PR it opens fails the required claude-review check (claude-code-action refuses non-human actors that are
// not in allowed_bots). The job's own `if:` still skips dependabot and renovate.
// 1.13.1: github-actions is allowed too, so a dispatch sent with GITHUB_TOKEN by the repo's own release workflow can run the
// review on a release PR; which PR it may review is decided by the job `if:` and "Resolve the pull request"
// (test/claude-review-bot-release-prs.test.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TEMPLATE = fs.readFileSync(path.join(ROOT, "templates/claude-code-review.yml"), "utf8");

const values = [...TEMPLATE.matchAll(/^ {10}allowed_bots: (.*)$/gm)].map((m) => m[1]);

// Copy of isAllowedBot from anthropics/claude-code-action v1.0.264 (d70510b1), src/github/validation/actor.ts and
// permissions.ts (both files have this same function). It is here so the test checks what the action will do with our
// value, not only what our value looks like. If a repo bumps the action, re-read that function.
function isAllowedBot(actor, allowedBots) {
  const trimmed = allowedBots.trim();
  if (trimmed === "*") return true;
  if (!trimmed) return false;
  const allowedList = trimmed
    .split(",")
    .map((bot) => bot.trim().toLowerCase().replace(/\[bot\]$/, ""))
    .filter((bot) => bot.length > 0);
  const normalizedActor = actor.toLowerCase().replace(/\[bot\]$/, "");
  return allowedList.includes(normalizedActor);
}

test("allowed_bots is set once, double-quoted, and is exactly cursor, the durable agent's App and github-actions", () => {
  assert.equal(values.length, 1, "one allowed_bots line");
  assert.equal(values[0], '"cursor,durable-agent-bot,github-actions"');
});

test("the action accepts the durable agent's App, cursor and github-actions, and nobody else", () => {
  const list = JSON.parse(values[0]);
  for (const actor of ["durable-agent-bot[bot]", "durable-agent-bot", "Durable-Agent-Bot[bot]", "cursor[bot]", "Cursor", "github-actions[bot]", "GitHub-Actions[bot]"]) {
    assert.ok(isAllowedBot(actor, list), `${actor} is allowed`);
  }
  for (const actor of ["durable-agent[bot]", "durable-agent", "durable-agent-bot-evil[bot]", "dependabot[bot]", "renovate[bot]", "github-actions-evil[bot]", "github[bot]", "actions[bot]", "copilot", "claude[bot]"]) {
    assert.ok(!isAllowedBot(actor, list), `${actor} is not allowed`);
  }
});

test("allowed_bots never allows every bot", () => {
  const list = JSON.parse(values[0]);
  assert.ok(!list.split(",").some((e) => e.trim() === "*"), "no wildcard entry");
  assert.ok(!isAllowedBot("some-other-app[bot]", list));
});

test("the job if: still skips draft and fork PRs and always skips exactly dependabot and renovate", () => {
  const m = TEMPLATE.match(/^ {4}if: >-\n((?: {6}.*\n)+)/m);
  assert.ok(m, "job if: block exists");
  const cond = m[1];
  assert.match(cond, /github\.event\.pull_request\.draft == false/);
  assert.match(cond, /github\.event\.pull_request\.head\.repo\.full_name == github\.repository/);
  const skip = cond.match(/fromJSON\('(\[[^']*\])'\)/);
  assert.ok(skip, "skip list exists");
  assert.deepEqual(JSON.parse(skip[1]), ["dependabot[bot]", "renovate[bot]"]);
  assert.ok(!/durable-agent|cursor/.test(cond), "the App and cursor are not in the skip list");
  // github-actions[bot] PRs are reviewed only as release or sync PRs; the cases are in test/claude-review-bot-release-prs.test.mjs.
  assert.match(cond, /github\.event\.pull_request\.user\.login != 'github-actions\[bot\]' \|\|/);
});

test("the comment says why the durable agent's App is allowed, and the action seed is unchanged", () => {
  const i = TEMPLATE.indexOf("allowed_bots:");
  const before = TEMPLATE.slice(0, i).split("\n").slice(-11).join("\n");
  assert.match(before, /durable-agent-bot\[bot\]/);
  assert.match(before, /require/i);
  assert.match(before, /Never "\*"/);
  assert.match(before, /github-actions: the actor of a dispatch sent with GITHUB_TOKEN/);
  assert.match(TEMPLATE, /anthropics\/claude-code-action@d70510b174a1244958df0b03166a54912811f3e6 # v1\.0\.264\n/);
});
