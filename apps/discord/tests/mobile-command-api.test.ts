import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";
import { createBearerTokenResolver, createMobileCommandApi } from "../src/services/mobile-command-api.js";
import { MobileCommandLedger, type CommandPrincipal } from "../src/services/mobile-command-ledger.js";

const owner: CommandPrincipal = { subject: "founder-1", source: "portal", scopes: ["factory:read", "task:control", "command:approve"] };
const stranger: CommandPrincipal = { subject: "stranger-1", source: "portal", scopes: ["factory:read", "task:control", "command:approve"] };
const jebris: CommandPrincipal = { subject: "founder-1", source: "jebris", scopes: ["factory:read", "task:control"] };

async function withApi(run: (baseUrl: string, ledger: MobileCommandLedger, setNow: (value: number) => void) => Promise<void>): Promise<void> {
  let clock = 10_000;
  const ledger = new MobileCommandLedger(":memory:");
  const principals = createBearerTokenResolver([
    { token: "owner-token", value: owner }, { token: "stranger-token", value: stranger }, { token: "jebris-token", value: jebris },
  ]);
  const workers = createBearerTokenResolver([{ token: "pc-token", value: { workerId: "pc-main" } }]);
  const server = createServer(createMobileCommandApi({ ledger, resolvePrincipal: principals, resolveWorker: workers, now: () => clock }));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  try { await run(`http://127.0.0.1:${address.port}`, ledger, (value) => { clock = value; }); }
  finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    ledger.close();
  }
}

test("Jebris and portal use the common request contract and share idempotency while approval stays owner-only", async () => {
  await withApi(async (baseUrl, ledger) => {
    const body = {
      schemaVersion: 1, requestId: "jebris-request-0001", idempotencyKey: "shared-intent-0001",
      command: "task.resume", payload: { taskId: "task-shared", version: 9 }, issuedAt: 10_000, ttlMs: 60_000,
    };
    assert.equal((await request(baseUrl, "/v1/mobile/entry", undefined, "POST", body)).status, 401);
    assert.equal((await request(baseUrl, "/v1/mobile/entry", "jebris-token", "GET")).status, 405);
    assert.equal((await request(baseUrl, "/v1/mobile/entry", "jebris-token", "POST", { ...body, ttlMs: 999 })).status, 400);
    const jebrisResult = await request(baseUrl, "/v1/mobile/entry", "jebris-token", "POST", body);
    assert.equal(jebrisResult.status, 202);
    const result = await jebrisResult.json() as { commandId: string; status: string; command: string; catalogVersion: number; requiresConfirmation: boolean };
    assert.equal(result.command, "task.resume");
    assert.equal(result.catalogVersion, 1);
    assert.equal(result.status, "awaiting_confirmation");
    assert.equal(result.requiresConfirmation, true);
    assert.equal((await request(baseUrl, `/v1/mobile/commands/${result.commandId}/confirm`, "jebris-token", "POST", { catalogVersion: 1 })).status, 403);

    const portalRetry = await request(baseUrl, "/v1/mobile/entry", "owner-token", "POST", { ...body, requestId: "portal-retry-0001" });
    assert.equal(portalRetry.status, 202);
    assert.equal((await portalRetry.json() as { commandId: string }).commandId, result.commandId);
    assert.equal(ledger.pendingApprovals(owner, 5, 10_000).length, 1);
    assert.equal((await request(baseUrl, `/v1/mobile/commands/${result.commandId}/confirm`, "owner-token", "POST", { catalogVersion: 1 })).status, 200);
  });
});

async function request(baseUrl: string, path: string, token: string | undefined, method = "GET", body?: unknown): Promise<Response> {
  return fetch(`${baseUrl}${path}`, {
    method,
    ...(token ? { headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { "content-type": "application/json" }) } } : {}),
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

test("mobile API authenticates submit, requires owner approval, and only returns the caller's command", async () => {
  await withApi(async (baseUrl) => {
    assert.equal((await request(baseUrl, "/v1/mobile/commands", undefined, "POST", {})).status, 401);
    assert.equal((await request(baseUrl, "/v1/mobile/commands", "owner-token", "POST", {
      idempotencyKey: "mobile-intent-noscope", command: "team.tasks", payload: { projectId: "project-1" },
    })).status, 403);
    const submitted = await request(baseUrl, "/v1/mobile/commands", "owner-token", "POST", {
      idempotencyKey: "mobile-intent-0001", command: "task.resume", payload: { taskId: "task-1", version: 7 },
    });
    assert.equal(submitted.status, 202);
    assert.equal(submitted.headers.get("cache-control"), "no-store");
    const command = await submitted.json() as { id: string; status: string; leaseToken?: string };
    assert.equal(command.status, "awaiting_confirmation");
    assert.equal("leaseToken" in command, false);
    const pending = await request(baseUrl, "/v1/mobile/commands/pending", "owner-token");
    assert.deepEqual((await pending.json() as { commands: Array<{ id: string }> }).commands.map((item) => item.id), [command.id]);
    assert.equal((await request(baseUrl, `/v1/mobile/commands/${command.id}`, "stranger-token")).status, 403);
    assert.equal((await request(baseUrl, `/v1/mobile/commands/${command.id}/confirm`, "owner-token", "POST", { catalogVersion: 2 })).status, 409);
    assert.equal((await request(baseUrl, `/v1/mobile/commands/${command.id}/confirm`, "owner-token", "POST", { catalogVersion: 1 })).status, 200);
  });
});

test("worker credentials are bound to one worker and the leased command completes through the same ledger", async () => {
  await withApi(async (baseUrl, ledger) => {
    const submitted = await request(baseUrl, "/v1/mobile/commands", "owner-token", "POST", {
      idempotencyKey: "mobile-intent-0002", command: "task.resume", payload: { taskId: "task-2", version: 3 },
    });
    const command = await submitted.json() as { id: string };
    await request(baseUrl, `/v1/mobile/commands/${command.id}/confirm`, "owner-token", "POST", { catalogVersion: 1 });
    assert.equal((await request(baseUrl, "/v1/remote/workers/other-pc/claim", "pc-token", "POST", { waitMs: 0 })).status, 403);
    assert.equal((await request(baseUrl, "/v1/remote/workers/pc-main/heartbeat", "pc-token", "POST", { at: 10_000 })).status, 204);
    const claimed = await request(baseUrl, "/v1/remote/workers/pc-main/claim", "pc-token", "POST", { waitMs: 0 });
    assert.equal(claimed.status, 200);
    const job = await claimed.json() as { commandId: string; leaseToken: string; ownerConfirmed: boolean };
    assert.equal(job.commandId, command.id);
    assert.equal(job.ownerConfirmed, true);
    assert.equal((await request(baseUrl, "/v1/remote/commands/not-the-job/result", "pc-token", "POST", { leaseToken: job.leaseToken, state: "completed", result: {} })).status, 404);
    assert.equal((await request(baseUrl, `/v1/remote/commands/${command.id}/result`, "pc-token", "POST", { leaseToken: job.leaseToken, state: "completed", result: { ok: true } })).status, 204);
    assert.equal(ledger.get(command.id, owner)?.status, "completed");
    const status = await request(baseUrl, "/v1/mobile/workers/pc-main", "owner-token");
    assert.deepEqual(await status.json(), { online: true, lastSeenAt: 10_000, details: {} });
  });
});

test("API rejects oversized input, query strings and malformed worker claims", async () => {
  await withApi(async (baseUrl) => {
    assert.equal((await request(baseUrl, "/v1/mobile/workers/pc-main", "stranger-token")).status, 200);
    assert.equal((await request(baseUrl, "/v1/mobile/commands?debug=1", "owner-token")).status, 400);
    const oversized = await fetch(`${baseUrl}/v1/mobile/commands`, {
      method: "POST", headers: { authorization: "Bearer owner-token", "content-type": "application/json" },
      body: JSON.stringify({ padding: "x".repeat(17_000) }),
    });
    assert.equal(oversized.status, 413);
    assert.equal((await request(baseUrl, "/v1/remote/workers/pc-main/claim", "pc-token", "POST", { waitMs: 1 })).status, 400);
  });
});

test("expired leases are recorded only by their worker with a matching active lease", async () => {
  await withApi(async (baseUrl, ledger, setNow) => {
    const submitted = await request(baseUrl, "/v1/mobile/commands", "owner-token", "POST", {
      idempotencyKey: "mobile-intent-0003", command: "factory.status", payload: {}, ttlMs: 1_000,
    });
    const command = await submitted.json() as { id: string };
    const claimed = await request(baseUrl, "/v1/remote/workers/pc-main/claim", "pc-token", "POST", { waitMs: 0 });
    const job = await claimed.json() as { commandId: string; leaseToken: string };
    assert.equal(job.commandId, command.id);
    setNow(11_001);
    assert.equal((await request(baseUrl, `/v1/remote/commands/${command.id}/result`, "pc-token", "POST", { leaseToken: job.leaseToken, state: "expired" })).status, 204);
    assert.equal(ledger.get(command.id, owner)?.status, "expired");
  });
});
