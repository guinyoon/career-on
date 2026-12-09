import assert from "node:assert/strict";
import test from "node:test";
import { startRemoteWorkerIfEnabled } from "../src/services/remote-worker-runtime.js";

test("runtime stop aborts an in-flight outbound request before it returns", async () => {
  let claimSignal: AbortSignal | undefined;
  let releaseClaim: (() => void) | undefined;
  let markClaimStarted: (() => void) | undefined;
  const claimStarted = new Promise<void>((resolve) => { markClaimStarted = resolve; });
  const fetchImpl: typeof fetch = async (input, init) => {
    const path = new URL(String(input)).pathname;
    if (path.endsWith("/heartbeat")) return new Response(null, { status: 204 });
    claimSignal = init?.signal as AbortSignal;
    markClaimStarted?.();
    return new Promise<Response>((resolve) => {
      releaseClaim = () => resolve(new Response(null, { status: 204 }));
      claimSignal?.addEventListener("abort", releaseClaim, { once: true });
    });
  };
  const handle = startRemoteWorkerIfEnabled({
    env: {
      CAREERON_REMOTE_WORKER_ENABLED: "true",
      CAREERON_REMOTE_RELAY_URL: "https://relay.example",
      CAREERON_REMOTE_RELAY_TOKEN: "synthetic-token",
      CAREERON_REMOTE_WORKER_ID: "pc-test",
      CAREERON_REMOTE_IDLE_DELAY_MS: "30000",
    },
    operations: {
      status: () => ({ online: false, paused: false, activeWorkers: 0, workerCapacity: 0, activeTaskCount: 0 }),
      pause: () => ({ state: "paused" }),
      resumeTask: () => ({ state: "resumed", version: 1 }),
      stopTask: () => ({ state: "stopped", version: 1 }),
    },
    readTargetVersion: () => undefined,
    fetchImpl,
  });

  assert.equal(handle.enabled, true);
  await claimStarted;
  const stopping = handle.stop();
  await new Promise((resolve) => setTimeout(resolve, 20));
  const stoppedRequest = claimSignal?.aborted === true;
  releaseClaim?.();
  await stopping;

  assert.equal(stoppedRequest, true);
});
