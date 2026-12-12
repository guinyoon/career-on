import assert from "node:assert/strict";
import { test } from "node:test";
import { roleTaskInputSchema, SQLiteRoleTaskLedger } from "../src/services/role-task-ledger.js";
import { RoleTaskCodexWorkflowRouter } from "../src/services/role-task-codex-workflow-router.js";
import type { ProjectWorkflow } from "../src/services/project-workflow.js";

function workflowTask(role: "iseol" | "guinyoon", persona: "iseol" | "guinyoon") {
  return {
    role,
    kind: "codex.workflow" as const,
    workflowId: "workflow-0001",
    workflowVersion: 1,
    idempotencyKey: `${role}-workflow-0001`,
    payload: { ownerId: "12345678901234567", stage: "research", purpose: "research", persona, prompt: "Research this brief.", planningGuide: "G0 planning method." },
    expiresAt: 20_000,
    now: 10_000,
  };
}

test("role task ledger queues Codex workflow for its matching persona role", () => {
  const ledger = new SQLiteRoleTaskLedger(":memory:");
  try {
    const task = ledger.enqueue(workflowTask("iseol", "iseol"));
    assert.equal(task.role, "iseol");
    assert.equal(task.state, "queued");
    assert.equal(task.payload.planningGuide, "G0 planning method.");
  } finally {
    ledger.close();
  }
});

test("role task ledger rejects Codex workflow persona that differs from its role", () => {
  const result = roleTaskInputSchema.safeParse(workflowTask("iseol", "guinyoon"));
  assert.equal(result.success, false);
  if (!result.success) assert.ok(result.error.issues.some((issue) => issue.path[0] === "role"));
});

test("role task ledger keeps non-workflow Codex work Guinyoon-only", () => {
  const result = roleTaskInputSchema.safeParse({
    role: "iseol",
    kind: "codex.development",
    workflowId: "workflow-0001",
    workflowVersion: 1,
    idempotencyKey: "iseol-development-0001",
    payload: { prompt: "Implement the approved plan." },
    approval: { planDigest: "a".repeat(64), ownerId: "12345678901234567", approvedAt: 10_000, workflowVersion: 1 },
    expiresAt: 20_000,
    now: 10_000,
  });
  assert.equal(result.success, false);
  if (!result.success) assert.ok(result.error.issues.some((issue) => issue.message === "codex_tasks_require_guinyoon_role"));
});

test("Codex research-purpose review requests can run during the debate stage", async () => {
  const ledger = new SQLiteRoleTaskLedger(":memory:");
  try {
    const router = new RoleTaskCodexWorkflowRouter(ledger, () => 10_000, 1, 10_000);
    const workflow = { id: "workflow-0001", ownerId: "12345678901234567", status: "running", stopRequested: false,
      stage: "debate", version: 1, updatedAt: 10_000 } as unknown as ProjectWorkflow;
    const request = router.request({ workflow, purpose: "research", persona: "iseol", requestKey: "peer-review-0",
      text: "Evaluate the peer plan with web research.", signal: new AbortController().signal })
      .then((value) => ({ value }), (error: unknown) => ({ error }));
    const task = ledger.claimNext("iseol", "test-worker", 10_000, 2_000);
    assert.ok(task, "review request should be accepted in the debate stage");
    // Research workers on older bot releases accept `research` as their wire
    // stage; debate context remains in the request prompt and workflow record.
    assert.equal(task.payload.stage, "research");
    ledger.settle({ id: task.id, role: task.role, workerId: "test-worker", leaseToken: task.leaseToken,
      state: "completed", now: 10_001, result: { model: "gpt-6-luna", text: "peer review complete" } });
    const outcome = await request;
    assert.ok("value" in outcome, "debate-stage research task should return the reviewer response");
    if ("value" in outcome) assert.equal(outcome.value.text, "peer review complete");
  } finally {
    ledger.close();
  }
});
