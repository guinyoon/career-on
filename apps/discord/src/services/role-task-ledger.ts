import { randomUUID, timingSafeEqual } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";

export const roleTaskRoleSchema = z.enum(["iseol", "guinyoon"]);
export const roleTaskKindSchema = z.enum(["gpt.research", "gpt.debate", "gpt.plan", "gpt.review", "codex.workflow", "codex.development", "codex.review", "discord.publish"]);
const approvalSchema = z.object({ planDigest: z.string().regex(/^[a-f0-9]{64}$/u), ownerId: z.string().min(1).max(120), approvedAt: z.number().int().positive(), workflowVersion: z.number().int().positive() }).strict();
export const codexWorkflowPayloadSchema = z.object({
  ownerId: z.string().min(1).max(120),
  stage: z.enum(["research", "debate", "code_review"]),
  purpose: z.enum(["research", "plan", "review"]),
  persona: z.enum(["iseol", "guinyoon"]),
  prompt: z.string().trim().min(1).max(250_000),
  planningGuide: z.string().max(180_000).optional(),
}).strict().superRefine((payload, ctx) => {
  const allowedStages = payload.purpose === "research" ? ["research", "debate"] : payload.purpose === "plan" ? ["debate"] : ["code_review"];
  if (!allowedStages.includes(payload.stage)) ctx.addIssue({ code: "custom", path: ["stage"], message: "codex_workflow_stage_purpose_mismatch" });
});
export const roleTaskInputSchema = z.object({
  id: z.string().min(8).max(120).default(() => randomUUID()),
  role: roleTaskRoleSchema,
  kind: roleTaskKindSchema,
  workflowId: z.string().min(1).max(120),
  workflowVersion: z.number().int().positive(),
  idempotencyKey: z.string().min(8).max(160),
  payload: z.record(z.string(), z.unknown()),
  approval: approvalSchema.optional(),
  expiresAt: z.number().int().positive(),
  now: z.number().int().positive(),
}).strict().superRefine((task, ctx) => {
  if (task.kind.startsWith("codex.") && task.kind !== "codex.workflow" && task.role !== "guinyoon") {
    ctx.addIssue({ code: "custom", path: ["role"], message: "codex_tasks_require_guinyoon_role" });
  }
  if (task.kind === "codex.workflow") {
    const payload = codexWorkflowPayloadSchema.safeParse(task.payload);
    if (!payload.success) ctx.addIssue({ code: "custom", path: ["payload"], message: payload.error.issues[0]?.message ?? "invalid_codex_workflow_payload" });
    else {
      if (payload.data.persona !== task.role) {
        ctx.addIssue({ code: "custom", path: ["role"], message: "codex_workflow_persona_role_mismatch" });
      }
      if (payload.data.ownerId !== task.approval?.ownerId && task.approval) {
        ctx.addIssue({ code: "custom", path: ["approval"], message: "codex_workflow_approval_owner_mismatch" });
      }
    }
    if (payload.success && payload.data.purpose === "review"
      && (!task.approval || task.approval.workflowVersion !== task.workflowVersion
        || task.approval.ownerId !== payload.data.ownerId)) {
      ctx.addIssue({ code: "custom", path: ["approval"], message: "codex_review_requires_approved_plan" });
    }
    if (payload.success && payload.data.purpose !== "review" && task.approval) {
      ctx.addIssue({ code: "custom", path: ["approval"], message: "codex_planning_must_not_claim_plan_approval" });
    }
  } else if (task.kind.startsWith("codex.") && (!task.approval || task.approval.workflowVersion !== task.workflowVersion)) {
    ctx.addIssue({ code: "custom", path: ["approval"], message: "codex_tasks_require_version_bound_owner_approval" });
  }
  if (Buffer.byteLength(JSON.stringify(task.payload), "utf8") > MAX_PAYLOAD_BYTES) {
    ctx.addIssue({ code: "custom", path: ["payload"], message: "role_task_payload_too_large" });
  }
  if (task.expiresAt <= task.now) ctx.addIssue({ code: "custom", path: ["expiresAt"], message: "role_task_expired" });
});

const MAX_PAYLOAD_BYTES = 512_000;
const MAX_RESULT_BYTES = 64_000;
export type RoleTaskRole = z.infer<typeof roleTaskRoleSchema>;
export type RoleTaskKind = z.infer<typeof roleTaskKindSchema>;
export type RoleTaskState = "queued" | "leased" | "completed" | "failed" | "expired" | "uncertain" | "cancelled";
export type RoleTask = {
  id: string; role: RoleTaskRole; kind: RoleTaskKind; workflowId: string; workflowVersion: number;
  idempotencyKey: string; payload: Record<string, unknown>; expiresAt: number; state: RoleTaskState;
  approval?: z.infer<typeof approvalSchema>;
  attempts: number; createdAt: number; updatedAt: number; leaseOwner?: string; leaseToken?: string;
  leaseUntil?: number; result?: Record<string, unknown>; errorCode?: string;
};

export class RoleTaskError extends Error {
  constructor(readonly code: string) { super(code); this.name = "RoleTaskError"; }
}

/** Durable coordinator ledger. It stores work metadata/content, never provider credentials. */
export class SQLiteRoleTaskLedger {
  private readonly db: DatabaseSync;
  constructor(path: string) {
    const absolute = path === ":memory:" ? path : resolve(path);
    if (absolute !== ":memory:") mkdirSync(dirname(absolute), { recursive: true });
    this.db = new DatabaseSync(absolute);
    this.db.exec(`PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS role_tasks (
        id TEXT PRIMARY KEY, role TEXT NOT NULL, kind TEXT NOT NULL, workflow_id TEXT NOT NULL,
        workflow_version INTEGER NOT NULL, idempotency_key TEXT NOT NULL, payload TEXT NOT NULL,
        expires_at INTEGER NOT NULL, approval TEXT, state TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, lease_owner TEXT, lease_token TEXT,
        lease_until INTEGER, result TEXT, error_code TEXT,
        UNIQUE(role, idempotency_key)
      );
      CREATE INDEX IF NOT EXISTS role_tasks_claim_idx ON role_tasks(role, state, expires_at, created_at);
    `);
  }

  enqueue(input: z.input<typeof roleTaskInputSchema>): RoleTask {
    const parsed = roleTaskInputSchema.safeParse(input);
    if (!parsed.success) throw new RoleTaskError(parsed.error.issues[0]?.message ?? "invalid_role_task");
    const task = parsed.data;
    const existing = this.db.prepare("SELECT * FROM role_tasks WHERE role=? AND idempotency_key=?").get(task.role, task.idempotencyKey) as Row | undefined;
    if (existing) {
      const mapped = fromRow(existing);
      if (!isDeepStrictEqual({ kind: mapped.kind, workflowId: mapped.workflowId, workflowVersion: mapped.workflowVersion, payload: mapped.payload, approval: mapped.approval },
        { kind: task.kind, workflowId: task.workflowId, workflowVersion: task.workflowVersion, payload: task.payload, approval: task.approval })) {
        throw new RoleTaskError("idempotency_key_reused");
      }
      return mapped;
    }
    this.db.prepare(`INSERT INTO role_tasks(id,role,kind,workflow_id,workflow_version,idempotency_key,payload,expires_at,approval,state,created_at,updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,'queued',?,?)`).run(task.id, task.role, task.kind, task.workflowId, task.workflowVersion,
      task.idempotencyKey, JSON.stringify(task.payload), task.expiresAt, task.approval ? JSON.stringify(task.approval) : null, task.now, task.now);
    return this.get(task.id)!;
  }

  claimNext(role: RoleTaskRole, workerId: string, now: number, leaseMs: number): (RoleTask & { leaseToken: string }) | undefined {
    if (!/^[A-Za-z0-9._:-]{1,120}$/u.test(workerId) || !Number.isSafeInteger(now) || !Number.isInteger(leaseMs) || leaseMs < 1_000 || leaseMs > 900_000) {
      throw new RoleTaskError("invalid_claim");
    }
    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.db.prepare("UPDATE role_tasks SET state='expired',updated_at=?,lease_owner=NULL,lease_token=NULL,lease_until=NULL WHERE expires_at<=? AND state IN ('queued','leased')").run(now, now);
      // A lost worker may have completed external inference or delivery. Never auto-replay it.
      this.db.prepare("UPDATE role_tasks SET state='uncertain',updated_at=?,lease_until=NULL WHERE role=? AND state='leased' AND lease_until<=?")
        .run(now, role, now);
      const row = this.db.prepare("SELECT * FROM role_tasks WHERE role=? AND state='queued' AND expires_at>? ORDER BY created_at,id LIMIT 1")
        .get(role, now) as Row | undefined;
      if (!row) { this.db.exec("COMMIT"); return undefined; }
      const token = randomUUID();
      const until = Math.min(now + leaseMs, Number(row.expires_at));
      this.db.prepare("UPDATE role_tasks SET state='leased',attempts=attempts+1,updated_at=?,lease_owner=?,lease_token=?,lease_until=? WHERE id=? AND state='queued'")
        .run(now, workerId, token, until, String(row.id));
      const claimed = this.get(String(row.id))!;
      this.db.exec("COMMIT");
      return { ...claimed, leaseToken: token };
    } catch (error) { this.db.exec("ROLLBACK"); throw error; }
  }

  settle(input: { id: string; role: RoleTaskRole; workerId: string; leaseToken: string; state: "completed" | "failed"; now: number; result?: Record<string, unknown>; errorCode?: string }): RoleTask {
    if (input.result && Buffer.byteLength(JSON.stringify(input.result), "utf8") > MAX_RESULT_BYTES) throw new RoleTaskError("role_task_result_too_large");
    if (input.errorCode && !/^[a-z0-9_:-]{1,80}$/u.test(input.errorCode)) throw new RoleTaskError("invalid_error_code");
    const row = this.db.prepare("SELECT * FROM role_tasks WHERE id=?").get(input.id) as Row | undefined;
    if (!row) throw new RoleTaskError("role_task_not_found");
    const task = fromRow(row);
    if (task.role !== input.role) throw new RoleTaskError("role_mismatch");
    if (task.state === input.state && task.leaseOwner === input.workerId && sameSecret(task.leaseToken, input.leaseToken)) {
      if (!isDeepStrictEqual(task.result, input.result) || task.errorCode !== input.errorCode) throw new RoleTaskError("settlement_conflict");
      return task;
    }
    if (task.state !== "leased" || task.leaseOwner !== input.workerId || !sameSecret(task.leaseToken, input.leaseToken)) throw new RoleTaskError("lease_lost");
    if (task.expiresAt <= input.now || (task.leaseUntil ?? 0) <= input.now) throw new RoleTaskError("lease_expired");
    this.db.prepare("UPDATE role_tasks SET state=?,updated_at=?,result=?,error_code=?,lease_until=NULL WHERE id=? AND state='leased' AND lease_token=?")
      .run(input.state, input.now, input.result ? JSON.stringify(input.result) : null, input.errorCode ?? null, input.id, input.leaseToken);
    return this.get(input.id)!;
  }

  renewLease(input: { id: string; role: RoleTaskRole; workerId: string; leaseToken: string; now: number; leaseMs: number }): RoleTask {
    if (!Number.isSafeInteger(input.now) || !Number.isInteger(input.leaseMs) || input.leaseMs < 1_000 || input.leaseMs > 900_000) throw new RoleTaskError("invalid_claim");
    const task = this.get(input.id);
    if (!task) throw new RoleTaskError("role_task_not_found");
    if (task.role !== input.role) throw new RoleTaskError("role_mismatch");
    if (task.state !== "leased" || task.leaseOwner !== input.workerId || !sameSecret(task.leaseToken, input.leaseToken)) throw new RoleTaskError("lease_lost");
    if (task.expiresAt <= input.now || (task.leaseUntil ?? 0) <= input.now) throw new RoleTaskError("lease_expired");
    this.db.prepare("UPDATE role_tasks SET lease_until=?,updated_at=? WHERE id=? AND state='leased' AND lease_token=?")
      .run(Math.min(input.now + input.leaseMs, task.expiresAt), input.now, input.id, input.leaseToken);
    return this.get(input.id)!;
  }

  get(id: string): RoleTask | undefined {
    const row = this.db.prepare("SELECT * FROM role_tasks WHERE id=?").get(id) as Row | undefined;
    return row ? fromRow(row) : undefined;
  }
  countActive(role: RoleTaskRole, kind: RoleTaskKind): number {
    const row = this.db.prepare("SELECT count(*) AS count FROM role_tasks WHERE role=? AND kind=? AND state IN ('queued','leased','uncertain')").get(role, kind) as { count: number };
    return Number(row.count);
  }
  cancel(id: string, role: RoleTaskRole, workflowVersion: number, now: number): RoleTask {
    const task = this.get(id);
    if (!task) throw new RoleTaskError("role_task_not_found");
    if (task.role !== role || task.workflowVersion !== workflowVersion) throw new RoleTaskError("role_task_binding_mismatch");
    if (task.state === "completed" || task.state === "failed" || task.state === "expired" || task.state === "uncertain") throw new RoleTaskError("role_task_not_cancellable");
    this.db.prepare("UPDATE role_tasks SET state='cancelled',updated_at=?,lease_owner=NULL,lease_token=NULL,lease_until=NULL WHERE id=? AND role=? AND workflow_version=? AND state IN ('queued','leased')")
      .run(now, id, role, workflowVersion);
    return this.get(id)!;
  }
  close(): void { this.db.close(); }
}

function sameSecret(actual: string | undefined, candidate: string): boolean {
  if (!actual || !candidate || actual.length > 200 || candidate.length > 200) return false;
  const a = Buffer.from(actual); const b = Buffer.from(candidate);
  return a.length === b.length && timingSafeEqual(a, b);
}
type Row = Record<string, unknown>;
function fromRow(row: Row): RoleTask {
  return { id: String(row.id), role: roleTaskRoleSchema.parse(row.role), kind: roleTaskKindSchema.parse(row.kind),
    workflowId: String(row.workflow_id), workflowVersion: Number(row.workflow_version), idempotencyKey: String(row.idempotency_key),
    payload: JSON.parse(String(row.payload)) as Record<string, unknown>, expiresAt: Number(row.expires_at), state: row.state as RoleTaskState,
    ...(row.approval ? { approval: JSON.parse(String(row.approval)) as z.infer<typeof approvalSchema> } : {}),
    attempts: Number(row.attempts), createdAt: Number(row.created_at), updatedAt: Number(row.updated_at),
    ...(row.lease_owner ? { leaseOwner: String(row.lease_owner) } : {}), ...(row.lease_token ? { leaseToken: String(row.lease_token) } : {}),
    ...(row.lease_until ? { leaseUntil: Number(row.lease_until) } : {}), ...(row.result ? { result: JSON.parse(String(row.result)) as Record<string, unknown> } : {}),
    ...(row.error_code ? { errorCode: String(row.error_code) } : {}) };
}
