import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { SQLiteProjectWorkflowStore } from "../src/services/project-workflow.js";
import {
  applyProjectWorkflowButton,
  parseProjectWorkflowButtonId,
  projectWorkflowButtonId,
  projectWorkflowCard,
} from "../src/services/project-workflow-discord-controls.js";

function withStore(run: (store: SQLiteProjectWorkflowStore) => void): void {
  const directory = mkdtempSync(join(tmpdir(), "workflow-buttons-"));
  const store = new SQLiteProjectWorkflowStore(join(directory, "workflow.sqlite"));
  try { run(store); } finally { store.close(); rmSync(directory, { recursive: true, force: true }); }
}

function create(store: SQLiteProjectWorkflowStore) {
  let workflow = store.create({ id: "wf-123456", idempotencyKey: "contest:123", ownerId: "owner", guildId: "guild", title: "테스트 프로젝트", source: { kind: "contest", ref: "https://example.test/1" }, now: 100 });
  workflow = store.setDiscordProject(workflow.id, workflow.ownerId, workflow.version, "category-1", { overview: "overview-1" }, 101);
  return store.setControlMessage(workflow.id, workflow.ownerId, workflow.version, "control-message-1", 102);
}

function advanceToPlan(store: SQLiteProjectWorkflowStore, quality = {
  targetScore: 90, revisionRounds: 1, rubricKind: "official", rubricVerified: true, passed: true,
  candidates: [{ role: "iseol" as const, selfScore: 95, peerScore: 94, blockingIssues: 0 },
    { role: "guinyoon" as const, selfScore: 93, peerScore: 95, blockingIssues: 0 }],
}) {
  let workflow = create(store);
  for (const [stage, next, event] of [["research", "debate", "r"], ["debate", "plan_approval", "d"]] as const) {
    const claim = store.claimNext("worker", workflow.updatedAt + 1, 10_000)!;
    assert.equal(workflow.stage, stage);
    store.completeStep(workflow.id, claim.claimToken, workflow.version, {
      nextStage: next, eventId: event, outputRef: event, ...(next === "plan_approval" ? { planVersion: "p1", outputText: "## 기획안 두 개\n이설 / 구인윤", planningQuality: quality } : {}), now: workflow.updatedAt + 2,
    });
    workflow = store.get(workflow.id)!;
  }
  return workflow;
}

test("project workflow buttons encode and validate an exact version and supported action", () => withStore((store) => {
  const workflow = create(store);
  const id = projectWorkflowButtonId(workflow, "stop");
  assert.deepEqual(parseProjectWorkflowButtonId(id), { workflowId: workflow.id, version: workflow.version, action: "stop" });
  assert.equal(parseProjectWorkflowButtonId("pwf:v1:bad:id:stop"), null);
  assert.deepEqual(projectWorkflowCard(workflow).components[0]?.components.map((button) => button.data.label), ["자동 진행 중지"]);
}));

test("owner can request another planning pair from review, and approval stays hidden until both scores pass", () => withStore((store) => {
  let workflow = advanceToPlan(store, {
    targetScore: 90, revisionRounds: 4, rubricKind: "official", rubricVerified: true, passed: false,
    candidates: [
      { role: "iseol", selfScore: 92, peerScore: 88, blockingIssues: 1 },
      { role: "guinyoon", selfScore: 89, peerScore: 91, blockingIssues: 0 },
    ],
  });
  const card = projectWorkflowCard(workflow);
  assert.deepEqual(card.components[0]?.components.map((button) => button.data.label), ["더 작성하기"]);
  assert.throws(() => applyProjectWorkflowButton({ store, customId: projectWorkflowButtonId(workflow, "approve-plan"), actorId: "owner", guildId: "guild", now: 300 }), /planning_quality_below_threshold/u);
  const priorArtifacts = workflow.artifacts?.length ?? 0;
  const id = projectWorkflowButtonId(workflow, "more-plans");
  assert.deepEqual(parseProjectWorkflowButtonId(id), { workflowId: workflow.id, version: workflow.version, action: "more-plans" });
  workflow = applyProjectWorkflowButton({ store, customId: id, actorId: "owner", guildId: "guild", now: 301 });
  assert.equal(workflow.stage, "debate");
  assert.equal(workflow.status, "running");
  assert.equal(workflow.planningRun, 2);
  assert.equal(workflow.artifacts?.length, priorArtifacts);
  assert.throws(() => applyProjectWorkflowButton({ store, customId: id, actorId: "owner", guildId: "guild", now: 302 }), /stale_workflow_version/u);
}));

test("workflow button actions are owner, guild, and version bound; stop fences the worker", () => withStore((store) => {
  const workflow = create(store);
  const id = projectWorkflowButtonId(workflow, "stop");
  assert.throws(() => applyProjectWorkflowButton({ store, customId: id, actorId: "intruder", guildId: "guild" }), /owner_only/u);
  assert.throws(() => applyProjectWorkflowButton({ store, customId: id, actorId: "owner", guildId: "other" }), /guild_mismatch/u);
  const cancelled: string[] = [];
  const stopped = applyProjectWorkflowButton({ store, customId: id, actorId: "owner", guildId: "guild", now: 101, cancel: (id) => cancelled.push(id) });
  assert.equal(stopped.autoMode, false);
  assert.deepEqual(cancelled, [workflow.id]);
  assert.throws(() => applyProjectWorkflowButton({ store, customId: id, actorId: "owner", guildId: "guild" }), /stale_workflow_version/u);
}));

test("plan approval and development start require separate versioned buttons", () => withStore((store) => {
  let workflow = advanceToPlan(store);
  let id = projectWorkflowButtonId(workflow, "approve-plan");
  assert.equal(projectWorkflowCard(workflow).components[0]?.components[0]?.data.label, "기획 승인");
  workflow = applyProjectWorkflowButton({ store, customId: id, actorId: "owner", guildId: "guild", now: 200 });
  assert.equal(workflow.stage, "development_approval");
  id = projectWorkflowButtonId(workflow, "start-development");
  assert.equal(projectWorkflowCard(workflow).components[0]?.components[0]?.data.label, "개발 시작");
  workflow = applyProjectWorkflowButton({ store, customId: id, actorId: "owner", guildId: "guild", now: 201 });
  assert.equal(workflow.stage, "development");
  assert.equal(workflow.status, "running");
}));
