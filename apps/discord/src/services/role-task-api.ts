import { timingSafeEqual } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import { RoleTaskError, SQLiteRoleTaskLedger, roleTaskRoleSchema, type RoleTask, type RoleTaskRole } from "./role-task-ledger.js";

const claimSchema = z.object({ workerId: z.string().regex(/^[A-Za-z0-9._:-]{1,120}$/u), waitMs: z.literal(0), leaseMs: z.number().int().min(1_000).max(900_000).default(60_000) }).strict();
const renewSchema = z.object({ leaseToken: z.string().min(16).max(200), leaseMs: z.number().int().min(1_000).max(900_000) }).strict();
const resultSchema = z.object({ leaseToken: z.string().min(16).max(200), state: z.enum(["completed", "failed"]),
  result: z.record(z.string(), z.unknown()).optional(), errorCode: z.string().regex(/^[a-z0-9_:-]{1,80}$/u).optional(), now: z.number().int().positive() }).strict();
const debateCommandSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start"), workerId: z.string().regex(/^[A-Za-z0-9._:-]{1,120}$/u), actorId: z.string().regex(/^\d{17,20}$/u), subject: z.string().trim().min(1).max(240),
    taskId: z.string().min(1).max(120), revision: z.string().min(1).max(120), firstBot: roleTaskRoleSchema,
    guildId: z.string().min(1).max(120), channelId: z.string().min(1).max(120), rootMessageId: z.string().min(1).max(120) }).strict(),
  z.object({ action: z.literal("result"), workerId: z.string().regex(/^[A-Za-z0-9._:-]{1,120}$/u), actorId: z.string().regex(/^\d{17,20}$/u), sessionId: z.string().min(1).max(120) }).strict(),
  z.object({ action: z.literal("stop"), workerId: z.string().regex(/^[A-Za-z0-9._:-]{1,120}$/u), actorId: z.string().regex(/^\d{17,20}$/u), sessionId: z.string().min(1).max(120), eventId: z.string().min(1).max(120) }).strict(),
  z.object({ action: z.literal("decide"), workerId: z.string().regex(/^[A-Za-z0-9._:-]{1,120}$/u), actorId: z.string().regex(/^\d{17,20}$/u), sessionId: z.string().min(1).max(120), eventId: z.string().min(1).max(120),
    value: z.enum(["accept", "revise", "reject"]), note: z.string().max(1000).optional() }).strict(),
]);
export type AuthenticatedRemoteDebateCommand = z.infer<typeof debateCommandSchema>;
type StripWorkerId<T> = T extends { workerId: string } ? Omit<T, "workerId"> : never;
export type RemoteDebateCommand = StripWorkerId<AuthenticatedRemoteDebateCommand>;
const MAX_BODY_BYTES = 560_000;

export interface RoleTaskApiOptions {
  ledger: SQLiteRoleTaskLedger;
  resolveWorker: (token: string) => { role: RoleTaskRole; workerId: string } | undefined;
  now?: () => number;
  onSettled?: (task: RoleTask) => void | Promise<void>;
  handleDebateCommand?: (workerRole: RoleTaskRole, command: AuthenticatedRemoteDebateCommand) => Promise<Record<string, unknown>>;
}

/** Route handler only: it does not create a listener or bind a socket. */
export function createRoleTaskApi(options: RoleTaskApiOptions) {
  const now = options.now ?? Date.now;
  return async (request: IncomingMessage, response: ServerResponse): Promise<boolean> => {
    const path = new URL(request.url ?? "/", "http://127.0.0.1").pathname;
    if (!path.startsWith("/v1/role-tasks/")) return false;
    try {
      const worker = authenticate(request, options.resolveWorker);
      if (!worker) return send(response, 401, { error: "unauthorized" });
      if (path === "/v1/role-tasks/claim" && request.method === "POST") {
        const body = claimSchema.safeParse(await readJson(request));
        if (!body.success) return send(response, 400, { error: "invalid_claim" });
        if (body.data.workerId !== worker.workerId) return send(response, 403, { error: "worker_identity_mismatch" });
        const task = options.ledger.claimNext(worker.role, worker.workerId, now(), body.data.leaseMs);
        return send(response, 200, { task: task ? publicTask(task) : null });
      }
      if (path === "/v1/role-tasks/debate" && request.method === "POST") {
        if (!options.handleDebateCommand) return send(response, 404, { error: "debate_command_disabled" });
        const body = debateCommandSchema.safeParse(await readJson(request));
        if (!body.success) return send(response, 400, { error: "invalid_debate_command" });
        if (body.data.workerId !== worker.workerId) return send(response, 403, { error: "worker_identity_mismatch" });
        const result = await options.handleDebateCommand(worker.role, body.data);
        return send(response, 200, { result });
      }
      const statusRoute = path.match(/^\/v1\/role-tasks\/([^/]+)$/u);
      if (statusRoute && request.method === "GET") {
        let id: string;
        try { id = decodeURIComponent(statusRoute[1]!); } catch { return send(response, 400, { error: "invalid_task_id" }); }
        const task = options.ledger.get(id);
        if (!task || task.role !== worker.role) return send(response, 404, { error: "role_task_not_found" });
        return send(response, 200, { id: task.id, role: task.role, state: task.state, workflowVersion: task.workflowVersion });
      }
      const renewRoute = path.match(/^\/v1\/role-tasks\/([^/]+)\/renew$/u);
      if (renewRoute && request.method === "POST") {
        let id: string;
        try { id = decodeURIComponent(renewRoute[1]!); } catch { return send(response, 400, { error: "invalid_task_id" }); }
        const body = renewSchema.safeParse(await readJson(request));
        if (!body.success) return send(response, 400, { error: "invalid_lease_renewal" });
        const task = options.ledger.renewLease({ id, role: worker.role, workerId: worker.workerId, ...body.data, now: now() });
        return send(response, 200, { id: task.id, state: task.state, leaseUntil: task.leaseUntil });
      }
      const taskRoute = path.match(/^\/v1\/role-tasks\/([^/]+)\/result$/u);
      if (taskRoute && request.method === "POST") {
        let id: string;
        try { id = decodeURIComponent(taskRoute[1]!); } catch { return send(response, 400, { error: "invalid_task_id" }); }
        const body = resultSchema.safeParse(await readJson(request));
        if (!body.success) return send(response, 400, { error: "invalid_result" });
        const task = options.ledger.settle({ id, role: worker.role, workerId: worker.workerId, ...body.data });
        await options.onSettled?.(task);
        return send(response, 200, { task: { id: task.id, state: task.state, workflowId: task.workflowId, workflowVersion: task.workflowVersion } });
      }
      if (path === "/v1/role-tasks/claim" || path === "/v1/role-tasks/debate" || /^\/v1\/role-tasks\/[^/]+$/u.test(path) || /^\/v1\/role-tasks\/[^/]+\/(?:result|renew)$/u.test(path)) return methodNotAllowed(response);
      return send(response, 404, { error: "route_not_found" });
    } catch (error) {
      if (error instanceof SyntaxError || error instanceof BodyTooLargeError) return send(response, error instanceof BodyTooLargeError ? 413 : 400, { error: error instanceof BodyTooLargeError ? "body_too_large" : "invalid_json" });
      if (error instanceof RoleTaskError) {
        const status = error.code.endsWith("not_found") ? 404 : error.code.includes("role_mismatch") ? 403 : 409;
        return send(response, status, { error: error.code });
      }
      if (error instanceof Error) {
        if (error.message === "owner_only" || error.message === "remote_debate_role_forbidden") return send(response, 403, { error: error.message });
        if (error.message === "debate_not_found") return send(response, 404, { error: "debate_not_found" });
        if (error.message === "debate_runtime_not_ready") return send(response, 503, { error: "debate_runtime_not_ready" });
        if (/^stale_debate_|^debate_not_active$|^decision_not_ready$|^debate_root_/u.test(error.message)) return send(response, 409, { error: error.message });
      }
      return send(response, 500, { error: "internal_error" });
    }
  };
}

export function createRoleWorkerTokenResolver(entries: Array<{ token: string; role: RoleTaskRole; workerId: string }>) {
  return (candidate: string): { role: RoleTaskRole; workerId: string } | undefined => {
    const candidateBytes = Buffer.from(candidate);
    for (const entry of entries) {
      const expectedBytes = Buffer.from(entry.token);
      const matched = candidateBytes.length === expectedBytes.length && timingSafeEqual(candidateBytes, expectedBytes);
      if (matched) return { role: roleTaskRoleSchema.parse(entry.role), workerId: entry.workerId };
    }
    return undefined;
  };
}

function authenticate(request: IncomingMessage, resolve: RoleTaskApiOptions["resolveWorker"]): { role: RoleTaskRole; workerId: string } | undefined {
  const header = request.headers.authorization;
  if (!header || Array.isArray(header) || !header.startsWith("Bearer ")) return undefined;
  const token = header.slice(7);
  return token.length > 0 && token.length <= 4096 ? resolve(token) : undefined;
}
class BodyTooLargeError extends Error {}
async function readJson(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []; let size = 0;
  for await (const chunk of request) {
    const part = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk); size += part.length;
    if (size > MAX_BODY_BYTES) throw new BodyTooLargeError(); chunks.push(part);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}
function publicTask(task: NonNullable<ReturnType<SQLiteRoleTaskLedger["claimNext"]>>) {
  return { id: task.id, role: task.role, kind: task.kind, workflowId: task.workflowId, workflowVersion: task.workflowVersion,
    payload: task.payload, ...(task.approval ? { approval: task.approval } : {}), expiresAt: task.expiresAt,
    attempts: task.attempts, leaseToken: task.leaseToken, leaseUntil: task.leaseUntil };
}
function send(response: ServerResponse, status: number, body: unknown): true {
  response.statusCode = status;
  response.setHeader("content-type", "application/json; charset=utf-8");
  response.setHeader("cache-control", "no-store");
  response.end(JSON.stringify(body)); return true;
}
function methodNotAllowed(response: ServerResponse): true { return send(response, 405, { error: "method_not_allowed" }); }
