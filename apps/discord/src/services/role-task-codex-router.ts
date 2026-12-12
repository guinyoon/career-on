import { createHash } from "node:crypto";
import { RoleTaskError, SQLiteRoleTaskLedger } from "./role-task-ledger.js";
import type { ProjectWorkflow } from "./project-workflow.js";

export class RoleTaskCodexRouter {
  constructor(private readonly ledger: SQLiteRoleTaskLedger, private readonly workspaceId: string,
    private readonly now: () => number = Date.now, private readonly pollMs = 350, private readonly ttlMs = 14 * 60_000) {
    if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/u.test(workspaceId)) throw new Error("invalid_role_task_codex_workspace_id");
  }

  async run(input: { workflow: ProjectWorkflow; mode: "implement" | "troubleshoot" | "security-review" | "code-review"; plan: string; priorFindings: string; signal: AbortSignal }) {
    const workflow = input.workflow;
    const digest = workflow.approvedPlanDigest;
    if (!digest || !/^[a-f0-9]{64}$/u.test(digest) || workflow.approvedPlanVersion === undefined) throw new RoleTaskError("approved_plan_missing");
    if (!workflow.autoMode || workflow.stopRequested || workflow.status !== "running") throw new RoleTaskError("workflow_not_running");
    const expectedStage = input.mode === "implement" ? "development" : input.mode === "troubleshoot" ? "troubleshooting"
      : input.mode === "security-review" ? "security_review" : "code_review";
    if (workflow.stage !== expectedStage) throw new RoleTaskError("workflow_stage_mismatch");
    if (createHash("sha256").update(input.plan).digest("hex") !== digest) throw new RoleTaskError("approved_plan_digest_mismatch");
    if (input.signal.aborted) throw new RoleTaskError("workflow_stopped");
    const kind = input.mode === "implement" || input.mode === "troubleshoot" ? "codex.development" as const : "codex.review" as const;
    const now = this.now();
    // Workflow reclaims keep the same version after a process restart. Include the
    // fresh claim token so a new execution attempt cannot collide with a stale task.
    const idempotencyKey = createHash("sha256").update([
      workflow.id, workflow.version, workflow.lease?.claimToken ?? "unleased", input.mode, digest,
    ].join("\0")).digest("hex");
    const task = this.ledger.enqueue({ role: "guinyoon", kind, workflowId: workflow.id, workflowVersion: workflow.version,
      idempotencyKey, payload: { workspaceId: this.workspaceId, mode: input.mode, plan: input.plan,
        priorFindings: input.priorFindings.slice(0, 12_000), planDigest: digest },
      approval: { planDigest: digest, ownerId: workflow.ownerId, approvedAt: workflow.approvedPlanAt ?? workflow.updatedAt, workflowVersion: workflow.version },
      expiresAt: now + this.ttlMs, now });
    const cancel = () => { try { this.ledger.cancel(task.id, "guinyoon", workflow.version, this.now()); } catch { /* terminal work stays fenced */ } };
    input.signal.addEventListener("abort", cancel, { once: true });
    try {
      while (this.now() < task.expiresAt) {
        if (input.signal.aborted) { cancel(); throw new RoleTaskError("workflow_stopped"); }
        const current = this.ledger.get(task.id);
        if (!current) throw new RoleTaskError("role_task_not_found");
        if (current.state === "completed") {
          const ref = current.result?.ref; const text = current.result?.text; const needsChanges = current.result?.needsChanges;
          if (typeof ref !== "string" || typeof text !== "string") throw new RoleTaskError("invalid_codex_task_result");
          return { ref, text, ...(typeof needsChanges === "boolean" ? { needsChanges } : {}) };
        }
        if (current.state === "failed") throw new RoleTaskError(current.errorCode ?? "codex_task_failed");
        if (["expired", "uncertain", "cancelled"].includes(current.state)) throw new RoleTaskError(`role_task_${current.state}`);
        await delay(this.pollMs, input.signal);
      }
      throw new RoleTaskError("codex_task_timeout");
    } finally { input.signal.removeEventListener("abort", cancel); }
  }
}

function delay(ms: number, signal: AbortSignal): Promise<void> { return new Promise((resolve) => {
  if (signal.aborted) { resolve(); return; }
  const timer = setTimeout(done, ms); timer.unref?.();
  function done() { clearTimeout(timer); signal.removeEventListener("abort", done); resolve(); }
  signal.addEventListener("abort", done, { once: true });
}); }
