import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  contestPlanningRunKey,
  projectWorkflowPlanningQualitySchema,
  projectWorkflowPlanningSessionSchema,
  SQLiteProjectWorkflowStore,
  type ProjectWorkflow,
} from "../src/services/project-workflow.js";
import { ProjectWorkflowWorker, WorkflowStepError } from "../src/services/project-workflow-worker.js";

function withStore(run: (store: SQLiteProjectWorkflowStore) => void | Promise<void>): Promise<void> {
  const directory = mkdtempSync(join(tmpdir(), "project-workflow-"));
  const store = new SQLiteProjectWorkflowStore(join(directory, "workflow.sqlite"));
  return Promise.resolve().then(() => run(store)).finally(() => { store.close(); rmSync(directory, { recursive: true, force: true }); });
}

function create(store: SQLiteProjectWorkflowStore, overrides: Partial<Parameters<typeof store.create>[0]> = {}): ProjectWorkflow {
  let workflow = store.create({
    id: "project-1", idempotencyKey: "contest:1", ownerId: "owner-1", guildId: "guild-1",
    title: "합성 공모전", source: { kind: "contest", ref: "https://example.test/notice/1" },
    now: 1_000, ...overrides,
  });
  if (!workflow.controlMessageId) {
    workflow = store.setDiscordProject(workflow.id, workflow.ownerId, workflow.version, "category-1", { overview: "overview-1", research: "research-1" }, workflow.updatedAt + 1);
    workflow = store.setControlMessage(workflow.id, workflow.ownerId, workflow.version, "control-message-1", workflow.updatedAt + 1);
  }
  return workflow;
}
const consensusDigest = "a".repeat(64);
const planArtifactText = `## 최종 통합 기획안\n\n검증된 계획.\n\n## 최종 동일 버전 상호 승인\n\n- SHA-256: ${consensusDigest}`;
const planDigest = createHash("sha256").update(planArtifactText).digest("hex");
const passingPlanningQuality = { minimumScore: 50 as const, revisionRounds: 1, rubricKind: "official" as const, rubricVerified: true,
  consensus: { planVersion: "plan-v1", planDigest: consensusDigest, blockingIssues: [], approvals: [
    { role: "iseol" as const, decision: "approve" as const, blockers: [], rationale: "확인" },
    { role: "guinyoon" as const, decision: "approve" as const, blockers: [], rationale: "확인" },
  ] }, passed: true,
  candidates: [{ role: "iseol" as const, initialSelfScore: 52, initialPeerScore: 48, selfScore: 65, peerScore: 60, blockingIssues: 0 },
    { role: "guinyoon" as const, initialSelfScore: 49, initialPeerScore: 55, selfScore: 70, peerScore: 61, blockingIssues: 0 }] };

test("legacy score-only pass markers are routed to a consensus-required run", () => {
  const legacy = {
    status: "awaiting_owner", stage: "plan_approval", planVersion: "old-plan", planDigest: "a".repeat(64),
    planningQuality: { rubricKind: "official", rubricVerified: true, passed: true,
      candidates: [{ role: "iseol", selfScore: 100, peerScore: 100, blockingIssues: 0 },
        { role: "guinyoon", selfScore: 100, peerScore: 100, blockingIssues: 0 }] },
  } as unknown as ProjectWorkflow;
  assert.equal(contestPlanningRunKey("contest:guild:contest", legacy), "contest:guild:contest:quality-v1");
});

test("project workflow creation is idempotent and starts research automatically", () => withStore((store) => {
  const first = create(store);
  const duplicate = create(store, { id: "project-duplicate" });
  assert.equal(first.id, duplicate.id);
  assert.equal(first.stage, "research");
  assert.equal(first.autoMode, true);
  assert.equal(first.version, 3);
}));

test("project workflow worker keeps polling after a transient claim failure", async () => withStore(async (store) => {
  const originalClaimNext = store.claimNext.bind(store);
  let attempts = 0;
  store.claimNext = ((...args: Parameters<typeof store.claimNext>) => {
    attempts++;
    if (attempts === 1) throw new Error("transient failure with private details");
    return originalClaimNext(...args);
  }) as typeof store.claimNext;
  const worker = new ProjectWorkflowWorker(store, {}, { idleDelayMs: 50 });
  const controller = new AbortController();
  const stop = setTimeout(() => controller.abort(), 125);
  try {
    await assert.doesNotReject(worker.run(controller.signal));
    assert.ok(attempts >= 2, `expected recovery polling, got ${attempts} attempt(s)`);
  } finally {
    clearTimeout(stop);
  }
}));

test("a legacy plan starts one stable rubric-based run while other workflow states keep their key", () => {
  const legacy = { status: "awaiting_owner", stage: "plan_approval", planningQuality: undefined } as ProjectWorkflow;
  assert.equal(contestPlanningRunKey("contest:guild:contest", legacy), "contest:guild:contest:quality-v1");
  assert.equal(contestPlanningRunKey("contest:guild:contest", null), "contest:guild:contest");
  assert.equal(contestPlanningRunKey("contest:guild:contest", { ...legacy, planVersion: "plan-v1", planDigest,
    artifacts: [{ digest: planDigest, text: planArtifactText }], planningQuality: passingPlanningQuality }), "contest:guild:contest");
});

test("legacy score-only planning quality fails closed until consensus exists", () => {
  const legacy = projectWorkflowPlanningQualitySchema.safeParse({ targetScore: 90, revisionRounds: 2,
    rubricKind: "official", rubricVerified: true, passed: true,
    candidates: [{ role: "iseol", selfScore: 91, peerScore: 92, blockingIssues: 0 },
      { role: "guinyoon", selfScore: 93, peerScore: 94, blockingIssues: 0 }] });
  assert.equal(legacy.success, false);
});

test("loading an older saved planning session keeps legacy feedback as required revision work", () => {
  const directory = mkdtempSync(join(tmpdir(), "project-workflow-legacy-session-"));
  const path = join(directory, "workflow.sqlite");
  const store = new SQLiteProjectWorkflowStore(path);
  const db = new DatabaseSync(path);
  try {
    const workflow = create(store);
    const criteria = [
      { name: "A", weight: 50, description: "", score: 60, evidence: "근거" },
      { name: "B", weight: 50, description: "", score: 60, evidence: "근거" },
    ];
    const legacyRequired = "기존 세션의 피드백은 새 분류 전까지 필수 수정으로 승계한다.";
    const candidate = (role: "iseol" | "guinyoon") => ({ role, markdown: "기획안 ".repeat(80), criteria,
      selfScore: 60, peerScore: 60, feedback: [legacyRequired], blockingIssues: [] });
    const legacy = { ...workflow, planningSession: { phase: "review", rubric: { kind: "internal", verified: true,
      sourceUrls: [], criteria: criteria.map(({ name, weight, description }) => ({ name, weight, description })) },
      candidates: [candidate("iseol"), candidate("guinyoon")], revisionRounds: 0, reviewRound: 1, history: [] } };
    db.prepare("UPDATE project_workflows SET payload=? WHERE workflow_id=?").run(JSON.stringify(legacy), workflow.id);

    const restored = store.get(workflow.id);
    assert.deepEqual(restored?.planningSession?.candidates.map((item) => item.requiredRevisions), [[legacyRequired], [legacyRequired]]);
    assert.deepEqual(restored?.planningSession?.candidates.map((item) => item.optionalNotes), [[], []]);
    assert.deepEqual(restored?.planningSession?.candidates.map((item) => item.repeatedFeedback), [[], []]);
    assert.deepEqual(restored?.planningSession?.candidates.map((item) => item.repeatedBlockingIssues), [[], []]);
  } finally {
    db.close();
    store.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("planning session storage accepts the full peer feedback limit", () => {
  const criteria = [
    { name: "A", weight: 50, description: "", score: 60, evidence: "근거" },
    { name: "B", weight: 50, description: "", score: 60, evidence: "근거" },
  ];
  const candidate = (role: "iseol" | "guinyoon") => ({ role, markdown: "기획안 ".repeat(80), criteria,
    selfScore: 60, peerScore: 60, feedback: Array.from({ length: 12 }, (_, index) => `피드백 ${index + 1}`), blockingIssues: [],
    repeatedBlockingIssues: [], repeatedFeedback: [] });
  const session = { phase: "review" as const,
    rubric: { kind: "internal" as const, verified: true, sourceUrls: [], criteria: criteria.map(({ name, weight, description }) => ({ name, weight, description })) },
    candidates: [candidate("iseol"), candidate("guinyoon")], revisionRounds: 0, reviewRound: 1, history: [] };

  assert.equal(projectWorkflowPlanningSessionSchema.parse(session).candidates[0]?.feedback.length, 12);
});

test("worker cannot claim a project before its category, channels, and control card are durable", () => withStore((store) => {
  const workflow = store.create({ id: "project-1", idempotencyKey: "contest:1", ownerId: "owner-1", guildId: "guild-1",
    title: "합성 공모전", source: { kind: "contest", ref: "https://example.test/notice/1" }, now: 1_000 });
  assert.equal(store.claimNext("worker", 1_010, 10_000), null);
  const space = store.setDiscordProject(workflow.id, workflow.ownerId, workflow.version, "category-1", { overview: "overview-1" }, 1_020);
  assert.equal(store.claimNext("worker", 1_030, 10_000), null);
  store.setControlMessage(workflow.id, workflow.ownerId, space.version, "control-message-1", 1_040);
  assert.ok(store.claimNext("worker", 1_050, 10_000));
}));

test("explicit room reset can rebind a paused runnable workflow while preserving its stage and clearing stale card ID", () => withStore((store) => {
  const workflow = create(store);
  const card = store.setControlMessage(workflow.id, workflow.ownerId, workflow.version, "message-old", 1_020);
  const paused = store.stop(workflow.ownerId, workflow.id, card.version, 1_030);
  const rebound = store.resetDiscordProject(workflow.id, workflow.ownerId, paused.version, "category-new", { overview: "overview-new" }, 1_040);
  assert.equal(rebound.categoryId, "category-new");
  assert.deepEqual(rebound.channels, { overview: "overview-new" });
  assert.equal(rebound.controlMessageId, undefined);
  assert.equal(rebound.stage, paused.stage);
  assert.equal(rebound.status, "paused");
  assert.throws(() => store.resetDiscordProject(workflow.id, "other-owner", rebound.version, "category-third", { overview: "overview-third" }), /owner_only/u);
}));

test("only the owner can stop and a stop fences an outstanding worker claim", () => withStore((store) => {
  const workflow = create(store);
  const claim = store.claimNext("worker-a", 1_010, 60_000);
  assert.ok(claim);
  assert.throws(() => store.stop("other-user", workflow.id, workflow.version, 1_020), /owner_only/u);
  const stopped = store.stop("owner-1", workflow.id, workflow.version, 1_020);
  assert.equal(stopped.status, "paused");
  assert.equal(stopped.autoMode, false);
  assert.equal(store.completeStep(workflow.id, claim!.claimToken, workflow.version, {
    nextStage: "debate", eventId: "event-1", outputRef: "research-1", now: 1_030,
  }), false);
  assert.equal(store.get(workflow.id)?.stage, "research");
}));

test("claim lease prevents concurrent work and expired claims can be recovered", () => withStore((store) => {
  const workflow = create(store);
  const first = store.claimNext("worker-a", 1_010, 1_000);
  assert.ok(first);
  assert.equal(store.claimNext("worker-b", 1_500, 1_000), null);
  const recovered = store.claimNext("worker-b", 2_011, 1_000);
  assert.ok(recovered);
  assert.notEqual(recovered.claimToken, first.claimToken);
  assert.equal(store.completeStep(workflow.id, first.claimToken, workflow.version, {
    nextStage: "debate", eventId: "stale-event", outputRef: "stale", now: 1_112,
  }), false);
}));

test("plan approval is bound to exact version and digest, and development needs a second owner action", () => withStore((store) => {
  let workflow = create(store);
  const research = store.claimNext("worker", 1_010, 10_000)!;
  assert.equal(store.completeStep(workflow.id, research.claimToken, workflow.version, {
    nextStage: "debate", eventId: "research-done", outputRef: "research-1", now: 1_020,
  }), true);
  workflow = store.get(workflow.id)!;
  const debate = store.claimNext("worker", 1_030, 10_000)!;
  assert.equal(store.completeStep(workflow.id, debate.claimToken, workflow.version, {
    nextStage: "plan_approval", eventId: "debate-done", outputRef: "plan-v1", outputText: planArtifactText, outputDigest: planDigest, planVersion: "plan-v1", planningQuality: passingPlanningQuality, now: 1_040,
  }), true);
  workflow = store.get(workflow.id)!;
  assert.equal(workflow.status, "awaiting_owner");
  assert.throws(() => store.approvePlan("owner-1", workflow.id, workflow.version - 1, "plan-v1", planDigest, 1_050), /stale_workflow_version/u);
  assert.throws(() => store.approvePlan("owner-1", workflow.id, workflow.version, "plan-v1", "b".repeat(64), 1_050), /plan_digest_mismatch/u);
  workflow = store.approvePlan("owner-1", workflow.id, workflow.version, "plan-v1", planDigest, 1_050);
  assert.equal(workflow.stage, "development_approval");
  assert.equal(workflow.status, "awaiting_owner");
  assert.equal(store.claimNext("worker", 1_060, 10_000), null);
  workflow = store.startDevelopment("owner-1", workflow.id, workflow.version, planDigest, 1_060);
  assert.equal(workflow.stage, "development");
  assert.equal(workflow.status, "running");
  assert.equal(workflow.autoMode, true);
}));

test("safe steps advance once, failures consume a bounded retry budget, and exhausted work pauses", () => withStore((store) => {
  let workflow = create(store);
  const claim = store.claimNext("worker", 1_010, 10_000)!;
  assert.equal(store.failStep(workflow.id, claim.claimToken, workflow.version, "temporary", true, 1_020), "retry");
  workflow = store.get(workflow.id)!;
  assert.equal(workflow.attempts, 1);
  const retry = store.claimNext("worker", 2_030, 10_000)!;
  assert.equal(store.failStep(workflow.id, retry.claimToken, workflow.version, "temporary", true, 2_040), "retry");
  workflow = store.get(workflow.id)!;
  const finalTry = store.claimNext("worker", 4_050, 10_000)!;
  assert.equal(store.failStep(workflow.id, finalTry.claimToken, workflow.version, "temporary", true, 4_060), "paused");
  workflow = store.get(workflow.id)!;
  assert.equal(workflow.status, "paused");
  assert.equal(workflow.autoMode, false);
  assert.equal(workflow.lastErrorCode, "temporary");
}));

test("worker failure codes preserve nested service error identifiers", () => withStore((store) => {
  const workflow = create(store);
  const claim = store.claimNext("worker", workflow.updatedAt + 1, 10_000)!;
  assert.equal(store.failStep(workflow.id, claim.claimToken, workflow.version, "planning_peer_review_failed:planning_rubric_invalid", false, workflow.updatedAt + 2), "paused");
}));

test("completed event replay is idempotent and conflicting payload is rejected", () => withStore((store) => {
  const workflow = create(store);
  const claim = store.claimNext("worker", 1_010, 10_000)!;
  const transition = { nextStage: "debate" as const, eventId: "research-done", outputRef: "research-1", now: 1_020 };
  assert.equal(store.completeStep(workflow.id, claim.claimToken, workflow.version, transition), true);
  assert.equal(store.completeStep(workflow.id, claim.claimToken, workflow.version, transition), true);
  assert.equal(store.get(workflow.id)?.version, workflow.version + 1);
  assert.throws(() => store.completeStep(workflow.id, claim.claimToken, workflow.version, {
    ...transition, outputRef: "different",
  }), /event_id_conflict/u);
}));

test("workflow output is stored as a digest-checked durable artifact for later review", () => withStore((store) => {
  const workflow = create(store);
  const claim = store.claimNext("worker", 1_010, 10_000)!;
  const outputText = "합성 조사 요약";
  const outputDigest = createHash("sha256").update(outputText).digest("hex");
  assert.throws(() => store.completeStep(workflow.id, claim.claimToken, workflow.version, {
    nextStage: "debate", eventId: "bad-output", outputRef: "research-1", outputText, outputDigest: "b".repeat(64),
  }), /artifact_digest_mismatch/u);
  assert.equal(store.completeStep(workflow.id, claim.claimToken, workflow.version, {
    nextStage: "debate", eventId: "good-output", outputRef: "research-1", outputText, outputDigest,
  }), true);
  const saved = store.get(workflow.id)!;
  assert.equal(saved.artifacts?.[0]?.text, outputText);
  assert.equal(saved.artifacts?.[0]?.digest, outputDigest);
}));

test("automatic worker advances research and debate, then stops at the plan approval gate", async () => withStore(async (store) => {
  const workflow = create(store);
  const calls: string[] = [];
  const worker = new ProjectWorkflowWorker(store, {
    research: async () => { calls.push("research"); return { nextStage: "debate", eventId: "research-e", outputRef: "research-1", now: 2_000 }; },
    debate: async () => { calls.push("debate"); return { nextStage: "plan_approval", eventId: "debate-e", outputRef: "plan-v1", outputText: planArtifactText, planVersion: "plan-v1", planningQuality: passingPlanningQuality, now: 3_000 }; },
  }, { workerId: "worker-auto", leaseMs: 10_000, stepTimeoutMs: 500 });
  assert.equal((await worker.processNext(1_010)).status, "completed");
  assert.equal((await worker.processNext(2_010)).status, "awaiting_owner");
  assert.equal((await worker.processNext(3_010)).status, "idle");
  assert.deepEqual(calls, ["research", "debate"]);
  assert.equal(store.get(workflow.id)?.status, "awaiting_owner");
}));

test("owner stop aborts active work and prevents its late result from advancing the workflow", async () => withStore(async (store) => {
  const workflow = create(store);
  let entered!: () => void;
  const started = new Promise<void>((resolve) => { entered = resolve; });
  const worker = new ProjectWorkflowWorker(store, {
    research: async (_workflow, signal) => new Promise((resolve, reject) => {
      entered();
      signal.addEventListener("abort", () => reject(new WorkflowStepError("cancelled", false)), { once: true });
    }),
  }, { workerId: "worker-auto", leaseMs: 10_000, stepTimeoutMs: 1_000 });
  const running = worker.processNext(1_010);
  await started;
  const current = store.get(workflow.id)!;
  store.stop("owner-1", workflow.id, current.version, 1_020);
  worker.cancelWorkflow(workflow.id);
  assert.equal((await running).status, "stale");
  assert.equal(store.get(workflow.id)?.stage, "research");
  assert.equal(store.get(workflow.id)?.status, "paused");
}));

test("unknown worker failure pauses instead of retrying forever", async () => withStore(async (store) => {
  const workflow = create(store);
  const worker = new ProjectWorkflowWorker(store, {
    research: async () => { throw new Error("secret or provider detail"); },
  }, { workerId: "worker-auto", leaseMs: 10_000, stepTimeoutMs: 500 });
  assert.equal((await worker.processNext(1_010)).status, "paused");
  const after = store.get(workflow.id)!;
  assert.equal(after.autoMode, false);
  assert.equal(after.lastErrorCode, "step_failed");
}));

test("worker pauses safely when a workflow error code contains unpersistable diagnostics", async () => withStore(async (store) => {
  const workflow = create(store);
  const worker = new ProjectWorkflowWorker(store, {
    research: async () => { throw new WorkflowStepError("planning_final_synthesis_incomplete:공식 평가기준 대응,양식 기본정보", false); },
  }, { workerId: "worker-safe-workflow-code", leaseMs: 10_000, stepTimeoutMs: 500 });

  assert.equal((await worker.processNext(1_010)).status, "paused");
  const after = store.get(workflow.id)!;
  assert.equal(after.status, "paused");
  assert.equal(after.autoMode, false);
  assert.equal(after.lastErrorCode, "workflow_error_code_invalid");
}));

test("worker reports safe validation paths without persisting validation messages", async () => withStore(async (store) => {
  const workflow = create(store);
  const validationError = Object.assign(new Error("private submitted value"), {
    name: "ZodError", issues: [{ path: ["planningSession", "candidates", 0, "feedback"], message: "private submitted value" }],
  });
  const worker = new ProjectWorkflowWorker(store, { research: async () => { throw validationError; } },
    { workerId: "worker-safe-diagnostics", leaseMs: 10_000, stepTimeoutMs: 500 });

  assert.equal((await worker.processNext(1_010)).status, "paused");
  const after = store.get(workflow.id)!;
  assert.equal(after.lastErrorCode, "workflow_validation_failed:planningsession_candidates_item_feedback");
  assert.equal(JSON.stringify(after).includes("private submitted value"), false);
}));

test("worker redacts dynamic validation path keys and bounds malformed paths", async () => withStore(async (store) => {
  const workflow = create(store);
  const validationError = Object.assign(new Error("invalid dynamic record entry"), {
    name: "ZodError", issues: [{ path: ["record", "customersecret", "x".repeat(500), ...Array(10).fill("feedback")] }],
  });
  const worker = new ProjectWorkflowWorker(store, { research: async () => { throw validationError; } },
    { workerId: "worker-safe-dynamic-path", leaseMs: 10_000, stepTimeoutMs: 500 });

  assert.equal((await worker.processNext(1_010)).status, "paused");
  const after = store.get(workflow.id)!;
  assert.equal(after.lastErrorCode, "workflow_validation_failed:field_field_field_feedback_feedback_feedback_feedback");
  assert.equal(JSON.stringify(after).includes("customersecret"), false);
  assert.ok((after.lastErrorCode.split(":")[1]?.split("_").length ?? 0) <= 8);
  assert.ok(after.lastErrorCode.length <= 80);
}));

test("worker safely falls back when malformed validation diagnostics throw", async () => withStore(async (store) => {
  const workflow = create(store);
  const issue = Object.defineProperty({}, "path", { get() { throw new Error("private diagnostic value"); } });
  const validationError = Object.assign(new Error("invalid payload"), { name: "ZodError", issues: [issue] });
  const worker = new ProjectWorkflowWorker(store, { research: async () => { throw validationError; } },
    { workerId: "worker-malformed-diagnostic", leaseMs: 10_000, stepTimeoutMs: 500 });

  assert.equal((await worker.processNext(1_010)).status, "paused");
  const after = store.get(workflow.id)!;
  assert.equal(after.lastErrorCode, "step_failed");
  assert.equal(JSON.stringify(after).includes("private diagnostic value"), false);
}));

test("worker reports only bounded project workflow source locations", async () => withStore(async (store) => {
  const workflow = create(store);
  const typeError = Object.assign(new TypeError("private provider detail"), {
    stack: "TypeError: private provider detail\n    at run (C:\\src\\project-workflow-planning.js:206:13)\n    at run (C:\\private\\secret.js:9:1)",
  });
  const worker = new ProjectWorkflowWorker(store, { research: async () => { throw typeError; } },
    { workerId: "worker-safe-source-location", leaseMs: 10_000, stepTimeoutMs: 500 });

  assert.equal((await worker.processNext(1_010)).status, "paused");
  const after = store.get(workflow.id)!;
  assert.equal(after.lastErrorCode, "type_error:project-workflow-planning:206");
  assert.equal(JSON.stringify(after).includes("private provider detail"), false);
  assert.equal(JSON.stringify(after).includes("secret.js"), false);
}));

test("worker does not persist arbitrary provider error codes", async () => withStore(async (store) => {
  const workflow = create(store);
  const providerError = Object.assign(new Error("provider failure"), { code: "sk_test_secret_123456789" });
  const worker = new ProjectWorkflowWorker(store, { research: async () => { throw providerError; } },
    { workerId: "worker-safe-provider-code", leaseMs: 10_000, stepTimeoutMs: 500 });

  assert.equal((await worker.processNext(1_010)).status, "paused");
  const after = store.get(workflow.id)!;
  assert.equal(after.lastErrorCode, "step_failed");
  assert.equal(JSON.stringify(after).includes("sk_test_secret_123456789"), false);
}));

test("retryable failures wait before another claim", () => withStore((store) => {
  const workflow = create(store);
  const claim = store.claimNext("worker", 1_010, 10_000)!;
  assert.equal(store.failStep(workflow.id, claim.claimToken, workflow.version, "temporary", true, 1_020), "retry");
  assert.equal(store.claimNext("worker", 1_500, 10_000), null);
  assert.ok(store.claimNext("worker", 2_021, 10_000));
}));

test("automatic troubleshooting is capped at three fix passes and then pauses for the owner", () => withStore((store) => {
  let workflow = create(store);
  for (const [nextStage, eventId] of [["debate", "r"], ["plan_approval", "p"]] as const) {
    const claim = store.claimNext("worker", workflow.updatedAt + 1, 10_000)!;
    store.completeStep(workflow.id, claim.claimToken, workflow.version, {
      nextStage, eventId, outputRef: eventId, ...(nextStage === "plan_approval" ? { planVersion: "plan-v1", outputText: planArtifactText, planningQuality: passingPlanningQuality } : {}),
      now: workflow.updatedAt + 2,
    });
    workflow = store.get(workflow.id)!;
  }
  workflow = store.approvePlan("owner-1", workflow.id, workflow.version, workflow.planVersion!, workflow.planDigest!);
  workflow = store.startDevelopment("owner-1", workflow.id, workflow.version, workflow.approvedPlanDigest!);
  for (const [nextStage, eventId] of [["security_review", "dev"], ["code_review", "sec"]] as const) {
    const claim = store.claimNext("worker", workflow.updatedAt + 1, 10_000)!;
    store.completeStep(workflow.id, claim.claimToken, workflow.version, { nextStage, eventId, outputRef: eventId, now: workflow.updatedAt + 2 });
    workflow = store.get(workflow.id)!;
  }
  for (let pass = 1; pass <= 3; pass += 1) {
    const review = store.claimNext("worker", workflow.updatedAt + 1, 10_000)!;
    store.completeStep(workflow.id, review.claimToken, workflow.version, { nextStage: "troubleshooting", eventId: `review-${pass}`, outputRef: `review-${pass}`, now: workflow.updatedAt + 2 });
    workflow = store.get(workflow.id)!;
    const fix = store.claimNext("worker", workflow.updatedAt + 1, 10_000)!;
    store.completeStep(workflow.id, fix.claimToken, workflow.version, { nextStage: "security_review", eventId: `fix-${pass}`, outputRef: `fix-${pass}`, now: workflow.updatedAt + 2 });
    workflow = store.get(workflow.id)!;
    const security = store.claimNext("worker", workflow.updatedAt + 1, 10_000)!;
    store.completeStep(workflow.id, security.claimToken, workflow.version, { nextStage: "code_review", eventId: `security-${pass}`, outputRef: `security-${pass}`, now: workflow.updatedAt + 2 });
    workflow = store.get(workflow.id)!;
  }
  const lastReview = store.claimNext("worker", workflow.updatedAt + 1, 10_000)!;
  store.completeStep(workflow.id, lastReview.claimToken, workflow.version, { nextStage: "troubleshooting", eventId: "review-exhausted", outputRef: "review-exhausted", now: workflow.updatedAt + 2 });
  workflow = store.get(workflow.id)!;
  const exhaustedClaim = store.claimNext("worker", workflow.updatedAt + 1, 10_000)!;
  assert.equal(store.failStep(workflow.id, exhaustedClaim.claimToken, workflow.version, "troubleshooting_budget_exhausted", false, workflow.updatedAt + 2), "paused");
  const paused = store.get(workflow.id)!;
  assert.equal(paused.status, "paused");
  assert.equal(paused.autoMode, false);
  assert.equal(paused.lastErrorCode, "troubleshooting_budget_exhausted");
}));

test("worker renews an active lease so another process cannot claim long-running work", async () => withStore(async (store) => {
  const workflow = create(store, { now: Date.now() });
  const now = () => Date.now();
  const worker = new ProjectWorkflowWorker(store, {
    research: async (_item, signal) => new Promise((resolve, reject) => {
      const timer = setTimeout(() => resolve({ nextStage: "debate", eventId: "long-research", outputRef: "r1" }), 1_200);
      signal.addEventListener("abort", () => { clearTimeout(timer); reject(new WorkflowStepError("cancelled", false)); }, { once: true });
    }),
  }, { workerId: "worker-a", leaseMs: 1_000, stepTimeoutMs: 4_000, now });
  const running = worker.processNext();
  await new Promise((resolve) => setTimeout(resolve, 1_050));
  assert.equal(store.claimNext("worker-b", now(), 1_000), null);
  assert.equal((await running).status, "completed");
  assert.equal(store.get(workflow.id)?.stage, "debate");
}));
