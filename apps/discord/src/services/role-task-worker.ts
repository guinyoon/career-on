import { roleTaskKindSchema, roleTaskRoleSchema, type RoleTaskKind, type RoleTaskRole } from "./role-task-ledger.js";
import { z } from "zod";

const responseSchema = z.object({
  task: z.object({ id: z.string().min(1).max(120), role: roleTaskRoleSchema,
    kind: roleTaskKindSchema, workflowId: z.string().min(1).max(120), workflowVersion: z.number().int().positive(),
    payload: z.record(z.string(), z.unknown()), expiresAt: z.number().int().positive(),
    approval: z.object({ planDigest: z.string().regex(/^[a-f0-9]{64}$/u), ownerId: z.string().min(1).max(120), approvedAt: z.number().int().positive(), workflowVersion: z.number().int().positive() }).strict().optional(),
    attempts: z.number().int().positive(), leaseToken: z.string().min(16).max(200),
    leaseUntil: z.number().int().positive() }).strict().nullable(),
}).strict();
const statusSchema = z.object({ id: z.string(), role: roleTaskRoleSchema, state: z.string(), workflowVersion: z.number().int().positive() }).strict();

export interface RoleTaskWorkerTask {
  id: string; role: RoleTaskRole; kind: RoleTaskKind; workflowId: string; workflowVersion: number;
  payload: Record<string, unknown>; expiresAt: number; attempts: number; leaseToken: string; leaseUntil: number;
  approval?: { planDigest: string; ownerId: string; approvedAt: number; workflowVersion: number };
}
export type RoleTaskHandler = (task: RoleTaskWorkerTask, signal: AbortSignal) => Promise<Record<string, unknown>>;
export interface RoleTaskWorkerOptions {
  coordinatorUrl: string; token: string; role: RoleTaskRole; workerId: string;
  handlers: Partial<Record<RoleTaskKind, RoleTaskHandler>>;
  fetcher?: typeof fetch; now?: () => number; idleDelayMs?: number;
  onError?: (code: string) => void;
  onHealthy?: (at: number) => void;
}

/** Outbound-only poller. No listener is created; uncertain result delivery is left to lease expiry. */
export class RoleTaskWorker {
  private readonly baseUrl: URL;
  private readonly fetcher: typeof fetch;
  private readonly now: () => number;
  private readonly idleDelayMs: number;
  constructor(private readonly options: RoleTaskWorkerOptions) {
    this.baseUrl = new URL(options.coordinatorUrl);
    if (this.baseUrl.protocol !== "https:" || this.baseUrl.username || this.baseUrl.password || this.baseUrl.search || this.baseUrl.hash) {
      throw new Error("role_task_coordinator_must_be_clean_https_url");
    }
    if (!options.token || options.token.length < 24 || options.token.length > 4096) throw new Error("invalid_role_worker_token");
    if (!/^[A-Za-z0-9._:-]{1,120}$/u.test(options.workerId)) throw new Error("invalid_role_worker_id");
    this.baseUrl.pathname = `${this.baseUrl.pathname.replace(/\/$/u, "")}/`;
    this.fetcher = options.fetcher ?? fetch; this.now = options.now ?? Date.now;
    this.idleDelayMs = bounded(options.idleDelayMs ?? 2_000, 100, 60_000);
  }

  async processOnce(signal: AbortSignal): Promise<"idle" | "completed" | "failed"> {
    const claimResponse = await this.request("/v1/role-tasks/claim", { workerId: this.options.workerId, waitMs: 0, leaseMs: 300_000 }, signal);
    if (!claimResponse.ok) throw new Error(`role_task_claim_http_${claimResponse.status}`);
    const claim = responseSchema.safeParse(await claimResponse.json());
    if (!claim.success) throw new Error("invalid_role_task_claim_response");
    this.options.onHealthy?.(this.now());
    const task = claim.data.task;
    if (!task) return "idle";
    if (task.role !== this.options.role) throw new Error("role_task_role_mismatch");
    const handler = this.options.handlers[task.kind];
    const taskAbort = new AbortController();
    const monitorAbort = new AbortController();
    const monitor = this.watchTask(task, taskAbort, monitorAbort.signal);
    let state: "completed" | "failed" = "completed";
    let result: Record<string, unknown> | undefined;
    let errorCode: string | undefined;
    try {
      if (!handler) throw new Error("role_task_handler_unavailable");
      result = await handler(task, AbortSignal.any([signal, taskAbort.signal]));
      if (signal.aborted || taskAbort.signal.aborted) throw new Error("worker_cancelled");
    } catch (error) {
      state = "failed";
      const candidate = error instanceof Error ? error.message : "role_task_failed";
      errorCode = /^[a-z0-9_:-]{1,80}$/u.test(candidate) ? candidate : "role_task_failed";
    } finally {
      monitorAbort.abort();
      await monitor;
    }
    if (signal.aborted || taskAbort.signal.aborted) return "failed";
    const settlement = await this.request(`/v1/role-tasks/${encodeURIComponent(task.id)}/result`, {
      leaseToken: task.leaseToken, state, ...(result ? { result } : {}), ...(errorCode ? { errorCode } : {}), now: this.now(),
    }, signal);
    if (!settlement.ok) throw new Error(`role_task_settlement_http_${settlement.status}`);
    this.options.onHealthy?.(this.now());
    return state;
  }

  async run(signal: AbortSignal): Promise<void> {
    while (!signal.aborted) {
      try {
        const result = await this.processOnce(signal);
        if (result === "idle") await delay(this.idleDelayMs, signal);
      } catch (error) {
        try { this.options.onError?.(error instanceof Error ? error.message.replace(/[^a-z0-9_:-]/giu, "_").slice(0, 80) : "role_task_worker_failed"); } catch { /* logging cannot stop the worker */ }
        await delay(this.idleDelayMs, signal);
      }
    }
  }

  private request(path: string, body: unknown, signal: AbortSignal): Promise<Response> {
    return this.fetcher(new URL(path.replace(/^\//u, ""), this.baseUrl), {
      method: "POST", headers: { authorization: `Bearer ${this.options.token}`, "content-type": "application/json" },
      body: JSON.stringify(body), signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]),
    });
  }

  private async watchTask(task: RoleTaskWorkerTask, handlerAbort: AbortController, signal: AbortSignal): Promise<void> {
    let nextRenewAt = this.now() + 60_000;
    while (!signal.aborted && !handlerAbort.signal.aborted) {
      try {
        const response = await this.fetcher(new URL(encodeURIComponent(task.id), new URL("v1/role-tasks/", this.baseUrl)), {
          method: "GET", headers: { authorization: `Bearer ${this.options.token}` },
          signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
        });
        if (!response.ok) { handlerAbort.abort(new Error("role_task_status_unavailable")); return; }
        const status = statusSchema.safeParse(await response.json());
        if (!status.success || status.data.role !== this.options.role || status.data.workflowVersion !== task.workflowVersion
          || status.data.id !== task.id || status.data.state !== "leased") {
          handlerAbort.abort(new Error("role_task_no_longer_active")); return;
        }
        if (this.now() >= nextRenewAt) {
          const renewal = await this.request(`/v1/role-tasks/${encodeURIComponent(task.id)}/renew`, { leaseToken: task.leaseToken, leaseMs: 300_000 }, signal);
          if (!renewal.ok) { handlerAbort.abort(new Error("role_task_lease_renewal_failed")); return; }
          nextRenewAt = this.now() + 60_000;
        }
      } catch {
        if (signal.aborted) return;
      }
      await delay(1_000, signal);
    }
  }
}

function bounded(value: number, min: number, max: number): number { if (!Number.isInteger(value) || value < min || value > max) throw new Error("invalid_role_worker_idle_delay"); return value; }
function delay(ms: number, signal: AbortSignal): Promise<void> { return new Promise((resolve) => {
  if (signal.aborted) { resolve(); return; }
  const timer = setTimeout(done, ms); timer.unref?.();
  function done() { clearTimeout(timer); signal.removeEventListener("abort", done); resolve(); }
  signal.addEventListener("abort", done, { once: true });
}); }
