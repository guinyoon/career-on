import { MobileOutboundRelay, type OutboundRelayOptions, type ReadRelayTargetVersion } from "./mobile-outbound-relay.js";
import { createFactoryCommandHandlers, type FactoryCommandOperations } from "./remote-worker-factory-handlers.js";

export interface RemoteWorkerRuntimeOptions {
  env?: Readonly<Record<string, string | undefined>>;
  operations?: FactoryCommandOperations;
  readTargetVersion?: ReadRelayTargetVersion;
  fetchImpl?: typeof fetch;
  onError?: (code: string, retryInMs: number) => void;
}

export interface RemoteWorkerRuntimeHandle {
  enabled: boolean;
  stop(): Promise<void>;
}

const disabled: RemoteWorkerRuntimeHandle = { enabled: false, stop: async () => undefined };

/** Starts only when the trusted host explicitly enables it and injects local operations. */
export function startRemoteWorkerIfEnabled(options: RemoteWorkerRuntimeOptions = {}): RemoteWorkerRuntimeHandle {
  const env = options.env ?? process.env;
  if (env.CAREERON_REMOTE_WORKER_ENABLED !== "true") return disabled;
  if (!options.operations) throw new Error("remote_worker_operations_required");
  if (!options.readTargetVersion) throw new Error("remote_worker_target_reader_required");

  const config: OutboundRelayOptions = {
    baseUrl: required(env.CAREERON_REMOTE_RELAY_URL, "remote_relay_url_required"),
    bearerToken: required(env.CAREERON_REMOTE_RELAY_TOKEN, "remote_relay_token_required"),
    workerId: required(env.CAREERON_REMOTE_WORKER_ID, "remote_worker_id_required"),
    ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
  };
  const idleDelayMs = parseIdleDelay(env.CAREERON_REMOTE_IDLE_DELAY_MS);
  const relay = new MobileOutboundRelay(config, createFactoryCommandHandlers(options.operations), options.readTargetVersion);
  const controller = new AbortController();
  const reportError = (code: string, retryInMs: number) => {
    try { options.onError?.(code, retryInMs); } catch { /* Host logging must not stop the relay loop. */ }
  };
  const running = relay.run({ signal: controller.signal, idleDelayMs, onError: reportError });
  let stopped = false;
  return {
    enabled: true,
    async stop() {
      if (!stopped) {
        stopped = true;
        controller.abort();
      }
      await running;
    },
  };
}

function required(value: string | undefined, code: string): string {
  if (typeof value !== "string" || !value.trim()) throw new Error(code);
  return value;
}

function parseIdleDelay(value: string | undefined): number {
  if (value === undefined) return 1500;
  if (!/^[0-9]{1,5}$/u.test(value)) throw new Error("invalid_remote_worker_idle_delay");
  const delay = Number(value);
  if (!Number.isSafeInteger(delay) || delay < 100 || delay > 30_000) throw new Error("invalid_remote_worker_idle_delay");
  return delay;
}
