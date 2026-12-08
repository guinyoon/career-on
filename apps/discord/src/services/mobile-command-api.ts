import { timingSafeEqual } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import { MobileCommandError, MobileCommandLedger, type CommandPrincipal } from "./mobile-command-ledger.js";
import { CommonCommandEntryAdapter } from "./mobile-entry-adapters/common-command-entry.js";

const MAX_BODY_BYTES = 16_384;
const submitSchema = z.object({
  idempotencyKey: z.string().min(8).max(160), command: z.string().min(1).max(100), payload: z.unknown(),
  ttlMs: z.number().int().optional(),
}).strict();
const confirmSchema = z.object({ catalogVersion: z.number().int().positive() }).strict();
const heartbeatSchema = z.object({ at: z.number().int().positive() }).strict();
const claimSchema = z.object({ waitMs: z.literal(0) }).strict();
const resultSchema = z.object({
  leaseToken: z.string().min(16).max(200), state: z.enum(["completed", "failed", "expired"]),
  result: z.unknown().optional(), errorCode: z.string().regex(/^[a-z0-9_:-]{1,80}$/u).optional(),
}).strict();

export interface MobileCommandApiOptions {
  ledger: MobileCommandLedger;
  resolvePrincipal: (bearerToken: string) => CommandPrincipal | undefined;
  resolveWorker: (bearerToken: string) => { workerId: string } | undefined;
  now?: () => number;
}

/** HTTP handler for a TLS-terminated gateway. It creates no server and binds no socket. */
export function createMobileCommandApi(options: MobileCommandApiOptions) {
  const now = options.now ?? Date.now;
  const commonEntry = new CommonCommandEntryAdapter({ ledger: options.ledger, now });
  return async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
    response.setHeader("cache-control", "no-store");
    response.setHeader("content-type", "application/json; charset=utf-8");
    response.setHeader("x-content-type-options", "nosniff");
    try {
      const url = new URL(request.url ?? "/", "http://127.0.0.1");
      if (url.search || url.hash) return send(response, 400, { error: "query_not_supported" });
      const path = url.pathname;
      const workerRoute = path.match(/^\/v1\/remote\/workers\/([^/]+)\/(heartbeat|claim)$/u);
      const resultRoute = path.match(/^\/v1\/remote\/commands\/([^/]+)\/result$/u);
      if (workerRoute || resultRoute) {
        const worker = authenticateWorker(request, options.resolveWorker);
        if (!worker) return send(response, 401, { error: "worker_auth_required" });
        if (workerRoute) {
          const workerId = decodeSegment(workerRoute[1]!);
          if (!workerId || worker.workerId !== workerId) return send(response, 403, { error: "worker_identity_mismatch" });
          if (request.method !== "POST") return methodNotAllowed(response);
          const body = await readJson(request);
          if (workerRoute[2] === "heartbeat") {
            const parsed = heartbeatSchema.safeParse(body);
            if (!parsed.success || Math.abs(now() - parsed.data.at) > 60_000) return send(response, 400, { error: "invalid_heartbeat" });
            options.ledger.heartbeat(workerId, now());
            return send(response, 204);
          }
          const parsed = claimSchema.safeParse(body);
          if (!parsed.success) return send(response, 400, { error: "invalid_claim" });
          const command = options.ledger.claim(workerId, now());
          if (!command) return send(response, 204);
          return send(response, 200, {
            commandId: command.id, leaseToken: command.leaseToken,
            command: command.command, catalogVersion: command.catalogVersion, payload: command.payload,
            ...(command.targetId ? { targetId: command.targetId } : {}),
            ...(command.targetVersion !== undefined ? { targetVersion: command.targetVersion } : {}),
            expiresAt: command.expiresAt, ownerConfirmed: command.status === "leased",
          });
        }
        const commandId = decodeSegment(resultRoute![1]!);
        if (!commandId) return send(response, 400, { error: "invalid_command_id" });
        if (request.method !== "POST") return methodNotAllowed(response);
        const body = resultSchema.safeParse(await readJson(request));
        if (!body.success) return send(response, 400, { error: "invalid_result" });
        if (body.data.state === "completed") {
          if (body.data.errorCode) return send(response, 400, { error: "invalid_result" });
          options.ledger.complete(commandId, worker.workerId, body.data.leaseToken, body.data.result, now());
        } else if (body.data.state === "expired") {
          if (body.data.errorCode || body.data.result !== undefined) return send(response, 400, { error: "invalid_result" });
          options.ledger.expire(commandId, worker.workerId, body.data.leaseToken, now());
        } else {
          if (!body.data.errorCode) return send(response, 400, { error: "error_code_required" });
          options.ledger.fail(commandId, worker.workerId, body.data.leaseToken, body.data.errorCode, now());
        }
        return send(response, 204);
      }

      const principal = authenticatePrincipal(request, options.resolvePrincipal);
      if (!principal) return send(response, 401, { error: "authentication_required" });
      if (path === "/v1/mobile/entry" && request.method === "POST") {
        const source = principal.source;
        const entry = source === "jebris" ? commonEntry.fromJebris.bind(commonEntry)
          : source === "portal" ? commonEntry.fromPortal.bind(commonEntry)
            : source === "discord" ? commonEntry.fromDiscord.bind(commonEntry)
              : source === "cli" ? commonEntry.fromCli.bind(commonEntry)
                : commonEntry.fromMcp.bind(commonEntry);
        const result = await entry(principal, await readJson(request));
        const errorStatus = result.error?.retryable ? 503
          : result.error?.code === "invalid_principal" || result.error?.code === "principal_source_mismatch" ? 401
          : result.error?.code === "insufficient_scope" ? 403
            : result.error?.code === "unknown_command" ? 404
              : result.error?.code === "idempotency_conflict" || result.error?.code === "expired_request" ? 409
                : result.error ? 400 : undefined;
        return send(response, errorStatus ?? 202, result);
      }
      if (path === "/v1/mobile/commands" && request.method === "POST") {
        const parsed = submitSchema.safeParse(await readJson(request));
        if (!parsed.success) return send(response, 400, { error: "invalid_command" });
        const command = options.ledger.submit(principal, parsed.data, now());
        return send(response, 202, publicCommand(command));
      }
      if (path === "/v1/mobile/commands/pending" && request.method === "GET") {
        return send(response, 200, { commands: options.ledger.pendingApprovals(principal, 5, now()).map(publicCommand) });
      }
      const confirmRoute = path.match(/^\/v1\/mobile\/commands\/([^/]+)\/confirm$/u);
      if (confirmRoute && request.method === "POST") {
        const commandId = decodeSegment(confirmRoute[1]!);
        const parsed = confirmSchema.safeParse(await readJson(request));
        if (!commandId || !parsed.success) return send(response, 400, { error: "invalid_confirmation" });
        const command = options.ledger.confirm(commandId, principal, parsed.data.catalogVersion, now());
        return send(response, 200, publicCommand(command));
      }
      const commandRoute = path.match(/^\/v1\/mobile\/commands\/([^/]+)$/u);
      if (commandRoute && request.method === "GET") {
        const commandId = decodeSegment(commandRoute[1]!);
        if (!commandId) return send(response, 400, { error: "invalid_command_id" });
        const command = options.ledger.get(commandId, principal);
        return command ? send(response, 200, publicCommand(command)) : send(response, 404, { error: "command_not_found" });
      }
      const workerStatusRoute = path.match(/^\/v1\/mobile\/workers\/([^/]+)$/u);
      if (workerStatusRoute && request.method === "GET") {
        if (!principal.scopes.includes("factory:read")) return send(response, 403, { error: "insufficient_scope" });
        const workerId = decodeSegment(workerStatusRoute[1]!);
        if (!workerId || !/^[A-Za-z0-9._:-]{1,120}$/u.test(workerId)) return send(response, 400, { error: "invalid_worker_id" });
        return send(response, 200, options.ledger.workerStatus(workerId, now()));
      }
      if (path === "/v1/mobile/entry" || path === "/v1/mobile/commands" || confirmRoute || commandRoute || workerStatusRoute) return methodNotAllowed(response);
      return send(response, 404, { error: "route_not_found" });
    } catch (error) {
      if (error instanceof MobileCommandError) {
        const status = error.code.includes("not_found") ? 404
          : error.code.includes("scope") || error.code.includes("approval") || error.code.includes("owner") ? 403
            : error.code.includes("version") || error.code.includes("awaiting") || error.code.includes("reused") ? 409
              : 400;
        return send(response, status, { error: error.code });
      }
      if (error instanceof SyntaxError || error instanceof BodyTooLargeError) return send(response, error instanceof BodyTooLargeError ? 413 : 400, { error: error instanceof BodyTooLargeError ? "body_too_large" : "invalid_json" });
      return send(response, 500, { error: "internal_error" });
    }
  };
}

function authenticatePrincipal(request: IncomingMessage, resolve: MobileCommandApiOptions["resolvePrincipal"]): CommandPrincipal | undefined {
  const token = bearer(request);
  return token ? resolve(token) : undefined;
}
function authenticateWorker(request: IncomingMessage, resolve: MobileCommandApiOptions["resolveWorker"]): { workerId: string } | undefined {
  const token = bearer(request);
  return token ? resolve(token) : undefined;
}
function bearer(request: IncomingMessage): string | undefined {
  const value = request.headers.authorization;
  if (!value || Array.isArray(value) || !value.startsWith("Bearer ")) return undefined;
  const token = value.slice(7);
  return token.length > 0 && token.length <= 4096 ? token : undefined;
}
function decodeSegment(value: string): string | undefined {
  try { return decodeURIComponent(value); } catch { return undefined; }
}

class BodyTooLargeError extends Error {}
async function readJson(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > MAX_BODY_BYTES) throw new BodyTooLargeError();
    chunks.push(buffer);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}
function publicCommand(command: ReturnType<MobileCommandLedger["submit"]>) {
  const { leaseOwner: _leaseOwner, leaseToken: _leaseToken, ...safe } = command;
  return safe;
}
function send(response: ServerResponse, status: number, body?: unknown): void {
  response.statusCode = status;
  if (status === 204) { response.end(); return; }
  response.end(JSON.stringify(body ?? {}));
}
function methodNotAllowed(response: ServerResponse): void { send(response, 405, { error: "method_not_allowed" }); }

/** Constant-time helper for static configured bearer tokens in small deployments. */
export function createBearerTokenResolver<T>(entries: Array<{ token: string; value: T }>): (token: string) => T | undefined {
  return (candidate) => {
    const candidateBytes = Buffer.from(candidate);
    for (const entry of entries) {
      const expectedBytes = Buffer.from(entry.token);
      const equal = candidateBytes.length === expectedBytes.length && timingSafeEqual(candidateBytes, expectedBytes);
      if (equal) return entry.value;
    }
    return undefined;
  };
}

