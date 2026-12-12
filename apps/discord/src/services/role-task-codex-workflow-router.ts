import { createHash } from "node:crypto";
import { RoleTaskError, SQLiteRoleTaskLedger } from "./role-task-ledger.js";
import type { ProjectWorkflow } from "./project-workflow.js";

/** Sends each project workflow perspective to that bot role's independently authenticated Codex worker. */
export class RoleTaskCodexWorkflowRouter {
  constructor(private readonly ledger: SQLiteRoleTaskLedger, private readonly now: () => number = Date.now,
    private readonly pollMs = 350, private readonly ttlMs = 14 * 60_000) {}

  async request(input: { workflow: ProjectWorkflow; purpose: "research" | "plan" | "review"; persona: "iseol" | "guinyoon";
    requestKey: string; text: string; planningGuide?: string; signal: AbortSignal }) {
    const workflow = input.workflow;
    if (workflow.status !== "running" || workflow.stopRequested || input.signal.aborted) throw new RoleTaskError("workflow_not_running");
    const allowedStages = input.purpose === "research" ? ["research", "debate"] : input.purpose === "plan" ? ["debate"] : ["code_review"];
    if (!allowedStages.includes(workflow.stage)) throw new RoleTaskError("workflow_stage_mismatch");
    // `research` is also a valid wire stage for a research-purpose task during
    // debate. Older independently deployed role workers only accepted
    // purpose=research with stage=research, so keep the task envelope
    // compatible while the prompt and workflowVersion retain the debate context.
    const stage = input.purpose === "research" ? "research" : workflow.stage;
    if (input.purpose === "review" && (!workflow.approvedPlanDigest || workflow.approvedPlanVersion === undefined)) throw new RoleTaskError("approved_plan_missing");
    if (!/^[A-Za-z0-9._:-]{1,120}$/u.test(input.requestKey)) throw new RoleTaskError("invalid_workflow_request_key");
    // A reclaimed workflow step may have the same version after a coordinator restart,
    // while its prompt or prior task result has changed. Bind the role task to the
    // unique workflow claim so retries never collide with work from a prior claim.
    const idempotencyKey = createHash("sha256").update([
      workflow.id, workflow.version, workflow.lease?.claimToken ?? "unleased", input.requestKey, input.purpose, input.persona,
    ].join("\0")).digest("hex");
    const now = this.now();
    const workerRole = input.persona;
    const task = this.ledger.enqueue({ role: workerRole, kind: "codex.workflow", workflowId: workflow.id,
      workflowVersion: workflow.version, idempotencyKey,
      payload: { ownerId: workflow.ownerId, stage, purpose: input.purpose, persona: input.persona, prompt: input.text.slice(0, 250_000),
        ...(input.planningGuide ? { planningGuide: input.planningGuide.slice(0, 180_000) } : {}) },
      ...(input.purpose === "review" ? { approval: { planDigest: workflow.approvedPlanDigest!, ownerId: workflow.ownerId,
        approvedAt: workflow.approvedPlanAt ?? workflow.updatedAt, workflowVersion: workflow.version } } : {}),
      expiresAt: now + this.ttlMs, now });
    const cancel = () => { try { this.ledger.cancel(task.id, workerRole, workflow.version, this.now()); } catch { /* terminal work stays fenced */ } };
    input.signal.addEventListener("abort", cancel, { once: true });
    try {
      while (this.now() < task.expiresAt) {
        if (input.signal.aborted) { cancel(); throw new RoleTaskError("workflow_stopped"); }
        const current = this.ledger.get(task.id);
        if (!current) throw new RoleTaskError("role_task_not_found");
        if (current.state === "completed") {
          const model = current.result?.model; const text = current.result?.text;
          if (typeof model !== "string" || typeof text !== "string") throw new RoleTaskError("invalid_codex_workflow_result");
          return { model: { slug: model, display_name: `Codex ${model}` }, text };
        }
        if (current.state === "failed") throw new RoleTaskError(current.errorCode ?? "codex_workflow_failed");
        if (["expired", "uncertain", "cancelled"].includes(current.state)) throw new RoleTaskError(`role_task_${current.state}`);
        await delay(this.pollMs, input.signal);
      }
      throw new RoleTaskError("codex_workflow_timeout");
    } finally { input.signal.removeEventListener("abort", cancel); }
  }
}

function delay(ms: number, signal: AbortSignal): Promise<void> { return new Promise((resolve) => {
  if (signal.aborted) { resolve(); return; }
  const timer = setTimeout(done, ms); timer.unref?.();
  function done() { clearTimeout(timer); signal.removeEventListener("abort", done); resolve(); }
  signal.addEventListener("abort", done, { once: true });
}); }
