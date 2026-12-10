import assert from "node:assert/strict";
import test from "node:test";
import type { Client } from "discord.js";
import { startDualBotDebateHostIfEnabled } from "../src/services/dual-bot-debate-host.js";

class FakeClient {
  user: { id: string } | null;
  logins: string[] = [];
  destroyed = 0;
  loginResult = "ok";
  loginError?: Error;
  loginUserId = "100000000000000002";

  constructor(id: string | null) { this.user = id ? { id } : null; }
  async login(token: string) {
    this.logins.push(token);
    if (this.loginError) throw this.loginError;
    this.user = { id: this.loginUserId };
    return this.loginResult;
  }
  destroy() { this.destroyed += 1; }
}

const expectedIds = { iseol: "100000000000000001", guinyoon: "100000000000000002" };

function options(primary: FakeClient, secondary: FakeClient, createApplication: () => { start(): void; close(): void }) {
  return {
    primary: primary as unknown as Client,
    secondary: secondary as unknown as Client,
    secondaryToken: "guinyoon-token",
    expectedIds,
    createApplication,
  };
}

test("disabled host does not login the second account or construct the application", async () => {
  const primary = new FakeClient(expectedIds.iseol);
  const secondary = new FakeClient(null);
  let constructions = 0;

  const result = await startDualBotDebateHostIfEnabled(false, options(primary, secondary, () => {
    constructions += 1;
    throw new Error("unexpected_construction");
  }));

  assert.deepEqual(result, { status: "disabled" });
  assert.deepEqual(secondary.logins, []);
  assert.equal(secondary.destroyed, 0);
  assert.equal(constructions, 0);
});

test("enabled host verifies both identities before starting and closes only its secondary client", async () => {
  const primary = new FakeClient(expectedIds.iseol);
  const secondary = new FakeClient(null);
  const events: string[] = [];

  const base = options(primary, secondary, () => ({
    start() { events.push("start"); },
    close() { events.push("close"); },
  }));
  const result = await startDualBotDebateHostIfEnabled(true, { ...base, secondaryToken: " guinyoon-token " });

  assert.equal(result.status, "started");
  assert.deepEqual(secondary.logins, ["guinyoon-token"]);
  assert.deepEqual(events, ["start"]);
  if (result.status !== "started") throw new Error("expected_started");
  result.stop();
  result.stop();
  assert.deepEqual(events, ["start", "close"]);
  assert.equal(secondary.destroyed, 1);
  assert.equal(primary.destroyed, 0);
});

test("login, identity, or application failure cleans up the secondary account and listeners", async () => {
  const cases: Array<{ name: string; primaryId: string | null; secondaryId: string | null; loginError?: Error; factoryError?: Error }> = [
    { name: "primary identity", primaryId: "wrong-primary", secondaryId: null },
    { name: "secondary identity", primaryId: expectedIds.iseol, secondaryId: "100000000000000003" },
    { name: "secondary login", primaryId: expectedIds.iseol, secondaryId: null, loginError: new Error("login failed") },
    { name: "application start", primaryId: expectedIds.iseol, secondaryId: expectedIds.guinyoon, factoryError: new Error("start failed") },
  ];

  for (const scenario of cases) {
    const primary = new FakeClient(scenario.primaryId);
    const secondary = new FakeClient(scenario.secondaryId);
    if (scenario.secondaryId) secondary.loginUserId = scenario.secondaryId;
    secondary.loginError = scenario.loginError;
    let closes = 0;
    await assert.rejects(startDualBotDebateHostIfEnabled(true, options(primary, secondary, () => ({
      start() { if (scenario.factoryError) throw scenario.factoryError; },
      close() { closes += 1; },
    }))), /dual_bot_host_start_failed/u, scenario.name);
    assert.equal(secondary.destroyed, 1, scenario.name);
    assert.equal(closes, scenario.factoryError ? 1 : 0, scenario.name);
    assert.equal(primary.destroyed, 0, scenario.name);
    if (scenario.primaryId !== expectedIds.iseol) assert.deepEqual(secondary.logins, [], scenario.name);
  }
});

test("host rejects shared app IDs and empty tokens before login", async () => {
  const primary = new FakeClient(expectedIds.iseol);
  const secondary = new FakeClient(null);
  const base = options(primary, secondary, () => ({ start() {}, close() {} }));
  await assert.rejects(startDualBotDebateHostIfEnabled(true, { ...base, secondaryToken: " " }), /dual_bot_host_start_failed/u);
  await assert.rejects(startDualBotDebateHostIfEnabled(true, {
    ...base, expectedIds: { iseol: "100000000000000009", guinyoon: "100000000000000009" },
  }), /dual_bot_host_start_failed/u);
  assert.deepEqual(secondary.logins, []);
  assert.equal(secondary.destroyed, 2);
});
