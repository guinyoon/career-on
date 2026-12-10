import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { z } from "zod";

const identifier = z.string().trim().min(1).max(120).regex(/^[A-Za-z0-9][A-Za-z0-9._:-]*$/u);
const idempotencyKey = z.string().min(8).max(160).regex(/^[A-Za-z0-9._:-]+$/u);
const safeText = z.string().trim().min(1).max(8_000);
const MAX_LOG_ENTRIES = 100;
const MAX_LOG_ENTRY_BYTES = 2_000;
const MAX_RESULT_BYTES = 32_000;
const LOG_TRUNCATED = "[로그 생략: 저장 한도 초과]";

export const codexJobRequestSchema = z.object({
  idempotencyKey,
  workspaceId: identifier,
  action: z.enum(["review", "implement", "test"]),
  task: safeText,
}).strict();

export type CodexJobAction = z.infer<typeof codexJobRequestSchema>["action"];
export type CodexJobStatus = "queued" | "running" | "cancelling" | "succeeded" | "failed" | "cancelled";
export type CodexJobScope = "codex:run" | "codex:read" | "codex:cancel";

export interface CodexJobPrincipal {
  subject: string;
  scopes: readonly CodexJobScope[];
}

export interface CodexJobLogEntry {
  at: number;
  level: "info" | "warning" | "error";
  text: string;
}

export interface CodexTokenUsage {
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens?: number;
  reasoningOutputTokens?: number;
}

export interface CodexUsageSummary {
  recentJobs: number;
  reportedJobs: number;
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens: number;
  reasoningOutputTokens: number;
}

export interface CodexJob {
  id: string;
  subject: string;
  idempotencyKey: string;
  workspaceId: string;
  action: CodexJobAction;
  task: string;
  status: CodexJobStatus;
  createdAt: number;
  updatedAt: number;
  logs: CodexJobLogEntry[];
  logsTruncated: boolean;
  result?: unknown;
  errorCode?: string;
}

export interface CodexJobStore {
  get(id: string): CodexJob | undefined;
  put(job: CodexJob): void;
  findByIdempotency(subject: string, key: string): CodexJob | undefined;
  findInterrupted(): CodexJob[];
  listRecent(subject: string, limit: number): CodexJob[];
  runExclusive<T>(operation: () => T): T;
}

export class InMemoryCodexJobStore implements CodexJobStore {
  private readonly jobs = new Map<string, CodexJob>();
  get(id: string): CodexJob | undefined {
    const value = this.jobs.get(id);
    return value ? structuredClone(value) : undefined;
  }
  put(job: CodexJob): void { this.jobs.set(job.id, structuredClone(job)); }
  findByIdempotency(subject: string, key: string): CodexJob | undefined {
    const job = [...this.jobs.values()].find((item) => item.subject === subject && item.idempotencyKey === key);
    return job ? structuredClone(job) : undefined;
  }
  findInterrupted(): CodexJob[] {
    return [...this.jobs.values()]
      .filter((job) => job.status === "queued" || job.status === "running" || job.status === "cancelling")
      .map((job) => structuredClone(job));
  }
  listRecent(subject: string, limit: number): CodexJob[] {
    return [...this.jobs.values()].filter((job) => job.subject === subject)
      .sort((a, b) => b.updatedAt - a.updatedAt).slice(0, limit).map((job) => structuredClone(job));
  }
  runExclusive<T>(operation: () => T): T { return operation(); }
}

/** Durable local job ledger. SQLite transactions serialize the idempotency check and insert. */
export class SQLiteCodexJobStore implements CodexJobStore {
  private readonly db: DatabaseSync;

  constructor(path: string) {
    if (path !== ":memory:") {
      const absolutePath = resolve(path);
      mkdirSync(dirname(absolutePath), { recursive: true });
      this.db = new DatabaseSync(absolutePath);
    } else {
      this.db = new DatabaseSync(path);
    }
    this.db.exec(`
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS codex_jobs (
        job_id TEXT PRIMARY KEY,
        subject TEXT NOT NULL,
        idempotency_key TEXT NOT NULL,
        payload TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        UNIQUE(subject, idempotency_key)
      );
      CREATE INDEX IF NOT EXISTS codex_jobs_subject_updated
        ON codex_jobs(subject, updated_at DESC);
    `);
  }

  get(id: string): CodexJob | undefined {
    const row = this.db.prepare("SELECT payload FROM codex_jobs WHERE job_id = ?").get(id) as { payload?: string } | undefined;
    return row?.payload ? JSON.parse(row.payload) as CodexJob : undefined;
  }

  put(job: CodexJob): void {
    this.db.prepare(`
      INSERT INTO codex_jobs (job_id, subject, idempotency_key, payload, updated_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(job_id) DO UPDATE SET
        subject = excluded.subject,
        idempotency_key = excluded.idempotency_key,
        payload = excluded.payload,
        updated_at = excluded.updated_at
    `).run(job.id, job.subject, job.idempotencyKey, JSON.stringify(job), job.updatedAt);
  }

  findByIdempotency(subject: string, key: string): CodexJob | undefined {
    const row = this.db.prepare("SELECT payload FROM codex_jobs WHERE subject = ? AND idempotency_key = ?")
      .get(subject, key) as { payload?: string } | undefined;
    return row?.payload ? JSON.parse(row.payload) as CodexJob : undefined;
  }

  findInterrupted(): CodexJob[] {
    const rows = this.db.prepare("SELECT payload FROM codex_jobs WHERE json_extract(payload, '$.status') IN ('queued', 'running', 'cancelling')").all() as Array<{ payload: string }>;
    return rows.map((row) => JSON.parse(row.payload) as CodexJob);
  }

  listRecent(subject: string, limit: number): CodexJob[] {
    if (!Number.isInteger(limit) || limit < 1 || limit > 1_000) throw new Error("invalid_codex_history_limit");
    const rows = this.db.prepare("SELECT payload FROM codex_jobs WHERE subject = ? ORDER BY updated_at DESC LIMIT ?")
      .all(subject, limit) as Array<{ payload: string }>;
    return rows.map((row) => JSON.parse(row.payload) as CodexJob);
  }

  runExclusive<T>(operation: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = operation();
      this.db.exec("COMMIT");
      return result;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  close(): void { this.db.close(); }
}

export interface CodexExecutorContext {
  job: Readonly<CodexJob>;
  signal: AbortSignal;
  log: (text: string, level?: CodexJobLogEntry["level"]) => void;
}

/** Only an injected host adapter can run a job; this domain never launches Codex or a process. */
export interface CodexExecutor {
  execute(context: CodexExecutorContext): Promise<unknown>;
}

export class CodexJobError extends Error {
  constructor(readonly code:
    | "invalid_principal"
    | "insufficient_scope"
    | "workspace_not_allowed"
    | "action_not_allowed"
    | "idempotency_conflict"
    | "job_not_found"
    | "job_not_cancellable"
    | "job_not_runnable") {
    super(code);
    this.name = "CodexJobError";
  }
}

export interface CodexJobServiceOptions {
  store: CodexJobStore;
  /** Workspace IDs and allowed actions are configured by trusted host code, never from the request. */
  allowlist: Readonly<Record<string, readonly CodexJobAction[]>>;
  executor?: CodexExecutor;
  /** Hard upper bound for one injected executor call; default is 15 minutes. */
  executionTimeoutMs?: number;
  now?: () => number;
  createId?: () => string;
}

export interface CodexJobCommandAdapter {
  submit(input: {
    userId: string;
    requestId: string;
    workspaceId: string;
    action: CodexJobAction;
    task: string;
  }): { job: CodexJob; duplicate: boolean };
  get(input: { userId: string; jobId: string }): CodexJob;
  cancel(input: { userId: string; jobId: string }): CodexJob;
  usage?(input: { userId: string }): CodexUsageSummary;
}

/** Thin boundary for Discord or another command surface; identity and workspace mapping stay host-owned. */
export function createCodexJobCommandAdapter(
  service: CodexJobService,
  resolvePrincipal: (userId: string) => CodexJobPrincipal | undefined,
): CodexJobCommandAdapter {
  const principalFor = (userId: string): CodexJobPrincipal => {
    const principal = resolvePrincipal(userId);
    if (!principal) throw new CodexJobError("invalid_principal");
    return principal;
  };
  return {
    submit: ({ userId, requestId, workspaceId, action, task }) => service.submit(principalFor(userId), {
      idempotencyKey: requestId, workspaceId, action, task,
    }),
    get: ({ userId, jobId }) => service.get(principalFor(userId), jobId),
    cancel: ({ userId, jobId }) => service.cancel(principalFor(userId), jobId),
    usage: ({ userId }) => service.usage(principalFor(userId)),
  };
}

/** Local job ledger with an injected execution seam; no provider is configured by default. */
export class CodexJobService {
  private readonly now: () => number;
  private readonly createId: () => string;
  private readonly executionTimeoutMs: number;
  private readonly aborters = new Map<string, AbortController>();

  constructor(private readonly options: CodexJobServiceOptions) {
    this.now = options.now ?? Date.now;
    this.createId = options.createId ?? randomUUID;
    this.executionTimeoutMs = options.executionTimeoutMs ?? 15 * 60_000;
    if (!Number.isInteger(this.executionTimeoutMs) || this.executionTimeoutMs < 1_000 || this.executionTimeoutMs > 60 * 60_000) {
      throw new Error("invalid_codex_execution_timeout");
    }
  }

  /** Close stale work at host startup; old queued requests are never replayed unexpectedly. */
  recoverInterruptedJobs(): number {
    return this.options.store.runExclusive(() => {
      const interrupted = this.options.store.findInterrupted();
      for (const job of interrupted) {
        if (job.status === "running") {
          job.status = "failed";
          job.errorCode = "worker_interrupted_after_restart";
        } else if (job.status === "queued") {
          job.status = "cancelled";
          job.errorCode = "queued_not_resumed_after_restart";
        } else {
          job.status = "cancelled";
          job.errorCode = "cancelled_after_restart";
        }
        delete job.result;
        job.updatedAt = this.now();
        this.options.store.put(job);
      }
      return interrupted.length;
    });
  }

  submit(principal: CodexJobPrincipal, rawInput: unknown): { job: CodexJob; duplicate: boolean } {
    this.assertPrincipal(principal, "codex:run");
    const input = codexJobRequestSchema.parse(rawInput);
    return this.options.store.runExclusive(() => {
      const prior = this.options.store.findByIdempotency(principal.subject, input.idempotencyKey);
      if (prior) {
        if (prior.workspaceId !== input.workspaceId || prior.action !== input.action || prior.task !== input.task) {
          throw new CodexJobError("idempotency_conflict");
        }
        return { job: prior, duplicate: true };
      }
      const actions = Object.hasOwn(this.options.allowlist, input.workspaceId)
        ? this.options.allowlist[input.workspaceId]
        : undefined;
      if (!actions) throw new CodexJobError("workspace_not_allowed");
      if (!actions.includes(input.action)) throw new CodexJobError("action_not_allowed");
      const now = this.now();
      const job: CodexJob = {
        id: this.createId(), subject: principal.subject, ...input,
        status: "queued", createdAt: now, updatedAt: now, logs: [], logsTruncated: false,
      };
      this.options.store.put(job);
      return { job: structuredClone(job), duplicate: false };
    });
  }

  usage(principal: CodexJobPrincipal): CodexUsageSummary {
    this.assertPrincipal(principal, "codex:read");
    const recent = this.options.store.listRecent(principal.subject, 500);
    const totals: CodexUsageSummary = { recentJobs: recent.length, reportedJobs: 0, inputTokens: 0, outputTokens: 0, cachedInputTokens: 0, reasoningOutputTokens: 0 };
    for (const job of recent) {
      if (job.status !== "succeeded" || !job.result || typeof job.result !== "object") continue;
      const usage = (job.result as { tokenUsage?: unknown }).tokenUsage;
      if (!isCodexTokenUsage(usage)) continue;
      totals.reportedJobs++;
      totals.inputTokens += usage.inputTokens;
      totals.outputTokens += usage.outputTokens;
      totals.cachedInputTokens += usage.cachedInputTokens ?? 0;
      totals.reasoningOutputTokens += usage.reasoningOutputTokens ?? 0;
    }
    return totals;
  }

  get(principal: CodexJobPrincipal, jobId: string): CodexJob {
    this.assertPrincipal(principal, "codex:read");
    const job = this.options.store.get(identifier.parse(jobId));
    if (!job || job.subject !== principal.subject) throw new CodexJobError("job_not_found");
    return job;
  }

  cancel(principal: CodexJobPrincipal, jobId: string): CodexJob {
    this.assertPrincipal(principal, "codex:cancel");
    const id = identifier.parse(jobId);
    const result = this.options.store.runExclusive(() => {
      const job = this.requireOwned(principal, id);
      if (job.status === "queued") {
        job.status = "cancelled";
        job.updatedAt = this.now();
        this.options.store.put(job);
        return { job, shouldAbort: false };
      }
      if (job.status !== "running") throw new CodexJobError("job_not_cancellable");
      job.status = "cancelling";
      job.updatedAt = this.now();
      this.options.store.put(job);
      return { job, shouldAbort: true };
    });
    if (result.shouldAbort) this.aborters.get(result.job.id)?.abort();
    return result.job;
  }

  /** Called by an explicitly wired host worker; absent executor fails closed without claiming the job. */
  async run(jobId: string): Promise<CodexJob> {
    const id = identifier.parse(jobId);
    const executor = this.options.executor;
    if (!executor) throw new CodexJobError("job_not_runnable");
    const controller = new AbortController();
    const job = this.options.store.runExclusive(() => {
      const queued = this.options.store.get(id);
      if (!queued || queued.status !== "queued") return undefined;
      queued.status = "running";
      queued.updatedAt = this.now();
      this.options.store.put(queued);
      return queued;
    });
    if (!job) throw new CodexJobError("job_not_runnable");
    this.aborters.set(id, controller);
    let timedOut = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let onAbort: (() => void) | undefined;
    try {
      const timeout = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          if (controller.signal.aborted) {
            reject(new Error("executor_cancelled"));
            return;
          }
          timedOut = true;
          controller.abort();
          reject(new Error("executor_timeout"));
        }, this.executionTimeoutMs);
      });
      const cancelled = new Promise<never>((_resolve, reject) => {
        onAbort = () => {
          if (!timedOut) reject(new Error("executor_cancelled"));
        };
        controller.signal.addEventListener("abort", onAbort, { once: true });
      });
      const execution = executor.execute({
        job: structuredClone(job), signal: controller.signal,
        log: (text, level = "info") => this.appendLog(id, text, level),
      });
      const result = await Promise.race([execution, timeout, cancelled]);
      return this.options.store.runExclusive(() => {
        const current = this.options.store.get(id)!;
        if (current.status === "cancelling") {
          current.status = "cancelled";
          delete current.result;
        } else if (timedOut) {
          current.status = "failed";
          current.errorCode = "executor_timeout";
          delete current.result;
        } else if (controller.signal.aborted) {
          current.status = "cancelled";
          delete current.result;
        } else {
          const bounded = boundJson(result, MAX_RESULT_BYTES);
          if (bounded === undefined) {
            current.status = "failed";
            current.errorCode = "result_too_large_or_invalid";
          } else {
            current.status = "succeeded";
            current.result = bounded;
            delete current.errorCode;
          }
        }
        current.updatedAt = this.now();
        this.options.store.put(current);
        return current;
      });
    } catch {
      return this.options.store.runExclusive(() => {
        const current = this.options.store.get(id)!;
        current.status = current.status === "cancelling" || controller.signal.aborted && !timedOut ? "cancelled" : "failed";
        if (current.status === "failed") current.errorCode = timedOut ? "executor_timeout" : "executor_failed";
        else delete current.errorCode;
        current.updatedAt = this.now();
        this.options.store.put(current);
        return current;
      });
    } finally {
      if (timer) clearTimeout(timer);
      if (onAbort) controller.signal.removeEventListener("abort", onAbort);
      this.aborters.delete(id);
    }
  }

  private appendLog(jobId: string, rawText: string, level: CodexJobLogEntry["level"]): void {
    this.options.store.runExclusive(() => {
      const job = this.options.store.get(jobId);
      if (!job || !["running", "cancelling"].includes(job.status)) return;
      const text = Buffer.from(String(rawText), "utf8").subarray(0, MAX_LOG_ENTRY_BYTES).toString("utf8");
      const entry: CodexJobLogEntry = { at: this.now(), level, text };
      const encodedSize = (value: CodexJobLogEntry) => Buffer.byteLength(JSON.stringify(value), "utf8");
      const total = job.logs.reduce((sum, value) => sum + encodedSize(value), 0);
      if (job.logs.length >= MAX_LOG_ENTRIES || total + encodedSize(entry) > 64_000) {
        job.logsTruncated = true;
        if (!job.logs.some((item) => item.text === LOG_TRUNCATED)) {
          while (job.logs.length >= MAX_LOG_ENTRIES) job.logs.pop();
          job.logs.push({ at: this.now(), level: "warning", text: LOG_TRUNCATED });
        }
      } else {
        job.logs.push(entry);
      }
      job.updatedAt = this.now();
      this.options.store.put(job);
    });
  }

  private requireOwned(principal: CodexJobPrincipal, jobId: string): CodexJob {
    const job = this.options.store.get(identifier.parse(jobId));
    if (!job || job.subject !== principal.subject) throw new CodexJobError("job_not_found");
    return job;
  }

  private assertPrincipal(principal: CodexJobPrincipal, scope: CodexJobScope): void {
    if (!principal || typeof principal.subject !== "string" || !principal.subject.trim() || principal.subject.length > 160) {
      throw new CodexJobError("invalid_principal");
    }
    if (!principal.scopes.includes(scope)) throw new CodexJobError("insufficient_scope");
  }
}

function isCodexTokenUsage(value: unknown): value is CodexTokenUsage {
  if (!value || typeof value !== "object") return false;
  const usage = value as Record<string, unknown>;
  const count = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;
  return count(usage.inputTokens) && count(usage.outputTokens)
    && (usage.cachedInputTokens === undefined || count(usage.cachedInputTokens) && usage.cachedInputTokens <= usage.inputTokens)
    && (usage.reasoningOutputTokens === undefined || count(usage.reasoningOutputTokens) && usage.reasoningOutputTokens <= usage.outputTokens);
}

function boundJson(value: unknown, maxBytes: number): unknown | undefined {
  try {
    const serialized = JSON.stringify(value);
    if (serialized === undefined || Buffer.byteLength(serialized, "utf8") > maxBytes) return undefined;
    return JSON.parse(serialized) as unknown;
  } catch {
    return undefined;
  }
}
