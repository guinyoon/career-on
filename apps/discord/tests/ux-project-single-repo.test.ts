import assert from "node:assert/strict";
import test from "node:test";
import { commitFeedTargets, safeGitHubRequestErrorCode } from "../src/services/github-commit-feed.js";
import { projectRepositorySides, type StoredProject } from "../src/services/projects.js";
import { ensureProjectReviewWorkflows } from "../src/services/review/review-workflow-install.js";

// Synthetic projects only (no network, no tokens).
const solo = { owner: "rain-gj", repo: "solo-app", url: "https://github.com/rain-gj/solo-app" };
const singleRepo: StoredProject = {
  id: "single1",
  name: "Solo",
  guildId: "guild1",
  categoryId: "cat1",
  organization: "rain-gj",
  frontend: solo,
  // Case differences in stored slots must still count as the same repository.
  backend: { ...solo, owner: "Rain-GJ", repo: "Solo-App" },
  repositories: [{ ...solo, role: "other" }],
};
const twoRepo: StoredProject = {
  id: "pair1",
  name: "Pair",
  guildId: "guild1",
  categoryId: "cat2",
  organization: "rain-gj",
  frontend: { owner: "rain-gj", repo: "web", url: "https://github.com/rain-gj/web" },
  backend: { owner: "rain-gj", repo: "api", url: "https://github.com/rain-gj/api" },
};

test("single-repository projects poll their repository once; two-repository projects are unchanged", () => {
  assert.deepEqual(projectRepositorySides(singleRepo), ["frontend"]);
  assert.deepEqual(projectRepositorySides(twoRepo), ["frontend", "backend"]);
});

test("commit feed yields one target (one notification per commit) for a single-repository project", () => {
  const targets = commitFeedTargets([singleRepo, twoRepo]);
  assert.deepEqual(
    targets.map((target) => `${target.project.id}:${target.side}`),
    ["single1:frontend", "pair1:frontend", "pair1:backend"],
  );
  assert.deepEqual(targets.map((target) => target.key), ["single1:frontend", "pair1:frontend", "pair1:backend"]);
});

test("commit feed error diagnostics never return request messages or authorization headers", () => {
  const secret = "Bearer test-secret-value";
  const requestError = Object.assign(new Error(`request failed: ${secret}`), {
    code: "UND_ERR_CONNECT_TIMEOUT",
    headers: { authorization: secret },
  });
  assert.equal(safeGitHubRequestErrorCode(requestError), "und_err_connect_timeout");
  assert.equal(safeGitHubRequestErrorCode(new Error(`request failed: ${secret}`)), "request_failed");
  assert.equal(safeGitHubRequestErrorCode(Object.assign(new Error("rate limited"), { status: 429 })), "rate_limited");
});

function fakeGitHub() {
  const visibility: string[] = [];
  const installs: string[] = [];
  const github = {
    async getRepositoryVisibility(repository: { owner: string; repo: string }) {
      visibility.push(`${repository.owner}/${repository.repo}`);
      return "private" as const;
    },
    async ensureRepositoryFile(repository: { owner: string; repo: string }) {
      installs.push(`${repository.owner}/${repository.repo}`);
      return { created: true, branch: "main" };
    },
  };
  return { github, visibility, installs };
}

test("review workflow is installed once for a single-repository project", async () => {
  const { github, visibility, installs } = fakeGitHub();
  const results = await ensureProjectReviewWorkflows(github, singleRepo, "abc123");
  assert.equal(results.length, 1);
  assert.deepEqual(installs, ["rain-gj/solo-app"]);
  assert.equal(visibility.length, 1);
});

test("review workflow install for two-repository projects still covers both", async () => {
  const { github, installs } = fakeGitHub();
  const results = await ensureProjectReviewWorkflows(github, twoRepo, "abc123");
  assert.equal(results.length, 2);
  assert.deepEqual(installs, ["rain-gj/web", "rain-gj/api"]);
});
