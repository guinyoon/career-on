import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { ProjectGitHubIssueDraftService, SQLiteProjectGitHubIssueDraftStore, type ProjectGitHubIssueWritePort } from "../src/services/project-github-actions.js";
import { ProjectGitHubSnapshotService, SQLiteProjectGitHubSnapshotStore, type ProjectGitHubReadPort } from "../src/services/project-github-review.js";

class ReadPort implements ProjectGitHubReadPort {
  async getRepository() { throw new Error("unused"); }
  async listIssues() { throw new Error("unused"); }
  async listPullRequests() { throw new Error("unused"); }
  async getChecks() { throw new Error("unused"); }
  async listDependabotAlerts() { throw new Error("unused"); }
  async listCodeScanningAlerts() { throw new Error("unused"); }
}

class WritePort implements ProjectGitHubIssueWritePort {
  creates = 0;
  pullCreates = 0;
  prior: { number: number; htmlUrl: string } | null = null;
  failAfterPost = false;
  async findByMarker() { return this.prior; }
  async createIssue(_owner: string, _repo: string, _title: string, body: string) {
    this.creates += 1;
    assert.match(body, /guinyoon-project-github/u);
    if (this.failAfterPost) throw new Error("request may have reached GitHub");
    return { number: 42, htmlUrl: "https://github.com/guinyoon/career-on/issues/42" };
  }
  async findPullRequestByMarker() { return null; }
  async createPullRequest(_owner: string, _repo: string, _title: string, body: string, head: string, base: string) {
    this.pullCreates += 1;
    assert.match(body, /guinyoon-project-github/u);
    assert.equal(head, "feature/safe-change");
    assert.equal(base, "develop");
    return { number: 77, htmlUrl: "https://github.com/guinyoon/career-on/pull/77" };
  }
}

async function fixture(run: (ctx: { service: ProjectGitHubIssueDraftService; drafts: SQLiteProjectGitHubIssueDraftStore; port: WritePort }) => Promise<void> | void) {
  const directory = mkdtempSync(join(tmpdir(), "project-github-actions-"));
  const path = join(directory, "actions.sqlite");
  const snapshots = new SQLiteProjectGitHubSnapshotStore(path);
  const drafts = new SQLiteProjectGitHubIssueDraftStore(path);
  const port = new WritePort();
  const snapshotsService = new ProjectGitHubSnapshotService(new ReadPort(), ["guinyoon/career-on"], snapshots);
  const service = new ProjectGitHubIssueDraftService(drafts, snapshotsService, ["guinyoon/career-on"], port);
  try { await run({ service, drafts, port }); }
  finally { drafts.close(); snapshots.close(); rmSync(directory, { recursive: true, force: true }); }
}

const identity = { workflowId: "wf-123456", workflowVersion: 7, guildId: "guild-1", ownerId: "owner-1" };
function makeDraft(service: ProjectGitHubIssueDraftService) {
  return service.createDraft({ ...identity, repository: "guinyoon/career-on", title: "Fix reported issue", body: "Evidence and proposed fix" });
}
function approval(draft: ReturnType<typeof makeDraft>, overrides: Record<string, unknown> = {}) {
  return { id: draft.id, actorId: draft.ownerId, guildId: draft.guildId, currentWorkflowVersion: draft.workflowVersion,
    workflowVersion: draft.workflowVersion, digestPrefix: draft.digest.slice(0, 16), ...overrides };
}

test("draft creation only stores exact payload and binds its allowlisted repository to the workflow", () => fixture(({ service, drafts, port }) => {
  const draft = makeDraft(service);
  assert.equal(makeDraft(service).id, draft.id);
  assert.equal(draft.state, "pending");
  assert.equal(draft.repository, "guinyoon/career-on");
  assert.match(draft.digest, /^[a-f0-9]{64}$/u);
  assert.equal(port.creates, 0);
  assert.equal(drafts.get(draft.id)?.body, "Evidence and proposed fix");
  assert.throws(() => service.createDraft({ ...identity, repository: "other/repo", title: "Nope", body: "blocked" }), /not_allowlisted/u);
}));

test("owner approval checks version and digest, creates at most once, and replays stored success", () => fixture(async ({ service, port }) => {
  const draft = makeDraft(service);
  await assert.rejects(service.approve(approval(draft, { currentWorkflowVersion: 8 })), /workflow_stale/u);
  await assert.rejects(service.approve(approval(draft, { digestPrefix: "0".repeat(16) })), /confirmation_stale/u);
  assert.equal(port.creates, 0);
  const result = await service.approve(approval(draft));
  assert.equal(result.state, "created");
  assert.equal(result.issueNumber, 42);
  assert.equal(port.creates, 1);
  const replay = await service.approve(approval(draft));
  assert.equal(replay.issueUrl, result.issueUrl);
  assert.equal(port.creates, 1);
}));

test("approval requires the exact owner and guild and fails closed", () => fixture(async ({ service, port }) => {
  const draft = makeDraft(service);
  await assert.rejects(service.approve(approval(draft, { actorId: "intruder" })), /owner_mismatch/u);
  await assert.rejects(service.approve(approval(draft, { guildId: "another-guild" })), /owner_mismatch/u);
  assert.equal(port.creates, 0);
}));

test("pull request draft freezes head/base and owner confirmation invokes only PR creation", () => fixture(async ({ service, port }) => {
  const draft = service.createPullRequestDraft({ ...identity, repository: "guinyoon/career-on", title: "Feature", body: "Summary", headBranch: "feature/safe-change", baseBranch: "develop" });
  assert.equal(draft.action, "create_pr");
  assert.equal(draft.headBranch, "feature/safe-change");
  const result = await service.approve(approval(draft));
  assert.equal(result.state, "created");
  assert.equal(result.issueNumber, 77);
  assert.equal(port.pullCreates, 1);
  assert.equal(port.creates, 0);
}));

test("pull request draft rejects missing branches", () => fixture(({ drafts, service }) => {
  assert.throws(() => drafts.create({ id: randomUUID(), ...identity, repository: "guinyoon/career-on", action: "create_pr", title: "Feature", body: "Summary" }), /pull_request_branches_required/u);
}));

test("workflow changes observed after button read cancel before any GitHub write", () => fixture(async ({ service, port, drafts }) => {
  const draft = makeDraft(service);
  await assert.rejects(service.approve({ ...approval(draft), isWorkflowVersionCurrent: () => false }), /workflow_stale/u);
  assert.equal(drafts.get(draft.id)?.state, "cancelled");
  assert.equal(port.creates, 0);
}));

test("uncertain GitHub POST is never retried and marker lookup can adopt an existing issue", () => fixture(async ({ service, port }) => {
  const first = makeDraft(service);
  port.failAfterPost = true;
  const uncertain = await service.approve(approval(first));
  assert.equal(uncertain.state, "uncertain");
  assert.equal((await service.approve(approval(first))).state, "uncertain");
  assert.equal(port.creates, 1);

  const second = service.createDraft({ ...identity, repository: "guinyoon/career-on", title: "Different issue", body: "Different evidence" });
  port.prior = { number: 55, htmlUrl: "https://github.com/guinyoon/career-on/issues/55" };
  const adopted = await service.approve(approval(second));
  assert.equal(adopted.state, "created");
  assert.equal(adopted.issueNumber, 55);
  assert.equal(port.creates, 1);
}));

test("cancel is owner-only, digest-bound, and leaves the GitHub port untouched", () => fixture(({ service, port }) => {
  const draft = makeDraft(service);
  assert.throws(() => service.cancel({ ...approval(draft), actorId: "intruder" }), /owner_mismatch/u);
  assert.equal(service.cancel(approval(draft)), true);
  assert.equal(service.cancel(approval(draft)), false);
  assert.equal(port.creates, 0);
}));
