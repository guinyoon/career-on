import { z } from "zod";
import {
  MobileCommandError,
  mobileCommandCatalog,
  type CommandPrincipal,
  type CommandSource,
  type MobileCommandLedger,
  type RemoteCommand,
} from "../mobile-command-ledger.js";

const commandNameSchema = z.string().trim().min(1).max(100).regex(/^[a-z][a-z0-9_.-]*$/u);
const idempotencyKeySchema = z.string().min(8).max(160).regex(/^[A-Za-z0-9._:-]+$/u);
const subjectSchema = z.string().trim().min(1).max(160);
const sourceSchema = z.enum(["discord", "portal", "jebris", "cli", "mcp"]);
const timestampSchema = z.number().int().nonnegative().safe();
const commonRequestSchema = z.object({
  schemaVersion: z.literal(1),
  requestId: z.string().trim().min(1).max(160),
  idempotencyKey: idempotencyKeySchema,
  command: commandNameSchema,
  payload: z.unknown(),
  issuedAt: timestampSchema.optional(),
  ttlMs: z.number().int().min(1_000).max(15 * 60_000).optional(),
}).strict();

export type CommonCommandRequest = z.infer<typeof commonRequestSchema>;
export type CommonCommandErrorCode =
  | "invalid_request"
  | "invalid_principal"
  | "principal_source_mismatch"
  | "unknown_command"
  | "insufficient_scope"
  | "invalid_payload"
  | "invalid_ttl"
  | "idempotency_conflict"
  | "expired_request"
  | "request_failed";

export interface CommonCommandError {
  code: CommonCommandErrorCode;
  retryable: boolean;
  requestId?: string | undefined;
}

export interface CommonCommandResult {
  schemaVersion: 1;
  requestId?: string | undefined;
  commandId?: string;
  command: string;
  catalogVersion: number;
  status: RemoteCommand["status"];
  requiresConfirmation: boolean;
  payload?: unknown;
  createdAt?: number;
  expiresAt?: number;
  result?: unknown;
  error?: CommonCommandError;
}

export interface CommonCommandSourceContext {
  source: CommandSource;
  principal: CommandPrincipal;
}

export interface CommonCommandLedgerPort {
  submit(principal: CommandPrincipal, input: {
    idempotencyKey: string;
    command: string;
    payload: unknown;
    ttlMs?: number;
  }, now?: number): RemoteCommand;
}

export interface CommonCommandEntryAdapterOptions {
  ledger: Pick<MobileCommandLedger, "submit"> | CommonCommandLedgerPort;
  now?: () => number;
  catalog?: typeof mobileCommandCatalog;
}

/**
 * Transport-neutral command entry shared by Discord, portal, Jebris, CLI and MCP.
 * The caller must authenticate and resolve a principal before invoking this adapter.
 * No transport, provider, worker, or external effect is owned here.
 */
export class CommonCommandEntryAdapter {
  private readonly now: () => number;
  private readonly catalog: typeof mobileCommandCatalog;

  constructor(private readonly options: CommonCommandEntryAdapterOptions) {
    this.now = options.now ?? Date.now;
    this.catalog = options.catalog ?? mobileCommandCatalog;
  }

  fromDiscord(principal: CommandPrincipal, request: unknown): Promise<CommonCommandResult> {
    return this.submit({ source: "discord", principal }, request);
  }

  fromPortal(principal: CommandPrincipal, request: unknown): Promise<CommonCommandResult> {
    return this.submit({ source: "portal", principal }, request);
  }

  fromJebris(principal: CommandPrincipal, request: unknown): Promise<CommonCommandResult> {
    return this.submit({ source: "jebris", principal }, request);
  }

  fromCli(principal: CommandPrincipal, request: unknown): Promise<CommonCommandResult> {
    return this.submit({ source: "cli", principal }, request);
  }

  fromMcp(principal: CommandPrincipal, request: unknown): Promise<CommonCommandResult> {
    return this.submit({ source: "mcp", principal }, request);
  }

  async submit(context: CommonCommandSourceContext, rawRequest: unknown): Promise<CommonCommandResult> {
    const parsed = commonRequestSchema.safeParse(rawRequest);
    const requestId = isRequestId(rawRequest) ? rawRequest.requestId : undefined;
    if (!parsed.success) return failed(requestId, "invalid_request", false);
    const request = parsed.data;

    const principalError = validatePrincipal(context, request);
    if (principalError) return failed(request.requestId, principalError, false);
    const definition = this.catalog[request.command];
    if (!definition) return failed(request.requestId, "unknown_command", false, request.command);

    const sourceError = validateCatalogAndScope(context, request, definition);
    if (sourceError) return failed(request.requestId, sourceError, false, definition.name, definition.version);

    const parsedPayload = definition.payload.safeParse(request.payload);
    if (!parsedPayload.success) return failed(request.requestId, "invalid_payload", false, definition.name, definition.version);

    const now = this.now();
    if (request.issuedAt !== undefined && (request.issuedAt > now + 60_000 || now - request.issuedAt > 15 * 60_000)) {
      return failed(request.requestId, "expired_request", false, definition.name, definition.version);
    }
    const remainingTtl = request.ttlMs === undefined ? undefined
      : request.issuedAt === undefined ? request.ttlMs : request.issuedAt + request.ttlMs - now;
    if (remainingTtl !== undefined && remainingTtl < 1_000) {
      return failed(request.requestId, "expired_request", false, definition.name, definition.version);
    }

    try {
      const entry = this.options.ledger.submit(context.principal, {
        idempotencyKey: request.idempotencyKey,
        command: definition.name,
        payload: parsedPayload.data,
        ...(remainingTtl !== undefined ? { ttlMs: remainingTtl } : {}),
      }, now);
      return {
        schemaVersion: 1,
        requestId: request.requestId,
        commandId: entry.id,
        command: entry.command,
        catalogVersion: entry.catalogVersion,
        status: entry.status,
        requiresConfirmation: definition.requiresConfirmation,
        payload: entry.payload,
        createdAt: entry.createdAt,
        expiresAt: entry.expiresAt,
        ...(entry.result !== undefined ? { result: entry.result } : {}),
      };
    } catch (error) {
      return failed(request.requestId, mapError(error), isRetryable(error), definition.name, definition.version);
    }
  }
}

function validatePrincipal(context: CommonCommandSourceContext, request: CommonCommandRequest): CommonCommandErrorCode | undefined {
  const principal = context?.principal;
  if (!principal || !subjectSchema.safeParse(principal.subject).success || !Array.isArray(principal.scopes)
    || principal.scopes.some((scope) => typeof scope !== "string" || scope.length > 120)) return "invalid_principal";
  if (!sourceSchema.safeParse(context.source).success || principal.source !== context.source) return "principal_source_mismatch";
  if (request.issuedAt !== undefined && request.ttlMs !== undefined && !Number.isSafeInteger(request.issuedAt + request.ttlMs)) return "invalid_ttl";
  return undefined;
}

function validateCatalogAndScope(
  context: CommonCommandSourceContext,
  request: CommonCommandRequest,
  definition: (typeof mobileCommandCatalog)[string],
): CommonCommandErrorCode | undefined {
  if (definition.name !== request.command || !Number.isSafeInteger(definition.version) || definition.version < 1) return "unknown_command";
  if (!context.principal.scopes.includes(definition.scope)) return "insufficient_scope";
  return undefined;
}

function mapError(error: unknown): CommonCommandErrorCode {
  if (!(error instanceof MobileCommandError)) return "request_failed";
  switch (error.code) {
    case "invalid_principal": return "invalid_principal";
    case "insufficient_scope": return "insufficient_scope";
    case "unknown_command": return "unknown_command";
    case "invalid_command_payload": return "invalid_payload";
    case "invalid_command_ttl": return "invalid_ttl";
    case "idempotency_key_reused": return "idempotency_conflict";
    default: return "request_failed";
  }
}

function isRetryable(error: unknown): boolean {
  return !(error instanceof MobileCommandError);
}

function failed(
  requestId: string | undefined,
  code: CommonCommandErrorCode,
  retryable: boolean,
  command = "",
  catalogVersion = 1,
): CommonCommandResult {
  return {
    schemaVersion: 1,
    ...(requestId ? { requestId } : {}),
    command,
    catalogVersion,
    status: "failed",
    requiresConfirmation: false,
    error: { code, retryable, ...(requestId ? { requestId } : {}) },
  };
}

function isRequestId(value: unknown): value is { requestId: string } {
  if (!value || typeof value !== "object") return false;
  const requestId = (value as Record<string, unknown>).requestId;
  return typeof requestId === "string" && requestId.trim().length > 0 && requestId.length <= 160;
}
