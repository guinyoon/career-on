import { createHash } from "node:crypto";
import { RoleTaskError, SQLiteRoleTaskLedger, type RoleTaskKind, type RoleTaskRole } from "./role-task-ledger.js";
import type { ChatGPTPlanClient } from "./chatgpt-plan.js";

type ChatGPTRequest = Parameters<ChatGPTPlanClient["request"]>[0];
type RoutedResponse = Awaited<ReturnType<ChatGPTPlanClient["request"]>>;

/** Coordinator-side GPT port: enqueue to the owning server and wait for its durable result. */
export class RoleTaskChatGPTRouter {
  constructor(private readonly ledger: SQLiteRoleTaskLedger, private readonly now: () => number = Date.now,
    private readonly pollMs = 350, private readonly ttlMs = 12 * 60_000) {}

  async request(input: ChatGPTRequest): Promise<RoutedResponse> {
    if (!input.workflowId || !input.workflowVersion || !input.requestKey) throw new RoleTaskError("workflow_task_binding_required");
    const role: RoleTaskRole = input.name === "iseol" ? "iseol" : "guinyoon";
    const kind: RoleTaskKind = input.purpose === "plan" ? "gpt.plan"
      : input.purpose === "research" ? "gpt.research"
        : input.purpose === "review" ? "gpt.review" : "gpt.debate";
    const idempotencyKey = createHash("sha256").update([
      input.workflowId, input.workflowVersion, role, input.requestKey, input.purpose, input.model ?? "default",
    ].join("\u0000")).digest("hex");
    const createdAt = this.now();
    const task = this.ledger.enqueue({ role, kind, workflowId: input.workflowId, workflowVersion: input.workflowVersion,
      idempotencyKey, payload: { prompt: input.text }, expiresAt: createdAt + this.ttlMs, now: createdAt });
    const cancel = () => { try { this.ledger.cancel(task.id, role, input.workflowVersion!, this.now()); } catch { /* terminal/unknown tasks stay fenced */ } };
    input.signal?.addEventListener("abort", cancel, { once: true });
    const endAt = Math.min(task.expiresAt, createdAt + this.ttlMs);
    try {
      while (this.now() < endAt) {
        if (input.signal?.aborted) { cancel(); throw new RoleTaskError("workflow_stopped"); }
        const current = this.ledger.get(task.id);
        if (!current) throw new RoleTaskError("role_task_not_found");
        if (current.state === "completed") {
          const text = current.result?.text;
          const model = current.result?.model;
          if (typeof text !== "string" || typeof model !== "string") throw new RoleTaskError("invalid_role_task_result");
          return { model: { slug: model, display_name: model }, text };
        }
        if (current.state === "failed") throw new RoleTaskError(current.errorCode ?? "role_task_failed");
        if (["uncertain", "expired", "cancelled"].includes(current.state)) throw new RoleTaskError(`role_task_${current.state}`);
        await delay(this.pollMs, input.signal);
      }
      throw new RoleTaskError("role_task_timeout");
    } finally { input.signal?.removeEventListener("abort", cancel); }
  }
}

function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) { resolve(); return; }
    const timer = setTimeout(done, ms); timer.unref?.();
    function done() { clearTimeout(timer); signal?.removeEventListener("abort", done); resolve(); }
    signal?.addEventListener("abort", done, { once: true });
  });
}
