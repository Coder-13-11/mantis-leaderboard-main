import { test } from "node:test";
import assert from "node:assert/strict";
import { repoReadToken } from "../src/fetch.mjs";

test("an optional repository credential is used only for the exact CLI repository", () => {
  assert.equal(repoReadToken("KellisLab/Mantis-CLI", "org", "cli"), "cli");
  for (const repo of ["KellisLab/Mantis", "KellisLab/mantis-cli-tools", "other/mantis-cli"]) {
    assert.equal(repoReadToken(repo, "org", "cli"), "org");
  }
  assert.equal(repoReadToken("KellisLab/mantis-cli", "org", ""), "org");
});
