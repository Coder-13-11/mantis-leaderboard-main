// Guards the SHIPPED config in config/rules.yml, as opposed to score.test.mjs
// which exercises the engine against its own fixture. The engine still fully
// supports issue scoring and is tested for it; this file asserts that the
// config we actually ship has it switched off, so it cannot drift back on by
// accident.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import yaml from "js-yaml";
import { score } from "../src/score.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const rules = yaml.load(readFileSync(join(ROOT, "config/rules.yml"), "utf8"));

test("issues award no points in the shipped config", () => {
  const is = rules.issues;
  // Every one of these OVERRIDES created_points when its label matches, so
  // all of them must be zero — not just created_points.
  for (const key of [
    "created_points",
    "closed_bonus",
    "bug_points",
    "confirmed_points",
    "impact_points",
  ]) {
    assert.equal(is[key] ?? 0, 0, `issues.${key} must be 0 while issue scoring is off`);
  }
  assert.equal(is.severity_bonus?.high ?? 0, 0);
  assert.equal(is.severity_bonus?.medium ?? 0, 0);
  for (const [label, pts] of Object.entries(is.difficulty_points || {})) {
    assert.equal(pts, 0, `difficulty_points["${label}"] would reactivate issue scoring`);
  }
});

test("no issue can score under the shipped config, whatever its labels", () => {
  // End-to-end guard through the real engine using the real config: throw
  // every label that used to pay at a closed, PR-fixed issue and assert zero.
  const now = new Date().toISOString();
  const users = score(
    {
      pullRequests: [],
      issues: [
        {
          author: { login: "alice" },
          createdAt: now,
          closed: true,
          closedAt: now,
          closedBy: { login: "maintainer" },
          closedByMergedPr: true,
          stateReason: "COMPLETED",
          labels: { nodes: [{ name: "bug" }, { name: "confirmed" }, { name: "imp:8" }] },
          labelActors: { "imp:8": "MantisCartography" },
          repository: { nameWithOwner: "KellisLab/Mantis" },
          number: 1,
        },
      ],
    },
    rules
  );
  const alice = users.find((u) => u.login === "alice");
  assert.equal(alice?.breakdown.issue ?? 0, 0, "issues must contribute no points");
  assert.equal(alice?.counts.confirmed_issues, 1, "but the activity count is still tracked");
});

test("code and review scoring remain active", () => {
  assert.ok(rules.pull_requests.points.base > 0, "PRs must still score");
  assert.ok(rules.reviews.approved_points > 0, "approvals must still score");
  assert.ok(rules.reviews.changes_requested_points > 0, "change requests must still score");
  assert.ok(rules.reviews.commented_points > 0, "comment reviews must still score");
});

function mergedPr(over = {}) {
  const lines = over.lines ?? 10;
  return {
    id: over.id || "PR_1",
    number: over.number || 1,
    title: "x",
    additions: lines,
    deletions: 0,
    mergedAt: over.mergedAt || new Date().toISOString(),
    baseRefName: "main",
    state: "MERGED",
    author: { login: over.author || "alice" },
    coauthors: [],
    repository: { nameWithOwner: "KellisLab/Mantis" },
    labels: { nodes: (over.labels || []).map((name) => ({ name })) },
    files: { nodes: [{ path: "src/a.js", additions: lines, deletions: 0 }] },
    reviews: { nodes: over.reviews || [] },
    reviewComments: { nodes: [] },
  };
}

const prPoints = (over) =>
  score({ pullRequests: [mergedPr(over)], issues: [] }, rules).find((u) => u.login === "alice").breakdown.pr;

test("PR points follow difficulty: size spans a real range but saturates", () => {
  const typo = prPoints({ lines: 2 });
  const fix = prPoints({ lines: 50 });
  const feature = prPoints({ lines: 1000 });
  const refactor = prPoints({ lines: 1500 });
  const dump = prPoints({ lines: 50000 });
  assert.ok(typo < fix && fix < feature, `${typo} < ${fix} < ${feature}`);
  assert.ok(feature >= 2 * typo, "a real feature is worth at least two typo fixes");
  assert.ok(refactor / fix < 3, "a 50-line fix and a 1,500-line refactor are not an order of magnitude apart");
  assert.ok(dump <= 20, "no single PR is worth more than 20, however large");
});

test("the bug label these repos actually use earns the bug-fix bonus", () => {
  assert.equal(prPoints({ lines: 50, labels: ["type:bug"] }) - prPoints({ lines: 50 }), rules.pull_requests.bug_fix_bonus);
});

test("a 97-PR day is worth about ten PRs, not a month of work", () => {
  const t0 = Date.now() - 3 * 3600_000;
  const burst = Array.from({ length: 97 }, (_, i) =>
    mergedPr({ id: `b${i}`, number: i + 1, lines: 150, mergedAt: new Date(t0 + i * 60_000).toISOString() })
  );
  const total = score({ pullRequests: burst, issues: [] }, rules).find((u) => u.login === "alice").breakdown.pr;
  const one = prPoints({ lines: 150 });
  assert.ok(total / one < 12, `burst = ${(total / one).toFixed(1)} PRs' worth`);
  assert.ok(total / one > 6, "but it is still clearly more than a normal day");
});

test("AI review bots never rank, under either name GitHub gives them", () => {
  const now = new Date().toISOString();
  const body = "Thorough review: the new cache invalidation is correct, and I traced the retry path end to end.";
  const reviews = ["gemini-code-assist", "Copilot", "cursor", "copilot-pull-request-reviewer", "chatgpt-codex-connector"].map(
    (login, i) => ({ id: `r${i}`, state: "APPROVED", body, submittedAt: now, author: { login } })
  );
  const users = score({ pullRequests: [mergedPr({ lines: 200, reviews })], issues: [] }, rules);
  assert.deepEqual(users.map((u) => u.login), ["alice"]);
});
