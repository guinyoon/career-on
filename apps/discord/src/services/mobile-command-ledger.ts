import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";

export type CommandSource = "discord" | "portal" | "jebris" | "cli" | "mcp";
export type CommandStatus = "awaiting_confirmation" | "queued" | "leased" | "completed" | "failed" | "cancelled" | "expired";

const empty = z.object({}).strict();
const taskInput = z.object({ taskId: z.string().min(1).max(120), version: z.number().int().nonnegative() }).strict();
const teamTasksInput = z.object({
  projectId: z.string().regex(/^[A-Za-z0-9_-]{1,80}$/u),
  cursor: z.string().min(1).max(2048).regex(/^[A-Za-z0-9_=-]+$/u).optional(),
  limit: z.number().int().min(1).max(100).optional(),
  status: z.enum(["open", "in_progress", "blocked", "in_review", "rework", "completed", "cancelled"]).optional(),
}).strict();
const opportunitySearchInput = z.object({
  state: z.enum(["open", "needs_review", "closed", "cancelled"]).optional(),
  cursor: z.string().min(1).max(2048).regex(/^[A-Za-z0-9_=-]+$/u).optional(),
  limit: z.number().int().min(1).max(100).optional(),
  kind: z.enum(["scholarship", "sw_contest"]).optional(),
  since: z.string().datetime({ offset: true }).optional(),
}).strict();

export interface CommandDefinition {
  name: string;
  scope: string;
  version: number;
  requiresConfirmation: boolean;
  payload: z.ZodType;
  targetVersionRequired?: boolean;
}

/** Initial shared command catalogue. Entry adapters submit by this command name. */
export const mobileCommandCatalog: Record<string, CommandDefinition> = {
  "company.status": { name: "company.status", scope: "work:read", version: 1, requiresConfirmation: false, payload: empty },
  "factory.status": { name: "factory.status", scope: "factory:read", version: 1, requiresConfirmation: false, payload: empty },
  "team.tasks": { name: "team.tasks", scope: "team:read", version: 1, requiresConfirmation: false, payload: teamTasksInput },
  "review.results": { name: "review.results", scope: "review:read", version: 1, requiresConfirmation: false, payload: z.object({ taskId: z.string().min(1).max(120) }).strict() },
  "opportunity.search": { name: "opportunity.search", scope: "opportunity:read", version: 1, requiresConfirmation: false, payload: opportunitySearchInput },
  "task.resume": { name: "task.resume", scope: "task:control", version: 1, requiresConfirmation: true, payload: taskInput, targetVersionRequired: true },
  "task.stop": { name: "task.stop", scope: "task:control", version: 1, requiresConfirmation: true, payload: taskInput, targetVersionRequired: true },
  "factory.pause": { name: "factory.pause", scope: "factory:control", version: 1, requiresConfirmation: true, payload: empty },
};

export interface CommandPrincipal {
  subject: string;
  source: CommandSource;
  scopes: string[];
}

export interface SubmitCommandInput {
  idempotencyKey: string;
  command: string;
  payload: unknown;
  ttlMs?: number;
}

export interface RemoteCommand {
  id: string;
  subject: string;
  source: CommandSource;
  idempotencyKey: string;
  command: string;
  catalogVersion: number;
  payload: unknown;
  targetId?: string;
  targetVersion?: number;
  status: CommandStatus;
  createdAt: number;
  expiresAt: number;
  attempts: number;
  leaseOwner?: string;
  leaseToken?: string;
  leaseUntil?: number;
  result?: unknown;
  errorCode?: string;
}

export class MobileCommandError extends Error {
  constructor(readonly code: string) { super(code); }
}

const MAX_PAYLOAD_BYTES = 8192;
const DEFAULT_TTL_MS = 5 * 60_000;
const MAX_TTL_MS = 15 * 60_000;
const MAX_LEASE_MS = 2 * 60_000;

/** Local durable mailbox contract; transport adapters must authenticate principals before submit(). */
export class MobileCommandLedger {
  private readonly db: DatabaseSync;

  constructor(path: string, private readonly catalog = mobileCommandCatalog, private readonly id: () => string = randomUUID) {
    const dbPath = path === ":memory:" ? path : resolve(path);
    if (dbPath !== ":memory:") mkdirSync(dirname(dbPath), { recursive: true });
    this.db = new DatabaseSync(dbPath);
    this.db.exec(`
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS mobile_commands (
        id TEXT PRIMARY KEY, subject TEXT NOT NULL, source TEXT NOT NULL, idempotency_key TEXT NOT NULL,
        command TEXT NOT NULL, catalog_version INTEGER NOT NULL, payload TEXT NOT NULL,
        target_id TEXT, target_version INTEGER, status TEXT NOT NULL,
        created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
        lease_owner TEXT, lease_token TEXT, lease_until INTEGER, result TEXT, error_code TEXT,
        UNIQUE(subject, idempotency_key)
      );
      CREATE INDEX IF NOT EXISTS mobile_commands_queue ON mobile_commands(status, created_at);
      CREATE TABLE IF NOT EXISTS mobile_workers (
        worker_id TEXT PRIMARY KEY, last_seen_at INTEGER NOT NULL, details TEXT NOT NULL DEFAULT '{}'
      );
    `);
  }

  private exclusive<T>(operation: () => T): T {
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

  submit(principal: CommandPrincipal, input: SubmitCommandInput, now = Date.now()): RemoteCommand {
    return this.exclusive(() => {
      if (!principal.subject || principal.subject.length > 160) throw new MobileCommandError("invalid_principal");
      if (!/^[A-Za-z0-9._:-]{8,160}$/u.test(input.idempotencyKey)) throw new MobileCommandError("idempotency_key_required");
      const definition = this.catalog[input.command];
      if (!definition) throw new MobileCommandError("unknown_command");
      if (!principal.scopes.includes(definition.scope)) throw new MobileCommandError("insufficient_scope");
      const parsedPayload = definition.payload.safeParse(input.payload);
      if (!parsedPayload.success) throw new MobileCommandError("invalid_command_payload");
      const payloadJson = JSON.stringify(parsedPayload.data);
      if (Buffer.byteLength(payloadJson, "utf8") > MAX_PAYLOAD_BYTES) throw new MobileCommandError("command_payload_too_large");
      const ttl = input.ttlMs ?? DEFAULT_TTL_MS;
      if (!Number.isInteger(ttl) || ttl < 1_000 || ttl > MAX_TTL_MS) throw new MobileCommandError("invalid_command_ttl");
      const payloadRecord = parsedPayload.data as Record<string, unknown>;
      const targetId = typeof payloadRecord.taskId === "string" ? payloadRecord.taskId : undefined;
      const targetVersion = typeof payloadRecord.version === "number" ? payloadRecord.version : undefined;
      if (definition.targetVersionRequired && (!targetId || targetVersion === undefined)) throw new MobileCommandError("target_version_required");
      const priorRow = this.db.prepare("SELECT * FROM mobile_commands WHERE subject=? AND idempotency_key=?")
        .get(principal.subject, input.idempotencyKey) as Record<string, unknown> | undefined;
      if (priorRow) {
        const prior = this.fromRow(priorRow);
        if (prior.command !== definition.name || prior.catalogVersion !== definition.version
          || !isDeepStrictEqual(prior.payload, parsedPayload.data)) throw new MobileCommandError("idempotency_key_reused");
        return prior;
      }
      const command: RemoteCommand = {
        id: this.id(), subject: principal.subject, source: principal.source, idempotencyKey: input.idempotencyKey,
        command: definition.name, catalogVersion: definition.version, payload: parsedPayload.data,
        ...(targetId ? { targetId } : {}), ...(targetVersion !== undefined ? { targetVersion } : {}),
        status: definition.requiresConfirmation ? "awaiting_confirmation" : "queued",
        createdAt: now, expiresAt: now + ttl, attempts: 0,
      };
      this.insert(command);
      return command;
    });
  }

  confirm(commandId: string, principal: CommandPrincipal, displayedCatalogVersion: number, now = Date.now()): RemoteCommand {
    return this.exclusive(() => {
      const command = this.find(commandId);
      if (!command) throw new MobileCommandError("command_not_found");
      if (command.subject !== principal.subject || !principal.scopes.includes("command:approve")) throw new MobileCommandError("owner_approval_required");
      if (command.catalogVersion !== displayedCatalogVersion) throw new MobileCommandError("stale_command_version");
      if (command.status !== "awaiting_confirmation") throw new MobileCommandError("command_not_awaiting_confirmation");
      if (command.expiresAt <= now) {
        this.update(commandId, { status: "expired" });
        return this.find(commandId)!;
      }
      this.update(commandId, { status: "queued" });
      return this.find(commandId)!;
    });
  }

  claim(workerId: string, now = Date.now(), leaseMs = 30_000): RemoteCommand | undefined {
    return this.exclusive(() => {
      if (!/^[A-Za-z0-9._:-]{1,120}$/u.test(workerId)) throw new MobileCommandError("invalid_worker_id");
      if (!Number.isInteger(leaseMs) || leaseMs < 1_000 || leaseMs > MAX_LEASE_MS) throw new MobileCommandError("invalid_lease_duration");
      this.db.prepare("UPDATE mobile_commands SET status='expired', lease_owner=NULL, lease_token=NULL, lease_until=NULL WHERE status IN ('awaiting_confirmation','queued','leased') AND expires_at<=?").run(now);
      this.db.prepare("UPDATE mobile_commands SET status='queued', lease_owner=NULL, lease_token=NULL, lease_until=NULL WHERE status='leased' AND lease_until<=? AND expires_at>?").run(now, now);
      const row = this.db.prepare("SELECT * FROM mobile_commands WHERE status='queued' AND expires_at>? ORDER BY created_at,id LIMIT 1").get(now) as Record<string, unknown> | undefined;
      if (!row) return undefined;
      const command = this.fromRow(row);
      this.update(command.id, {
        status: "leased", attempts: command.attempts + 1,
        leaseOwner: workerId, leaseToken: this.id(), leaseUntil: now + leaseMs,
      });
      return this.find(command.id);
    });
  }

  complete(commandId: string, workerId: string, leaseToken: string, result: unknown, now = Date.now()): RemoteCommand {
    return this.exclusive(() => {
      const command = this.find(commandId);
      if (!command) throw new MobileCommandError("command_not_found");
      this.assertLease(command, workerId, leaseToken, now);
      const json = JSON.stringify(result ?? null);
      if (Buffer.byteLength(json, "utf8") > MAX_PAYLOAD_BYTES) throw new MobileCommandError("result_too_large");
      this.update(commandId, { status: "completed", result: json, leaseOwner: null, leaseToken: null, leaseUntil: null });
      return this.find(commandId)!;
    });
  }

  fail(commandId: string, workerId: string, leaseToken: string, errorCode: string, now = Date.now()): RemoteCommand {
    return this.exclusive(() => {
      const command = this.find(commandId);
      if (!command) throw new MobileCommandError("command_not_found");
      this.assertLease(command, workerId, leaseToken, now);
      if (!/^[a-z0-9_:-]{1,80}$/u.test(errorCode)) throw new MobileCommandError("invalid_error_code");
      this.update(commandId, { status: "failed", errorCode, leaseOwner: null, leaseToken: null, leaseUntil: null });
      return this.find(commandId)!;
    });
  }

  expire(commandId: string, workerId: string, leaseToken: string, now = Date.now()): RemoteCommand {
    return this.exclusive(() => {
      const command = this.find(commandId);
      if (!command) throw new MobileCommandError("command_not_found");
      if (command.status !== "leased" || command.leaseOwner !== workerId || command.leaseToken !== leaseToken) throw new MobileCommandError("lease_mismatch");
      if (command.expiresAt > now) throw new MobileCommandError("command_not_expired");
      this.update(commandId, { status: "expired", leaseOwner: null, leaseToken: null, leaseUntil: null });
      return this.find(commandId)!;
    });
  }

  get(commandId: string, principal: CommandPrincipal): RemoteCommand | undefined {
    const command = this.find(commandId);
    if (command && command.subject !== principal.subject) throw new MobileCommandError("command_owner_mismatch");
    return command;
  }

  pendingApprovals(principal: CommandPrincipal, limit = 5, now = Date.now()): RemoteCommand[] {
    if (!principal.scopes.includes("command:approve")) throw new MobileCommandError("owner_approval_required");
    if (!Number.isInteger(limit) || limit < 1 || limit > 25) throw new MobileCommandError("invalid_list_limit");
    const rows = this.db.prepare("SELECT * FROM mobile_commands WHERE subject=? AND status='awaiting_confirmation' AND expires_at>? ORDER BY created_at,id LIMIT ?")
      .all(principal.subject, now, limit) as Record<string, unknown>[];
    return rows.map((row) => this.fromRow(row));
  }

  private find(commandId: string): RemoteCommand | undefined {
    const row = this.db.prepare("SELECT * FROM mobile_commands WHERE id=?").get(commandId) as Record<string, unknown> | undefined;
    return row ? this.fromRow(row) : undefined;
  }

  heartbeat(workerId: string, now = Date.now(), details: Record<string, unknown> = {}): void {
    if (!/^[A-Za-z0-9._:-]{1,120}$/u.test(workerId)) throw new MobileCommandError("invalid_worker_id");
    const body = JSON.stringify(details);
    if (Buffer.byteLength(body, "utf8") > 2048) throw new MobileCommandError("worker_details_too_large");
    this.db.prepare(`INSERT INTO mobile_workers(worker_id,last_seen_at,details) VALUES(?,?,?)
      ON CONFLICT(worker_id) DO UPDATE SET last_seen_at=excluded.last_seen_at,details=excluded.details`).run(workerId, now, body);
  }

  workerStatus(workerId: string, now = Date.now(), offlineAfterMs = 30_000): { online: boolean; lastSeenAt?: number; details?: unknown } {
    const row = this.db.prepare("SELECT last_seen_at,details FROM mobile_workers WHERE worker_id=?").get(workerId) as { last_seen_at?: number; details?: string } | undefined;
    if (!row?.last_seen_at) return { online: false };
    const age = now - Number(row.last_seen_at);
    return { online: age >= 0 && age <= offlineAfterMs, lastSeenAt: Number(row.last_seen_at), details: JSON.parse(row.details ?? "{}") };
  }

  close(): void { this.db.close(); }

  private assertLease(command: RemoteCommand, workerId: string, leaseToken: string, now: number): void {
    if (command.status !== "leased" || command.leaseOwner !== workerId || command.leaseToken !== leaseToken) throw new MobileCommandError("lease_mismatch");
    if ((command.leaseUntil ?? 0) <= now || command.expiresAt <= now) throw new MobileCommandError("lease_expired");
  }

  private insert(command: RemoteCommand): void {
    this.db.prepare(`INSERT INTO mobile_commands
      (id,subject,source,idempotency_key,command,catalog_version,payload,target_id,target_version,status,created_at,expires_at,attempts)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(command.id, command.subject, command.source, command.idempotencyKey,
      command.command, command.catalogVersion, JSON.stringify(command.payload), command.targetId ?? null,
      command.targetVersion ?? null, command.status, command.createdAt, command.expiresAt, command.attempts);
  }

  private update(id: string, values: Record<string, string | number | null>): void {
    const map: Record<string, string> = {
      status: "status", attempts: "attempts", leaseOwner: "lease_owner", leaseToken: "lease_token",
      leaseUntil: "lease_until", result: "result", errorCode: "error_code",
    };
    const entries = Object.entries(values);
    const sql = entries.map(([key]) => `${map[key]}=?`).join(",");
    const args = entries.map(([, value]) => value);
    this.db.prepare(`UPDATE mobile_commands SET ${sql} WHERE id=?`).run(...args, id);
  }

  private fromRow(row: Record<string, unknown>): RemoteCommand {
    return {
      id: String(row.id), subject: String(row.subject), source: row.source as CommandSource,
      idempotencyKey: String(row.idempotency_key), command: String(row.command), catalogVersion: Number(row.catalog_version),
      payload: JSON.parse(String(row.payload)), ...(row.target_id ? { targetId: String(row.target_id) } : {}),
      ...(row.target_version !== null && row.target_version !== undefined ? { targetVersion: Number(row.target_version) } : {}),
      status: row.status as CommandStatus, createdAt: Number(row.created_at), expiresAt: Number(row.expires_at),
      attempts: Number(row.attempts), ...(row.lease_owner ? { leaseOwner: String(row.lease_owner) } : {}),
      ...(row.lease_token ? { leaseToken: String(row.lease_token) } : {}),
      ...(row.lease_until !== null && row.lease_until !== undefined ? { leaseUntil: Number(row.lease_until) } : {}),
      ...(row.result ? { result: JSON.parse(String(row.result)) } : {}),
      ...(row.error_code ? { errorCode: String(row.error_code) } : {}),
    };
  }
}

export type MobileCommandHandler = (command: RemoteCommand) => unknown | Promise<unknown>;
export type CurrentTargetVersion = (targetId: string) => number | undefined | Promise<number | undefined>;

/** Local PC executor. It has no socket listener; a later outbound relay can feed the same ledger. */
export class MobileCommandWorker {
  constructor(
    private readonly ledger: MobileCommandLedger,
    private readonly handlers: Record<string, MobileCommandHandler>,
    private readonly readTargetVersion: CurrentTargetVersion,
  ) {}

  async processOne(workerId: string, now = Date.now()): Promise<{ commandId: string; status: CommandStatus } | undefined> {
    const wallClockStartedAt = Date.now();
    const observedNow = () => now + Math.max(0, Date.now() - wallClockStartedAt);
    this.ledger.heartbeat(workerId, now);
    const command = this.ledger.claim(workerId, now);
    if (!command) return undefined;
    const settleFailed = (code: string) => this.ledger.fail(command.id, workerId, command.leaseToken!, code, observedNow());
    try {
      if (command.targetId && command.targetVersion !== undefined) {
        const currentVersion = await this.readTargetVersion(command.targetId);
        if (currentVersion === undefined || currentVersion !== command.targetVersion) {
          const failed = settleFailed("stale_target_version");
          return { commandId: failed.id, status: failed.status };
        }
      }
      const handler = this.handlers[command.command];
      if (!handler) {
        const failed = settleFailed("handler_unavailable");
        return { commandId: failed.id, status: failed.status };
      }
      const result = await handler(command);
      const completed = this.ledger.complete(command.id, workerId, command.leaseToken!, result, observedNow());
      return { commandId: completed.id, status: completed.status };
    } catch {
      try {
        const current = this.ledger.get(command.id, { subject: command.subject, source: command.source, scopes: [] });
        if (current?.status === "leased") {
          const failed = settleFailed("worker_error");
          return { commandId: failed.id, status: failed.status };
        }
        return { commandId: command.id, status: current?.status ?? "failed" };
      } catch {
        return { commandId: command.id, status: "failed" };
      }
    }
  }
}
