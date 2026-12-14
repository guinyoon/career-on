import { randomUUID } from "node:crypto";
import {
  SQLiteProjectWorkflowStore,
  type ProjectWorkflow,
  type ProjectWorkflowStage,
  type ProjectWorkflowStepResult,
} from "./project-workflow.js";
import { safeErrorType } from "./safe-error.js";

export type ProjectWorkflowStepHandler = (
  workflow: ProjectWorkflow,
  signal: AbortSignal,
) => Promise<ProjectWorkflowStepResult>;

export type ProjectWorkflowHandlers = Partial<Record<ProjectWorkflowStage, ProjectWorkflowStepHandler>>;

export class WorkflowStepError extends Error {
  constructor(readonly code: string, readonly retryable: boolean) {
    super(code);
    this.name = "WorkflowStepError";
  }
}

export interface ProjectWorkflowWorkerOptions {
  workerId?: string;
  leaseMs?: number;
  stepTimeoutMs?: number;
  idleDelayMs?: number;
  now?: () => number;
  onUpdate?: (workflow: ProjectWorkflow) => void | Promise<void>;
}

export type ProjectWorkflowRunResult =
  | { status: "idle" }
  | { status: "completed"; workflowId: string; stage: ProjectWorkflowStage }
  | { status: "awaiting_owner"; workflowId: string }
  | { status: "retry"; workflowId: string; errorCode: string }
  | { status: "paused"; workflowId: string; errorCode: string }
  | { status: "stale"; workflowId: string };

/** Runs only explicitly queued stages; approval gates are represented by the store and cannot be bypassed. */
export class ProjectWorkflowWorker {
  private readonly workerId: string;
  private readonly leaseMs: number;
  private readonly stepTimeoutMs: number;
  private readonly idleDelayMs: number;
  private readonly now: () => number;
  private readonly onUpdate?: ProjectWorkflowWorkerOptions["onUpdate"];
  private readonly active = new Map<string, AbortController>();

  constructor(
    private readonly store: SQLiteProjectWorkflowStore,
    private readonly handlers: ProjectWorkflowHandlers,
    options: ProjectWorkflowWorkerOptions = {},
  ) {
    this.workerId = options.workerId ?? `project-workflow-${randomUUID()}`;
    this.leaseMs = bounded(options.leaseMs ?? 60_000, 1_000, 15 * 60_000);
    this.stepTimeoutMs = bounded(options.stepTimeoutMs ?? 10 * 60_000, 10, 15 * 60_000);
    this.idleDelayMs = bounded(options.idleDelayMs ?? 1_000, 50, 60_000);
    this.now = options.now ?? Date.now;
    this.onUpdate = options.onUpdate;
  }

  async processNext(now = this.now()): Promise<ProjectWorkflowRunResult> {
    const claim = this.store.claimNext(this.workerId, now, this.leaseMs);
    if (!claim) return { status: "idle" };
    const { workflow, claimToken } = claim;
    const handler = this.handlers[workflow.stage];
    if (!handler) return this.fail(workflow, claimToken, "step_handler_unavailable", false, now);

    const controller = new AbortController();
    this.active.set(workflow.id, controller);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const heartbeat = setInterval(() => {
      if (!this.store.renewClaim(workflow.id, claimToken, workflow.version, this.now(), this.leaseMs)) {
        controller.abort(new WorkflowStepError("lease_lost", false));
      }
    }, Math.max(250, Math.floor(this.leaseMs / 3)));
    heartbeat.unref?.();
    try {
      const timeout = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          controller.abort(new Error("step_timeout"));
          reject(new WorkflowStepError("step_timeout", false));
        }, this.stepTimeoutMs);
        timer.unref?.();
      });
      const result = await Promise.race([handler(structuredClone(workflow), controller.signal), timeout]);
      if (controller.signal.aborted) return { status: "stale", workflowId: workflow.id };
      const completed = this.store.completeStep(workflow.id, claimToken, workflow.version, {
        ...result,
        now: Math.max(this.now(), result.now ?? now),
      });
      if (!completed) return { status: "stale", workflowId: workflow.id };
      const current = this.store.get(workflow.id);
      if (!current) return { status: "stale", workflowId: workflow.id };
      await this.notify(current);
      return current.status === "awaiting_owner"
        ? { status: "awaiting_owner", workflowId: workflow.id }
        : { status: "completed", workflowId: workflow.id, stage: current.stage };
    } catch (error) {
      if (controller.signal.aborted && this.store.get(workflow.id)?.status !== "running") {
        return { status: "stale", workflowId: workflow.id };
      }
      const failure = error instanceof WorkflowStepError ? error : new WorkflowStepError(safeFailureCode(error), false);
      return this.fail(workflow, claimToken, failure.code, failure.retryable, this.now());
    } finally {
      if (timer) clearTimeout(timer);
      clearInterval(heartbeat);
      if (this.active.get(workflow.id) === controller) this.active.delete(workflow.id);
    }
  }

  cancelWorkflow(workflowId: string, reason: unknown = new Error("workflow_stopped")): void {
    this.active.get(workflowId)?.abort(reason);
  }

  async run(signal: AbortSignal): Promise<void> {
    while (!signal.aborted) {
      let result: ProjectWorkflowRunResult;
      try {
        result = await this.processNext();
      } catch (error) {
        if (signal.aborted) break;
        console.warn("Project workflow worker iteration failed", safeErrorType(error));
        await delay(this.idleDelayMs, signal);
        continue;
      }
      if (result.status !== "idle") continue;
      await delay(this.idleDelayMs, signal);
    }
  }

  private async fail(workflow: ProjectWorkflow, claimToken: string, errorCode: string, retryable: boolean, now: number): Promise<ProjectWorkflowRunResult> {
    const outcome = this.store.failStep(workflow.id, claimToken, workflow.version, persistedFailureCode(errorCode), retryable, now);
    if (outcome === "stale") return { status: "stale", workflowId: workflow.id };
    const current = this.store.get(workflow.id);
    if (current) await this.notify(current);
    return outcome === "retry"
      ? { status: "retry", workflowId: workflow.id, errorCode }
      : { status: "paused", workflowId: workflow.id, errorCode };
  }

  private async notify(workflow: ProjectWorkflow): Promise<void> {
    try { await this.onUpdate?.(structuredClone(workflow)); }
    catch { /* notification failure must not replay completed provider work */ }
  }
}

function persistedFailureCode(value: string): string {
  // Workflow failure codes are persisted under a strict, ASCII-only schema.
  // Never let a diagnostic or a future code-format mistake turn failure
  // handling itself into an uncaught validation error that strands a lease.
  return /^[a-z0-9_:-]{1,80}$/u.test(value) ? value : "workflow_error_code_invalid";
}

function bounded(value: number, min: number, max: number): number {
  if (!Number.isInteger(value) || value < min || value > max) throw new Error("invalid_project_workflow_worker_limit");
  return value;
}

const safeValidationFields = new Set([
  "workflow", "planningSession", "candidates", "feedback", "blockingIssues", "repeatedFeedback",
  "repeatedBlockingIssues", "score", "scores", "evidence", "url", "section", "title", "summary",
  "research", "rubric", "criteria", "weight", "status", "stage", "version", "ownerId", "projectId",
].map((field) => field.toLowerCase()));

function safeFailureCode(error: unknown): string {
  try {
    if (!error || typeof error !== "object") return "step_failed";
    const candidate = error as { name?: unknown; issues?: unknown; stack?: unknown };
    if (candidate.name === "ZodError" && Array.isArray(candidate.issues)) {
      const issue = candidate.issues[0] as { path?: unknown } | undefined;
      const rawPath = issue?.path;
      const fields = Array.isArray(rawPath) ? rawPath.slice(0, 8).map((part) => typeof part === "number" ? "item"
        : typeof part === "string" && part.length <= 32 && safeValidationFields.has(part.toLowerCase()) ? part.toLowerCase() : "field") : [];
      const prefix = "workflow_validation_failed:";
      let path = "";
      for (const field of fields) {
        const next = path ? `${path}_${field}` : field;
        if (prefix.length + next.length > 80) break;
        path = next;
      }
      return `${prefix}${path || "unknown"}`;
    }
    const name = String(candidate.name ?? "");
    if (["TypeError", "ReferenceError", "SyntaxError", "RangeError"].includes(name)) {
      const kind = `${name.replace(/Error$/u, "").replace(/([a-z])([A-Z])/gu, "$1_$2").toLowerCase()}_error`;
      if (typeof candidate.stack === "string") {
        for (const line of candidate.stack.slice(0, 16_384).split("\n").slice(1, 12)) {
          const match = /[/\\](project-workflow(?:-[a-z0-9-]+)?)\.js:(\d+):\d+/iu.exec(line);
          if (match) return `${kind}:${match[1]}:${match[2]}`.slice(0, 80);
        }
      }
      return kind;
    }
  } catch {
    // Diagnostic extraction must not prevent the workflow from being paused safely.
  }
  return "step_failed";
}

function delay(milliseconds: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) { resolve(); return; }
    const timer = setTimeout(done, milliseconds);
    function done(): void { clearTimeout(timer); signal.removeEventListener("abort", done); resolve(); }
    signal.addEventListener("abort", done, { once: true });
  });
}
