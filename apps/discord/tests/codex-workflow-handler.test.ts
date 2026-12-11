import assert from "node:assert/strict";
import { test } from "node:test";
import { access } from "node:fs/promises";
import { createCodexWorkflowHandler } from "../src/services/codex-workflow-handler.js";
import type { RoleTaskWorkerTask } from "../src/services/role-task-worker.js";

function task(purpose: "research" | "plan" | "review" = "research"): RoleTaskWorkerTask {
  return { id: "workflow-task-0001", role: "guinyoon", kind: "codex.workflow", workflowId: "workflow-1", workflowVersion: 3,
    payload: { ownerId: "12345678901234567", stage: purpose === "research" ? "research" : purpose === "plan" ? "debate" : "code_review",
      purpose, persona: "iseol", prompt: "Review this contest brief." }, expiresAt: Date.now() + 60_000, attempts: 1,
    leaseToken: "lease-token-1234567890123456", leaseUntil: Date.now() + 30_000,
    ...(purpose === "review" ? { approval: { planDigest: "a".repeat(64), ownerId: "12345678901234567", approvedAt: Date.now(), workflowVersion: 3 } } : {}) };
}

test("Codex workflow handler uses an empty temporary read-only workspace and enables live search only for research", async () => {
  const calls: Array<{ cwd: string; prompt: string; sandbox: string; webSearch?: boolean }> = [];
  const handler = createCodexWorkflowHandler({ ownerIds: new Set(["12345678901234567"]), runCodex: async (input) => {
    calls.push({ cwd: input.cwd, prompt: input.prompt, sandbox: input.sandbox, webSearch: input.webSearch });
    return "researched result";
  } });
  const result = await handler(task("research"), new AbortController().signal);
  assert.deepEqual(result, { model: "gpt-6-luna", text: "researched result" });
  assert.equal(calls[0]?.sandbox, "read-only");
  assert.equal(calls[0]?.webSearch, true);
  assert.match(calls[0]?.prompt ?? "", /live web search/u);
  await assert.rejects(access(calls[0]!.cwd));

  await handler(task("plan"), new AbortController().signal);
  assert.equal(calls[1]?.webSearch, false);
  assert.equal(calls[1]?.sandbox, "read-only");
});

test("Codex workflow handler rejects unauthorized owners and unapproved code reviews before execution", async () => {
  let calls = 0;
  const handler = createCodexWorkflowHandler({ ownerIds: new Set(["12345678901234567"]), runCodex: async () => { calls++; return "unexpected"; } });
  const unauthorized = task();
  unauthorized.payload.ownerId = "76543210987654321";
  await assert.rejects(handler(unauthorized, new AbortController().signal), /codex_workflow_owner_not_authorized/u);
  const review = task("review");
  delete review.approval;
  await assert.rejects(handler(review, new AbortController().signal), /codex_workflow_review_approval_required/u);
  assert.equal(calls, 0);
});
