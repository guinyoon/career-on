import assert from "node:assert/strict";
import test from "node:test";
import type { ButtonInteraction, ChatInputCommandInteraction } from "discord.js";
import { remoteCommand, MobileOpsDiscordAdapter } from "../src/commands/remote.js";
import { createMobileOpsRuntime } from "../src/services/mobile-ops-runtime.js";
import { MobileCommandLedger, type CommandPrincipal } from "../src/services/mobile-command-ledger.js";
import { createMobileOpsRuntime } from "../src/services/mobile-ops-runtime.js";

const ownerId = "12345678901234567";
const owner: CommandPrincipal = {
  subject: `discord:${ownerId}`, source: "discord",
  scopes: ["work:read", "factory:read", "team:read", "review:read", "opportunity:read", "task:control", "factory:control", "command:approve"],
};

function commandFake(userId: string, subcommand: string, values: Record<string, string | number | null> = {}, id = "11111111111111111") {
  const replies: Array<Record<string, unknown>> = [];
  const interaction = {
    commandName: "remote", id, user: { id: userId },
    options: {
      getSubcommand: () => subcommand,
      getString: (name: string) => (values[name] as string | null | undefined) ?? null,
      getInteger: (name: string) => (values[name] as number | null | undefined) ?? null,
    },
    reply: async (payload: Record<string, unknown>) => { replies.push(payload); },
  };
  return { interaction: interaction as unknown as ChatInputCommandInteraction, replies };
}

function buttonFake(userId: string, customId: string) {
  const replies: Array<Record<string, unknown>> = [];
  const updates: Array<Record<string, unknown>> = [];
  const interaction = {
    customId, user: { id: userId },
    reply: async (payload: Record<string, unknown>) => { replies.push(payload); },
    update: async (payload: Record<string, unknown>) => { updates.push(payload); },
  };
  return { interaction: interaction as unknown as ButtonInteraction, replies, updates };
}

test("/remote exposes request, status and factory commands without registering anything at runtime", () => {
  const command = remoteCommand.toJSON();
  assert.equal(command.name, "remote");
  assert.deepEqual(command.options?.map((option) => option.name), ["request", "status", "approvals", "factory"]);
  assert.equal(createMobileOpsRuntime("", ":memory:"), undefined);
});

test("mobile runtime maps synthetic API and worker credentials to one durable owner ledger", () => {
  const runtime = createMobileOpsRuntime(ownerId, ":memory:", "synthetic-owner-api", "pc-test", "synthetic-worker-token");
  assert.ok(runtime?.apiOptions);
  assert.equal(runtime.apiOptions.resolvePrincipal("synthetic-owner-api")?.subject, owner.subject);
  assert.equal(runtime.apiOptions.resolvePrincipal("wrong-token"), undefined);
  assert.equal(runtime.apiOptions.resolveWorker("synthetic-worker-token")?.workerId, "pc-test");
  assert.equal(runtime.apiOptions.resolveWorker("wrong-token"), undefined);
  runtime.close();
  assert.throws(() => createMobileOpsRuntime("not-a-discord-id", ":memory:"), /valid Discord user IDs/u);
  assert.throws(() => createMobileOpsRuntime("", ":memory:", "", "pc-test", ""), /configured together/u);
  assert.throws(() => createMobileOpsRuntime("", ":memory:", "same-test-token", "", "", "same-test-token"), /must be distinct/u);
  assert.throws(() => createMobileOpsRuntime("", ":memory:", "", "", "", "synthetic-jebris-api"), /owner approval identity/u);
  assert.throws(() => createMobileOpsRuntime(`${ownerId},12345678901234568`, ":memory:", "", "", "", "synthetic-jebris-api"), /exactly one Discord owner/u);
  const jebrisRuntime = createMobileOpsRuntime(ownerId, ":memory:", "", "", "", "synthetic-jebris-api");
  assert.ok(jebrisRuntime?.apiOptions);
  const jebrisPrincipal = jebrisRuntime.apiOptions.resolvePrincipal("synthetic-jebris-api");
  assert.equal(jebrisPrincipal?.source, "jebris");
  assert.equal(jebrisPrincipal?.scopes.includes("command:approve"), false);
  assert.equal(jebrisPrincipal?.scopes.includes("opportunity:read"), true);
  assert.equal(jebrisPrincipal?.scopes.includes("work:read"), true);
  assert.equal(jebrisPrincipal?.scopes.includes("command:approve"), false);
  assert.equal(jebrisRuntime.apiOptions.resolvePrincipal("synthetic-owner-api"), undefined);
  jebrisRuntime.close();
  const callerRuntime = createMobileOpsRuntime(ownerId, ":memory:", "", "", "", "", "synthetic-cli-api", "synthetic-mcp-api");
  assert.ok(callerRuntime?.apiOptions);
  const cliPrincipal = callerRuntime.apiOptions.resolvePrincipal("synthetic-cli-api");
  assert.equal(cliPrincipal?.source, "cli");
  assert.equal(cliPrincipal?.subject, owner.subject);
  assert.equal(cliPrincipal?.scopes.includes("command:approve"), false);
  assert.equal(callerRuntime.apiOptions.resolvePrincipal("synthetic-mcp-api")?.source, "mcp");
  assert.equal(cliPrincipal?.scopes.includes("work:read"), true);
  callerRuntime.close();
  assert.throws(() => createMobileOpsRuntime("", ":memory:", "", "", "", "", "synthetic-cli-api"), /owner approval identity/u);
  assert.throws(() => createMobileOpsRuntime(ownerId, ":memory:", "", "", "", "", "same-api", "same-api"), /tokens must be distinct/u);
});

test("Discord requests are owner-gated, idempotent, and require command-specific scope and version", async () => {
  const ledger = new MobileCommandLedger(":memory:");
  const adapter = new MobileOpsDiscordAdapter({ ledger, resolvePrincipal: (id) => id === ownerId ? owner : undefined, now: () => 10_000 });
  try {
    const stranger = commandFake("98765432109876543", "request", { action: "task.resume", task_id: "task-1", version: 4 });
    await adapter.handleCommand(stranger.interaction);
    assert.match(String(stranger.replies[0]?.content), /권한이 없습니다/u);
    assert.equal(ledger.claim("pc-main", 10_000), undefined);

    const invalid = commandFake(ownerId, "request", { action: "task.resume", task_id: "task-1" });
    await adapter.handleCommand(invalid.interaction);
    assert.match(String(invalid.replies[0]?.content), /invalid_payload/u);

    const request = commandFake(ownerId, "request", { action: "task.resume", task_id: "task-1", version: 4 });
    await adapter.handleCommand(request.interaction);
    const reply = request.replies[0]!;
    assert.match(String(reply.content), /대상 버전: 4/u);
    const row = (reply.components as Array<{ components: Array<{ toJSON: () => { custom_id: string } }> }>)[0]!;
    const buttonId = row.components[0]!.toJSON().custom_id;
    assert.match(buttonId, /^mro:confirm:v1:.+:1$/u);

    const wrongOwner = buttonFake("98765432109876543", buttonId);
    await adapter.handleButton(wrongOwner.interaction);
    assert.match(String(wrongOwner.replies[0]?.content), /권한이 없습니다/u);
    assert.equal(ledger.claim("pc-main", 10_000), undefined);

    const stale = buttonFake(ownerId, buttonId.replace(/:1$/u, ":2"));
    await adapter.handleButton(stale.interaction);
    assert.match(String(stale.replies[0]?.content), /stale_command_version/u);

    const approve = buttonFake(ownerId, buttonId);
    await adapter.handleButton(approve.interaction);
    assert.match(String(approve.updates[0]?.content), /배차 대기열/u);
    const claimed = ledger.claim("pc-main", 10_000);
    assert.equal(claimed?.command, "task.resume");
    assert.deepEqual(claimed?.payload, { taskId: "task-1", version: 4 });
  } finally { ledger.close(); }
});

test("/remote status and factory status stay private and expose only the owner's command", async () => {
  const ledger = new MobileCommandLedger(":memory:");
  const adapter = new MobileOpsDiscordAdapter({ ledger, resolvePrincipal: (id) => id === ownerId ? owner : undefined, now: () => 10_000 });
  try {
    const submitted = ledger.submit(owner, { idempotencyKey: "request-status-0001", command: "factory.pause", payload: {} }, 10_000);
    const status = commandFake(ownerId, "status", { command_id: submitted.id });
    await adapter.handleCommand(status.interaction);
    assert.match(String(status.replies[0]?.content), /awaiting_confirmation/u);

    const stranger = commandFake("98765432109876543", "status", { command_id: submitted.id });
    await adapter.handleCommand(stranger.interaction);
    assert.match(String(stranger.replies[0]?.content), /권한이 없습니다/u);

    const factory = commandFake(ownerId, "factory", { worker_id: "pc-main" });
    await adapter.handleCommand(factory.interaction);
    assert.match(String(factory.replies[0]?.content), /오프라인/u);
  } finally { ledger.close(); }
});

test("/remote approvals reloads only unexpired owner commands and keeps each approval bound to its version", async () => {
  const ledger = new MobileCommandLedger(":memory:");
  const adapter = new MobileOpsDiscordAdapter({ ledger, resolvePrincipal: (id) => id === ownerId ? owner : undefined, now: () => 10_000 });
  try {
    ledger.submit(owner, { idempotencyKey: "pending-approval-0001", command: "task.resume", payload: { taskId: "task-1", version: 2 } }, 10_000);
    ledger.submit(owner, { idempotencyKey: "pending-approval-0002", command: "factory.pause", payload: {} }, 10_000);
    ledger.submit(owner, { idempotencyKey: "expired-approval-0001", command: "task.stop", payload: { taskId: "task-old", version: 1 }, ttlMs: 1_000 }, 0);
    const approvals = commandFake(ownerId, "approvals");
    await adapter.handleCommand(approvals.interaction);
    assert.equal(approvals.replies.length, 1);
    assert.match(String(approvals.replies[0]?.content), /task.resume/u);
    assert.match(String(approvals.replies[0]?.content), /factory.pause/u);
    assert.doesNotMatch(String(approvals.replies[0]?.content), /task-old/u);
    const rows = approvals.replies[0]?.components as Array<{ components: Array<{ toJSON: () => { custom_id: string } }> }>;
    assert.equal(rows[0]?.components.length, 2);
    assert.ok(rows[0]?.components.every((button) => /^mro:confirm:v1:.+:1$/u.test(button.toJSON().custom_id)));
  } finally { ledger.close(); }
});
