import { test } from "node:test";
import assert from "node:assert/strict";
import { fetchActivity, staleRepoOrThrow } from "../src/fetch.mjs";

const invisible = () => Object.assign(new Error("invisible"), { code: "REPO_INVISIBLE" });
const synced = (repos) => ({
  prs: {},
  issues: {},
  reviews: {},
  reviewComments: {},
  identities: {},
  state: {
    version: 1,
    lastSuccessAt: "2026-10-11T23:56:17.557Z",
    repos: Object.fromEntries(repos.map((r) => [r, { lastSuccessAt: "2026-10-11T23:56:17.557Z" }])),
  },
});

test("an unreadable repo that synced before is kept as stale, not zeroed", () => {
  const out = staleRepoOrThrow("KellisLab/mantis-cli", invisible(), synced(["KellisLab/mantis-cli"]));
  assert.equal(out.last_success_at, "2026-10-11T23:56:17.557Z");
  assert.match(out.warning, /mantis-cli/);
});

test("an unreadable repo that never synced still fails the run", () => {
  assert.throws(() => staleRepoOrThrow("KellisLab/new-repo", invisible(), synced([])), /invisible/);
});

test("other errors, and the opt-out, still fail the run", () => {
  const store = synced(["KellisLab/mantis-cli"]);
  assert.throws(() => staleRepoOrThrow("KellisLab/mantis-cli", new Error("Bad credentials"), store), /Bad credentials/);
  assert.throws(
    () => staleRepoOrThrow("KellisLab/mantis-cli", invisible(), store, { sync: { keep_stale_repos: false } }),
    /invisible/
  );
});

// Offline GitHub: every repo is readable and empty except the ones in `hidden`.
function mockGitHub(hidden) {
  return async (url, init) => {
    const json = (body) =>
      new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
    if (String(url).endsWith("/graphql")) {
      const { variables } = JSON.parse(init.body);
      const repo = `${variables.owner}/${variables.name}`;
      if (hidden.includes(repo)) return json({ data: { repository: null } });
      const empty = { totalCount: 0, pageInfo: { hasNextPage: false, endCursor: null }, nodes: [] };
      return json({
        data: {
          repository: { nameWithOwner: repo, isArchived: false, pullRequests: empty, issues: empty },
          rateLimit: { remaining: 5000, resetAt: new Date().toISOString() },
        },
      });
    }
    return json([]); // REST review comments
  };
}

test("one unreadable repo no longer blocks the refresh of the others", async (t) => {
  const repos = ["KellisLab/Mantis", "KellisLab/mantis-cli"];
  const store = synced(repos);
  t.mock.method(globalThis, "fetch", mockGitHub(["KellisLab/mantis-cli"]));
  t.mock.method(console, "log", () => {});
  t.mock.method(console, "warn", () => {});
  const activity = await fetchActivity("token", repos, 365, {
    store,
    mode: "incremental",
    reposResolved: { repos, warnings: [] },
  });
  assert.deepEqual(activity.quality.stale_repos.map((s) => s.repo), ["KellisLab/mantis-cli"]);
  assert.notEqual(store.state.repos["KellisLab/Mantis"].lastSuccessAt, "2026-10-11T23:56:17.557Z");
  assert.equal(store.state.repos["KellisLab/mantis-cli"].lastSuccessAt, "2026-10-11T23:56:17.557Z");
});

test("if no configured repo is readable, the run fails instead of republishing old data", async (t) => {
  const repos = ["KellisLab/Mantis", "KellisLab/mantis-cli"];
  t.mock.method(globalThis, "fetch", mockGitHub(repos));
  t.mock.method(console, "log", () => {});
  t.mock.method(console, "warn", () => {});
  await assert.rejects(
    fetchActivity("token", repos, 365, { store: synced(repos), mode: "incremental", reposResolved: { repos, warnings: [] } }),
    /None of the configured repos is readable/
  );
});
