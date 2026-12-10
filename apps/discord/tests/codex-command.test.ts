import assert from "node:assert/strict";
import test from "node:test";
import type { ChatInputCommandInteraction } from "discord.js";
import { CodexDiscordAdapter, codexCommand } from "../src/commands/codex.js";
import { commandHelpEmbed } from "../src/services/command-help.js";
import type { CodexJobCommandAdapter } from "../src/services/codex-executor/domain.js";

function fake(subcommand: string, values: Record<string, string>) {
  const replies: Array<Record<string, unknown>> = [];
  const interaction = {
    commandName: "codex", id: "interaction-123", user: { id: "owner-1" },
    options: {
      getSubcommand: () => subcommand,
      getString: (name: string) => values[name] ?? null,
    },
    reply: async (payload: Record<string, unknown>) => { replies.push(payload); },
  };
  return { interaction: interaction as unknown as ChatInputCommandInteraction, replies };
}

test("/codex is separate from chat model selection and offers request/status/cancel", () => {
  const command = codexCommand.toJSON();
  assert.equal(command.name, "codex");
  assert.deepEqual(command.options?.map((option) => option.name), ["request", "status", "cancel", "usage"]);
});

test("Iseol help lists the new remote, model and Codex entry points", () => {
  const embed = commandHelpEmbed().toJSON();
  const fields = embed.fields ?? [];
  assert.ok(fields.some((field) => field.name === "/remote"));
  assert.ok(fields.some((field) => field.name === "/model"));
  assert.ok(fields.some((field) => field.name === "/codex"));
});

test("Codex request is queued through the injected scoped job adapter", async () => {
  const submitted: unknown[] = [];
  const queuedIds: string[] = [];
  const jobs: CodexJobCommandAdapter = {
    submit: (input) => {
      submitted.push(input);
      return { duplicate: false, job: {
        id: "codex-job-1", subject: "owner-1", idempotencyKey: input.requestId,
        workspaceId: input.workspaceId, action: input.action, task: input.task,
        status: "queued", createdAt: 1, updatedAt: 1, logs: [], logsTruncated: false,
      } };
    },
    get: () => { throw new Error("unused"); },
    cancel: () => { throw new Error("unused"); },
  };
  const call = fake("request", { workspace: "repo-a", action: "review", task: "review this change" });
  await new CodexDiscordAdapter({ jobs, onQueued: (id) => queuedIds.push(id) }).handle(call.interaction);
  assert.deepEqual(submitted, [{
    userId: "owner-1", requestId: "interaction-123", workspaceId: "repo-a", action: "review", task: "review this change",
  }]);
  assert.match(String(call.replies[0]?.content), /대기열에 등록/u);
  assert.match(String(call.replies[0]?.content), /\/codex status/u);
  assert.deepEqual(queuedIds, ["codex-job-1"]);
});

test("Codex status displays the bounded final worker summary", async () => {
  const jobs: CodexJobCommandAdapter = {
    submit: () => { throw new Error("unused"); },
    get: () => ({
      id: "codex-job-1", subject: "owner-1", idempotencyKey: "request-0001", workspaceId: "repo-a",
      action: "implement", task: "task", status: "succeeded", createdAt: 1, updatedAt: 2,
      logs: [], logsTruncated: false, result: { summary: "Implemented and checked." },
    }),
    cancel: () => { throw new Error("unused"); },
  };
  const call = fake("status", { job_id: "codex-job-1" });
  await new CodexDiscordAdapter({ jobs }).handle(call.interaction);
  assert.match(String(call.replies[0]?.content), /Implemented and checked\./u);
  assert.equal(call.replies[0]?.ephemeral, false, "the requested task status is visible in the channel");
});

test("without a host job adapter the command fails closed as disabled", async () => {
  const call = fake("request", { workspace: "repo-a", action: "implement", task: "change code" });
  await new CodexDiscordAdapter().handle(call.interaction);
  assert.match(String(call.replies[0]?.content), /아직 비활성/u);
});
