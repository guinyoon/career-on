import assert from "node:assert/strict";
import test from "node:test";
import type { ChatInputCommandInteraction } from "discord.js";
import { ModelDiscordAdapter, modelCommand } from "../src/commands/model.js";
import { InHouseModelRequestRouter, ModelRouteUnavailableError, type ModelRequestRouter } from "../src/services/model-selection.js";

function interaction(values: { provider?: string; model_id?: string; request?: string }) {
  const replies: Array<Record<string, unknown>> = [];
  const interaction = {
    commandName: "model", id: "request-123", user: { id: "owner-1" },
    options: { getString: (key: string) => values[key as keyof typeof values] ?? null },
    reply: async (payload: Record<string, unknown>) => { replies.push(payload); },
    deferReply: async (payload: Record<string, unknown>) => { replies.push({ deferred: true, ...payload }); },
    editReply: async (content: string) => { replies.push({ content }); },
  };
  return { interaction: interaction as unknown as ChatInputCommandInteraction, replies };
}

test("/model lists existing GPT-program default, Codex and user-added model routes", async () => {
  const router = new InHouseModelRequestRouter({
    gpt: async () => "", listCustomModels: async () => ["local-model"],
    botAccounts: { iseol: { accountRef: "iseol-account", modelId: "gpt-default" } },
  });
  const catalog = await router.catalog({ bot: "iseol", userId: "owner-1" });
  assert.deepEqual(catalog.default, { provider: "guinyoon-gpt", modelId: "gpt-default" });
  assert.deepEqual(catalog.routes.map(({ provider, status, modelId }) => [provider, status, modelId]), [
    ["guinyoon-gpt", "available", "gpt-default"], ["codex", "not_connected", undefined], ["custom", "not_connected", "local-model"],
  ]);
  const listed = interaction({});
  await new ModelDiscordAdapter({ router, resolveBot: () => "iseol" }).handle(listed.interaction);
  assert.match(String(listed.replies[0]?.content), /기본 모델: \*\*GPT/u);
  assert.match(String(listed.replies[0]?.content), /Codex.*미연결/u);
});

test("per-request Codex selection is submitted once and the next request defaults to GPT", async () => {
  const submitted: unknown[] = [];
  let defaultProvider: string | undefined;
  const router: ModelRequestRouter = {
    catalog: async () => ({ default: { provider: "guinyoon-gpt", modelId: "gpt-default" }, routes: [] }),
    submit: async (input) => {
      submitted.push(input);
      return { status: "accepted", route: input.selection, message: "fake result" };
    },
  };
  const call = interaction({ provider: "codex", request: "review this" });
  await new ModelDiscordAdapter({ router, resolveBot: () => "guinyoon" }).handle(call.interaction);
  assert.equal((submitted[0] as { bot: string }).bot, "guinyoon");
  assert.deepEqual((submitted[0] as { selection: unknown }).selection, { provider: "codex" });
  assert.match(String(call.replies.at(-1)?.content), /Codex.*요청을 전달/u);
  defaultProvider = (await router.catalog({ bot: "guinyoon", userId: "owner-1" })).default.provider;
  assert.equal(defaultProvider, "guinyoon-gpt");
});

test("each bot keeps a separate default GPT account reference", async () => {
  const calls: string[] = [];
  const router = new InHouseModelRequestRouter({
    botAccounts: {
      iseol: { accountRef: "iseol-gpt", modelId: "gpt-default" },
      guinyoon: { accountRef: "guinyoon-gpt", modelId: "gpt-default" },
    },
    gpt: async ({ accountRef }) => { calls.push(accountRef); return "ok"; },
  });
  await router.submit({ bot: "iseol", userId: "owner", requestId: "i1", content: "a", selection: { provider: "guinyoon-gpt", modelId: "gpt-default" } });
  await router.submit({ bot: "guinyoon", userId: "owner", requestId: "g1", content: "b", selection: { provider: "guinyoon-gpt", modelId: "gpt-default" } });
  assert.deepEqual(calls, ["iseol-gpt", "guinyoon-gpt"]);
});

test("unconnected provider choice fails closed and never calls GPT as a silent fallback", async () => {
  let gptCalls = 0;
  const router = new InHouseModelRequestRouter({ gpt: async () => { gptCalls += 1; return "unexpected"; } });
  await assert.rejects(router.submit({
    bot: "iseol", userId: "owner-1", requestId: "r1", content: "work", selection: { provider: "codex" },
  }), (error: unknown) => error instanceof ModelRouteUnavailableError && error.reason === "provider_not_connected");
  assert.equal(gptCalls, 0);
});

test("custom model route requires an explicitly listed model ID and a configured adapter", async () => {
  const router = new InHouseModelRequestRouter({ gpt: async () => "", listCustomModels: async () => ["local-model"] });
  await assert.rejects(router.submit({
    bot: "guinyoon", userId: "owner-1", requestId: "r1", content: "work",
    selection: { provider: "custom", modelId: "unlisted" },
  }), (error: unknown) => error instanceof ModelRouteUnavailableError && error.reason === "unknown_model");
});

test("/model command exposes one request-scoped provider choice and optional request", () => {
  const command = modelCommand.toJSON();
  assert.equal(command.name, "model");
  assert.deepEqual(command.options?.map((option) => option.name), ["provider", "model_id", "request"]);
});
