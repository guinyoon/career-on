import { z } from "zod";
import { mobileCommandCatalog, type RemoteCommand } from "./mobile-command-ledger.js";

const workerIdSchema = z.string().regex(/^[A-Za-z0-9._:-]{1,120}$/u);
const relayJobSchema = z.object({
  commandId: z.string().min(8).max(160),
  leaseToken: z.string().min(16).max(200),
  command: z.string().min(1).max(100),
  catalogVersion: z.number().int().positive(),
  payload: z.unknown(),
  targetId: z.string().min(1).max(160).optional(),
  targetVersion: z.number().int().nonnegative().optional(),
  expiresAt: z.number().int().positive(),
  ownerConfirmed: z.boolean(),
}).strict();

const MAX_RELAY_BODY = 32_768;
const MAX_RESULT_BYTES = 8192;

export interface OutboundRelayOptions {
  baseUrl: string;
  bearerToken: string;
  workerId: string;
  fetchImpl?: typeof fetch;
  now?: () => number;
  timeoutMs?: number;
}

export type OutboundRelayHandler = (command: RemoteCommand) => unknown | Promise<unknown>;
export type ReadRelayTargetVersion = (targetId: string) => number | undefined | Promise<number | undefined>;

export interface RelayTickResult {
  state: "idle" | "completed" | "failed" | "expired";
  commandId?: string;
  code?: string;
}

export interface RelayLoopOptions {
  signal: AbortSignal;
  idleDelayMs?: number;
  onError?: (code: string, retryInMs: number) => void;
}

/** PC-initiated HTTPS long poll. This module never opens a listener or accepts inbound sockets. */
export class MobileOutboundRelay {
  private readonly baseUrl: URL;
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => number;
  private readonly timeoutMs: number;

  constructor(
    private readonly options: OutboundRelayOptions,
    private readonly handlers: Record<string, OutboundRelayHandler>,
    private readonly readTargetVersion: ReadRelayTargetVersion,
  ) {
    this.baseUrl = new URL(options.baseUrl);
    if (this.baseUrl.protocol !== "https:" || this.baseUrl.username || this.baseUrl.password || this.baseUrl.search || this.baseUrl.hash) {
      throw new Error("relay_requires_clean_https_url");
    }
    if (!options.bearerToken.trim() || options.bearerToken.length > 4096) throw new Error("relay_token_required");
    if (!workerIdSchema.safeParse(options.workerId).success) throw new Error("invalid_worker_id");
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.now = options.now ?? Date.now;
    this.timeoutMs = Math.min(Math.max(options.timeoutMs ?? 5000, 250), 15_000);
  }

  async tick(signal?: AbortSignal): Promise<RelayTickResult> {
    await this.request("POST", `/v1/remote/workers/${encodeURIComponent(this.options.workerId)}/heartbeat`, { at: this.now() }, true, signal);
    const response = await this.request("POST", `/v1/remote/workers/${encodeURIComponent(this.options.workerId)}/claim`, { waitMs: 0 }, true, signal);
    if (response.status === 204) return { state: "idle" };
    if (response.status !== 200) throw new Error("relay_claim_failed");

    const parsed = relayJobSchema.safeParse(response.body);
    if (!parsed.success) throw new Error("relay_command_invalid");
    const job = parsed.data;
    const definition = mobileCommandCatalog[job.command];
    const parsedPayload = definition?.payload.safeParse(job.payload);
    const reject = async (code: string, state: RelayTickResult["state"] = "failed") => {
      await this.ack(job.commandId, job.leaseToken, state, undefined, code);
      return { state, commandId: job.commandId, code } satisfies RelayTickResult;
    };
    if (!definition || definition.version !== job.catalogVersion || !parsedPayload?.success) return reject("catalog_or_payload_mismatch");
    if (definition.requiresConfirmation && !job.ownerConfirmed) return reject("owner_confirmation_missing");
    if (definition.targetVersionRequired && (!job.targetId || job.targetVersion === undefined)) return reject("target_version_missing");
    if (job.expiresAt <= this.now()) return reject("command_expired", "expired");

    const handler = this.handlers[job.command];
    if (!handler) return reject("handler_unavailable");
    const command = {
      id: job.commandId, subject: "relay-principal", source: "discord", idempotencyKey: job.commandId,
      command: job.command, catalogVersion: job.catalogVersion, payload: parsedPayload.data,
      ...(job.targetId ? { targetId: job.targetId } : {}),
      ...(job.targetVersion !== undefined ? { targetVersion: job.targetVersion } : {}),
      status: "leased", createdAt: this.now(), expiresAt: job.expiresAt, attempts: 1,
    } satisfies RemoteCommand;
    if (job.targetId && job.targetVersion !== undefined) {
      const currentVersion = await this.readTargetVersion(job.targetId);
      if (currentVersion !== job.targetVersion) return reject("stale_target_version");
    }
    if (signal?.aborted) throw new Error("relay_stopping");
    try {
      const result = await handler(command);
      const serialized = JSON.stringify(result ?? null);
      if (Buffer.byteLength(serialized, "utf8") > MAX_RESULT_BYTES) return reject("result_too_large");
      await this.ack(job.commandId, job.leaseToken, "completed", JSON.parse(serialized));
      return { state: "completed", commandId: job.commandId };
    } catch {
      return reject("worker_error");
    }
  }

  /** Long-running PC worker loop with bounded backoff and explicit cancellation. */
  async run(options: RelayLoopOptions): Promise<void> {
    const idleDelayMs = Math.min(Math.max(options.idleDelayMs ?? 1500, 100), 30_000);
    let consecutiveFailures = 0;
    while (!options.signal.aborted) {
      try {
        const result = await this.tick(options.signal);
        consecutiveFailures = 0;
        if (result.state === "idle") await wait(idleDelayMs, options.signal);
      } catch (error) {
        if (options.signal.aborted) break;
        consecutiveFailures = Math.min(consecutiveFailures + 1, 8);
        const retryInMs = Math.min(30_000, 250 * 2 ** (consecutiveFailures - 1));
        options.onError?.(error instanceof Error ? error.message : "relay_unavailable", retryInMs);
        await wait(retryInMs, options.signal);
      }
    }
  }

  private ack(commandId: string, leaseToken: string, state: RelayTickResult["state"], result?: unknown, errorCode?: string): Promise<{ status: number; body?: unknown }> {
    return this.request("POST", `/v1/remote/commands/${encodeURIComponent(commandId)}/result`, {
      leaseToken, state, ...(result !== undefined ? { result } : {}), ...(errorCode ? { errorCode } : {}),
    }, true);
  }

  private async request(method: "POST", path: string, body: unknown, allowNoContent = false, signal?: AbortSignal): Promise<{ status: number; body?: unknown }> {
    const url = new URL(path, this.baseUrl);
    if (url.origin !== this.baseUrl.origin || !url.pathname.startsWith("/v1/remote/")) throw new Error("relay_path_rejected");
    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        method, redirect: "error", signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(this.timeoutMs)]) : AbortSignal.timeout(this.timeoutMs),
        headers: {
          authorization: `Bearer ${this.options.bearerToken}`,
          accept: "application/json",
          "content-type": "application/json",
        },
        body: JSON.stringify(body),
      });
    } catch {
      throw new Error("relay_unavailable");
    }
    if (response.status === 204 && allowNoContent) return { status: 204 };
    if (response.status < 200 || response.status >= 300) throw new Error("relay_request_rejected");
    const text = await readBoundedText(response, MAX_RELAY_BODY);
    let parsed: unknown;
    try { parsed = JSON.parse(text); } catch { throw new Error("relay_response_invalid_json"); }
    return { status: response.status, body: parsed };
  }
}

/** Read the response with a hard memory bound; checking response.text() afterwards is too late. */
async function readBoundedText(response: Response, maxBytes: number): Promise<string> {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const bytes = new Uint8Array(maxBytes);
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new Error("relay_response_too_large");
      }
      bytes.set(value, size - value.byteLength);
    }
  } finally {
    reader.releaseLock();
  }
  return new TextDecoder().decode(bytes.subarray(0, size));
}

function wait(milliseconds: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(done, milliseconds);
    function done(): void {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    }
    signal.addEventListener("abort", done, { once: true });
  });
}
