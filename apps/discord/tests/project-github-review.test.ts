import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  ProjectGitHubSnapshotService,
  SQLiteProjectGitHubSnapshotStore,
  type ProjectGitHubReadPort,
} from "../src/services/project-github-review.js";

function withFixture(run: (input: { service: ProjectGitHubSnapshotService; port: FakeGitHubPort; store: SQLiteProjectGitHubSnapshotStore }) => void | Promise<void>): Promise<void> {
  const directory = mkdtempSync(join(tmpdir(), "project-github-review-"));
  const store = new SQLiteProjectGitHubSnapshotStore(join(directory, "cache.sqlite"));
  const port = new FakeGitHubPort();
  const service = new ProjectGitHubSnapshotService(port, ["guinyoon/career-on"], store, () => port.now);
  return Promise.resolve().then(() => run({ service, port, store })).finally(() => {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  });
}

class FakeGitHubPort implements ProjectGitHubReadPort {
  now = 1_000;
  calls = 0;
  alertFailure = false;
  async getRepository(owner: string, repo: string) { this.calls += 1; return { owner, repo, private: false, defaultBranch: "main", htmlUrl: `https://github.com/${owner}/${repo}` }; }
  async listIssues(owner: string, repo: string, limit: number) { this.calls += 1; return [{ number: 1, title: "Issue", state: "open", body: "x".repeat(5_000), htmlUrl: `https://github.com/${owner}/${repo}/issues/1`, updatedAt: "2026-12-11T00:00:00Z", labels: Array.from({ length: 30 }, (_, i) => `label-${i}`) }].slice(0, limit); }
  async listPullRequests(owner: string, repo: string, limit: number) { this.calls += 1; return [{ number: 2, title: "PR", state: "open", body: "review", htmlUrl: `https://github.com/${owner}/${repo}/pull/2`, updatedAt: "2026-12-11T00:00:00Z", headSha: "abc123", baseBranch: "main" }].slice(0, limit); }
  async getChecks(_owner: string, _repo: string, pull: { number: number; headSha: string }) { this.calls += 1; return { pullNumber: pull.number, headSha: pull.headSha, total: 3, failed: 1, pending: 1 }; }
  async listDependabotAlerts() { this.calls += 1; if (this.alertFailure) throw Object.assign(new Error("secret details"), { status: 403 }); return [{ source: "dependabot" as const, number: 3, severity: "high", state: "open", summary: "lib" }]; }
  async listCodeScanningAlerts() { this.calls += 1; return [{ source: "code-scanning" as const, number: 4, severity: "medium", state: "open", summary: "injection", htmlUrl: "https://github.com/example" }]; }
}

test("GitHub snapshot reads only allowlisted repositories, bounds content, and caches results", () => withFixture(async ({ service, port }) => {
  assert.throws(() => service.getSnapshot("evil/repo"), /not_allowlisted/u);
  assert.equal(port.calls, 0);
  const first = await service.getSnapshot("https://github.com/GuinYoon/career-on.git");
  assert.equal(first.repository.owner, "GuinYoon");
  assert.equal(first.issues[0]?.body.length, 2_000);
  assert.equal(first.issues[0]?.labels.length, 20);
  assert.deepEqual(first.checks[0], { pullNumber: 2, headSha: "abc123", total: 3, failed: 1, pending: 1 });
  const calls = port.calls;
  const cached = await service.getSnapshot("guinyoon/career-on");
  assert.deepEqual(cached, first);
  assert.equal(port.calls, calls);
}));

test("GitHub optional security endpoints fail independently and do not leak raw errors", () => withFixture(async ({ service, port }) => {
  port.alertFailure = true;
  const snapshot = await service.getSnapshot("guinyoon/career-on");
  assert.equal(snapshot.pullRequests.length, 1);
  assert.equal(snapshot.securityAlerts.length, 1);
  assert.deepEqual(snapshot.unavailable, [{ source: "dependabot", code: "unavailable_or_not_authorized" }]);
  assert.equal(JSON.stringify(snapshot).includes("secret details"), false);
}));

test("durable public-read budget reserves requests atomically and rejects over-budget snapshots", () => withFixture(async ({ service, port, store }) => {
  await service.getSnapshot("guinyoon/career-on");
  assert.equal(store.reserveReadBudget(port.now, 15), true);
  assert.equal(store.reserveReadBudget(port.now, 15), true);
  assert.equal(store.reserveReadBudget(port.now, 15), false);
  const calls = port.calls;
  assert.equal((await service.getSnapshot("guinyoon/career-on")).issues[0]?.number, 1);
  assert.equal(port.calls, calls);
}));

test("repository binding is durable and cannot be reassigned to another repository or owner", () => withFixture(({ service, store }) => {
  const input = { workflowId: "workflow_123456", guildId: "guild-1", ownerId: "owner-1" };
  assert.equal(service.bindProject({ ...input, repository: "guinyoon/career-on" }), "guinyoon/career-on");
  assert.doesNotThrow(() => service.bindProject({ ...input, repository: "GUINYOON/career-on" }));
  assert.throws(() => service.bindProject({ ...input, repository: "guinyoon/other" }), /not_allowlisted/u);
  assert.throws(() => store.bindProject({ ...input, repo: "guinyoon/other" }), /binding_conflict/u);
  assert.throws(() => store.bindProject({ ...input, ownerId: "other-owner", repo: "guinyoon/career-on" }), /binding_conflict/u);
}));
