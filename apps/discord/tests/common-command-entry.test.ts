import assert from "node:assert/strict";
import test from "node:test";
import {
  CommonCommandEntryAdapter,
  type CommonCommandLedgerPort,
  type CommonCommandSourceContext,
} from "../src/services/mobile-entry-adapters/common-command-entry.js";
import { MobileCommandError, MobileCommandLedger, type CommandPrincipal, type RemoteCommand } from "../src/services/mobile-command-ledger.js";

const principal: CommandPrincipal = {
  subject: "founder-1", source: "discord", scopes: ["work:read", "team:read", "task:control", "command:approve"],
};
const context = (source: CommandPrincipal["source"] = "discord", value: CommandPrincipal = principal): CommonCommandSourceContext => ({ source, principal: value });
const request = (overrides: Record<string, unknown> = {}) => ({
  schemaVersion: 1,
  requestId: "request-0001",
  idempotencyKey: "intent-0001",
  command: "company.status",
  payload: {},
  ...overrides,
});
const makeLedger = () => new MobileCommandLedger(":memory:", undefined, (() => { let index = 0; return () => `entry-${++index}`; })());

test("transport-neutral entry submits a normalized read command through the durable ledger", async () => {
  const ledger = makeLedger();
  try {
    const adapter = new CommonCommandEntryAdapter({ ledger, now: () => 10_000 });
    const result = await adapter.submit(context(), request());
    assert.deepEqual(result, {
      schemaVersion: 1, requestId: "request-0001", commandId: "entry-1", command: "company.status",
      catalogVersion: 1, status: "queued", requiresConfirmation: false, payload: {}, createdAt: 10_000, expiresAt: 310_000,
    });
  } finally { ledger.close(); }
});

test("same principal and idempotency key share one entry across caller transports", async () => {
  const ledger = makeLedger();
  try {
    const adapter = new CommonCommandEntryAdapter({ ledger, now: () => 10_000 });
    const first = await adapter.fromDiscord(principal, request());
    const second = await adapter.fromPortal({ ...principal, source: "portal" }, request({ requestId: "request-0002" }));
    assert.equal(first.commandId, second.commandId);
    assert.equal(second.createdAt, 10_000);
  } finally { ledger.close(); }
});

test("dangerous commands retain the catalog confirmation gate and version", async () => {
  const ledger = makeLedger();
  try {
    const adapter = new CommonCommandEntryAdapter({ ledger, now: () => 10_000 });
    const result = await adapter.submit(context(), request({
      idempotencyKey: "resume-0001", command: "task.resume", payload: { taskId: "task-1", version: 7 },
    }));
    assert.equal(result.status, "awaiting_confirmation");
    assert.equal(result.requiresConfirmation, true);
    assert.equal(result.catalogVersion, 1);
  } finally { ledger.close(); }
});

test("invalid envelopes, principals, scopes, payloads and expired requests get stable errors without ledger writes", async () => {
  const ledger = makeLedger();
  try {
    const adapter = new CommonCommandEntryAdapter({ ledger, now: () => 20_000 });
    assert.equal((await adapter.submit(context(), { ...request(), extra: true })).error?.code, "invalid_request");
    assert.equal((await adapter.submit(context("portal"), request())).error?.code, "principal_source_mismatch");
    assert.equal((await adapter.submit(context("discord", { ...principal, scopes: [] }), request())).error?.code, "insufficient_scope");
    assert.equal((await adapter.submit(context(), request({ command: "team.tasks", payload: { unknown: true } }))).error?.code, "invalid_payload");
    assert.equal((await adapter.submit(context(), request({ command: "no.such.command" }))).error?.code, "unknown_command");
    assert.equal((await adapter.submit(context(), request({ issuedAt: 1_000, ttlMs: 1_000 }))).error?.code, "expired_request");
    assert.equal(ledger.get("entry-1", principal), undefined);
  } finally { ledger.close(); }
});

test("request TTL is measured from its issue time instead of being extended on submission", async () => {
  const ledger = makeLedger();
  try {
    const adapter = new CommonCommandEntryAdapter({ ledger, now: () => 10_000 });
    const result = await adapter.submit(context(), request({ issuedAt: 9_000, ttlMs: 5_000 }));
    assert.equal(result.createdAt, 10_000);
    assert.equal(result.expiresAt, 14_000);
    const expired = await adapter.submit(context(), request({ idempotencyKey: "expired-0001", issuedAt: 9_000, ttlMs: 1_000 }));
    assert.equal(expired.error?.code, "expired_request");
  } finally { ledger.close(); }
});

test("idempotency conflicts and ledger failures map to stable non-sensitive errors", async () => {
  const ledger = makeLedger();
  try {
    const adapter = new CommonCommandEntryAdapter({ ledger, now: () => 10_000 });
    const first = await adapter.submit(context(), request());
    const conflict = await adapter.submit(context(), request({ command: "task.resume", payload: { taskId: "task-1", version: 2 } }));
    assert.ok(first.commandId);
    assert.equal(conflict.error?.code, "idempotency_conflict");
    assert.equal(conflict.error?.retryable, false);
  } finally { ledger.close(); }

  const port: CommonCommandLedgerPort = {
    submit: () => { throw new MobileCommandError("command_too_large"); },
  };
  const failure = await new CommonCommandEntryAdapter({ ledger: port }).submit(context(), request());
  assert.deepEqual(failure.error, { code: "request_failed", retryable: false, requestId: "request-0001" });
});

test("unexpected internal errors return retryable request_failed without exposing details", async () => {
  const port: CommonCommandLedgerPort = {
    submit: () => { throw new Error("secret or stack details"); },
  };
  const result = await new CommonCommandEntryAdapter({ ledger: port }).submit(context(), request());
  assert.deepEqual(result.error, { code: "request_failed", retryable: true, requestId: "request-0001" });
  assert.equal(JSON.stringify(result).includes("secret"), false);
});
