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
import { syncProjectWorkflowControlCard } from "../src/services/project-workflow-discord-publisher.js";

async function withStore(run: (store: SQLiteProjectWorkflowStore) => void | Promise<void>): Promise<void> {
  const directory = mkdtempSync(join(tmpdir(), "workflow-buttons-"));
  const store = new SQLiteProjectWorkflowStore(join(directory, "workflow.sqlite"));
  try { await run(store); } finally { store.close(); rmSync(directory, { recursive: true, force: true }); }
}

function create(store: SQLiteProjectWorkflowStore) {
  let workflow = store.create({ id: "wf-123456", idempotencyKey: "contest:123", ownerId: "owner", guildId: "guild", title: "테스트 프로젝트", source: { kind: "contest", ref: "https://example.test/1" }, now: 100 });
  workflow = store.setDiscordProject(workflow.id, workflow.ownerId, workflow.version, "category-1", { overview: "overview-1" }, 101);
  return store.setControlMessage(workflow.id, workflow.ownerId, workflow.version, "control-message-1", 102);
}

function advanceToPlan(store: SQLiteProjectWorkflowStore, quality = {
  minimumScore: 50, revisionRounds: 1, rubricKind: "official", rubricVerified: true,
  consensus: { planVersion: "p1", planDigest: "a".repeat(64), blockingIssues: [], approvals: [
    { role: "iseol" as const, decision: "approve" as const, blockers: [], rationale: "동일 버전 승인" },
    { role: "guinyoon" as const, decision: "approve" as const, blockers: [], rationale: "동일 버전 승인" },
  ] }, passed: true,
  candidates: [{ role: "iseol" as const, initialSelfScore: 52, initialPeerScore: 48, selfScore: 65, peerScore: 60, blockingIssues: 0 },
    { role: "guinyoon" as const, initialSelfScore: 49, initialPeerScore: 55, selfScore: 70, peerScore: 61, blockingIssues: 0 }],
}) {
  let workflow = create(store);
  for (const [stage, next, event] of [["research", "debate", "r"], ["debate", "plan_approval", "d"]] as const) {
    const claim = store.claimNext("worker", workflow.updatedAt + 1, 10_000)!;
    assert.equal(workflow.stage, stage);
    store.completeStep(workflow.id, claim.claimToken, workflow.version, {
      nextStage: next, eventId: event, outputRef: event, ...(next === "plan_approval" ? { planVersion: "p1", outputText: `## 최종 통합 기획안\n\n최종안\n\n- SHA-256: ${quality.consensus.planDigest}`, planningQuality: quality } : {}), now: workflow.updatedAt + 2,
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

test("running planning card shows a concise checkpoint instead of dumping raw research text", () => withStore((store) => {
  let workflow = create(store);
  const claim = store.claimNext("worker", workflow.updatedAt + 1, 10_000)!;
  store.completeStep(workflow.id, claim.claimToken, workflow.version, {
    nextStage: "debate", eventId: "research-card", outputRef: "research-card",
    outputText: "OFFICIAL_RUBRIC_JSON {\"criteria\":[\"large raw payload\"]} " + "x".repeat(3_000), now: workflow.updatedAt + 2,
  });
  workflow = store.get(workflow.id)!;

  const card = projectWorkflowCard(workflow);
  const description = card.embeds[0]?.data.description ?? "";
  assert.match(description, /두 봇이 서로 다른 관점의 기획안을 작성하고 교차 검토/u);
  assert.doesNotMatch(description, /OFFICIAL_RUBRIC_JSON|large raw payload/u);
  assert.ok(description.length < 1_000);
}));

test("owner can request another planning pair when same-version consensus is missing", () => withStore((store) => {
  let workflow = advanceToPlan(store, {
    minimumScore: 50, revisionRounds: 4, rubricKind: "official", rubricVerified: true,
    consensus: { planVersion: "p1", planDigest: "a".repeat(64), blockingIssues: ["두 봇이 승인하지 않음"], approvals: [
      { role: "iseol" as const, decision: "revise" as const, blockers: ["수정 필요"], rationale: "확인" },
      { role: "guinyoon" as const, decision: "approve" as const, blockers: [], rationale: "확인" },
    ] }, passed: false,
    candidates: [
      { role: "iseol", initialSelfScore: 40, initialPeerScore: 35, selfScore: 49, peerScore: 60, blockingIssues: 1 },
      { role: "guinyoon", initialSelfScore: 52, initialPeerScore: 51, selfScore: 59, peerScore: 62, blockingIssues: 0 },
    ],
  });
  const card = projectWorkflowCard(workflow);
  assert.deepEqual(card.components[0]?.components.map((button) => button.data.label), ["더 작성하기"]);
  assert.throws(() => applyProjectWorkflowButton({ store, customId: projectWorkflowButtonId(workflow, "approve-plan"), actorId: "owner", guildId: "guild", now: 300 }), /planning_consensus_not_reached/u);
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
  const cancelledCard = projectWorkflowCard({ ...stopped, status: "cancelled" });
  assert.match(cancelledCard.embeds[0]?.data.description ?? "", /취소되었습니다/u);
  assert.doesNotMatch(cancelledCard.embeds[0]?.data.description ?? "", /이어하기/u);
  assert.equal(cancelledCard.components.length, 0);
  assert.throws(() => applyProjectWorkflowButton({ store, customId: id, actorId: "owner", guildId: "guild" }), /stale_workflow_version/u);
}));

test("paused contest workflow exposes a version-bound research refresh that preserves prior evidence", () => withStore((store) => {
  let workflow = create(store);
  const researchText = "## 이설 독립 조사\nhttps://example.org/a\n\n---\n\n## 구인윤 독립 조사\nhttps://example.org/a";
  const researchClaim = store.claimNext("worker", workflow.updatedAt + 1, 10_000)!;
  assert.equal(store.completeStep(workflow.id, researchClaim.claimToken, workflow.version, {
    nextStage: "debate", eventId: "research-1", outputRef: "research-1", outputText: researchText, now: workflow.updatedAt + 2,
  }), true);
  workflow = store.get(workflow.id)!;
  const staleCardId = projectWorkflowButtonId(workflow, "stop");
  const debateClaim = store.claimNext("worker", workflow.updatedAt + 1, 10_000)!;
  assert.equal(store.failStep(workflow.id, debateClaim.claimToken, workflow.version, "planning_rubric_source_missing", false, workflow.updatedAt + 2), "paused");
  workflow = store.get(workflow.id)!;

  const recoveryCard = projectWorkflowCard(workflow);
  const recoveryDescription = recoveryCard.embeds[0]?.data.description ?? "";
  assert.match(recoveryDescription, /자동 진행이 멈춰 있습니다/u);
  assert.doesNotMatch(recoveryDescription, /작성하고 교차 검토를 이어갑니다|자동 진행 중입니다/u);
  assert.deepEqual(recoveryCard.components[0]?.components.map((button) => button.data.label), ["이어하기", "조사부터 다시"]);
  assert.throws(() => applyProjectWorkflowButton({ store, customId: staleCardId, actorId: "owner", guildId: "guild" }), /stale_workflow_version/u);
  const refreshed = applyProjectWorkflowButton({ store,
    customId: projectWorkflowButtonId(workflow, "refresh-research"), actorId: "owner", guildId: "guild", now: workflow.updatedAt + 1 });
  assert.equal(refreshed.stage, "research");
  assert.equal(refreshed.status, "running");
  assert.equal(refreshed.artifacts?.[0]?.text, researchText);
}));

test("recovery card sync edits the existing overview message and adds no replacement messages", async () => withStore(async (store) => {
  let workflow = create(store);
  const claim = store.claimNext("worker", workflow.updatedAt + 1, 10_000)!;
  store.completeStep(workflow.id, claim.claimToken, workflow.version, {
    nextStage: "debate", eventId: "research-1", outputRef: "research-1", outputText: "old evidence", now: workflow.updatedAt + 2,
  });
  workflow = store.get(workflow.id)!;
  const failedClaim = store.claimNext("worker", workflow.updatedAt + 1, 10_000)!;
  store.failStep(workflow.id, failedClaim.claimToken, workflow.version, "planning_rubric_source_missing", false, workflow.updatedAt + 2);

  let editCount = 0;
  let sendCount = 0;
  let editedPayload: unknown;
  const channel = {
    messages: { fetch: async (id: string) => id === workflow.controlMessageId ? { id, edit: async (payload: unknown) => { editCount += 1; editedPayload = payload; } } : null },
    send: async (_payload: unknown) => { sendCount += 1; return { id: "new-card", edit: async (payload: unknown) => { editedPayload = payload; } }; },
  };
  const synced = await syncProjectWorkflowControlCard({ store, workflowId: workflow.id, actorId: workflow.ownerId,
    fetchMessage: (id) => channel.messages.fetch(id), sendMessage: (payload) => channel.send(payload) });
  assert.equal(synced.status, "paused");
  assert.equal(synced.version, store.get(workflow.id)?.version);
  assert.equal(editCount, 1);
  assert.equal(sendCount, 0);
  assert.ok(editedPayload);
  assert.equal(synced.controlMessageId, workflow.controlMessageId);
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
