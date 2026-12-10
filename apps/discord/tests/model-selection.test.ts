import assert from "node:assert/strict";
import test from "node:test";
import type { ChatInputCommandInteraction } from "discord.js";
import { ModelDiscordAdapter, modelCommand } from "../src/commands/model.js";
import { InHouseModelRequestRouter, ModelRouteUnavailableError, type ModelRequestRouter } from "../src/services/model-selection.js";

function interaction(values: { provider?: string; model_id?: string; request?: string }, userId = "owner-1", applicationId = "iseol-app") {
  const replies: Array<Record<string, unknown>> = [];
  const interaction = {
    commandName: "model", id: "request-123", user: { id: userId }, applicationId,
    options: { getString: (key: string) => values[key as keyof typeof values] ?? null },
    reply: async (payload: Record<string, unknown>) => { replies.push(payload); },
    deferReply: async (payload: Record<string, unknown>) => { replies.push({ deferred: true, ...payload }); },
    editReply: async (content: string) => { replies.push({ content }); },
  };
  return { interaction: interaction as unknown as ChatInputCommandInteraction, replies };
}

const ownerOnly = (userId: string) => userId === "owner-1";

test("/model lists existing GPT-program default, Codex and user-added model routes", async () => {
  const router = new InHouseModelRequestRouter({
    gpt: async () => "", listCustomModels: async () => ["local-model"],
    botAccounts: { iseol: { accountRef: "iseol-account", modelId: "gpt-default" } },
    gptConnected: true,
  });
  const catalog = await router.catalog({ bot: "iseol", userId: "owner-1" });
  assert.deepEqual(catalog.default, { provider: "guinyoon-gpt", modelId: "gpt-default" });
  assert.deepEqual(catalog.routes.map(({ provider, status, modelId }) => [provider, status, modelId]), [
    ["guinyoon-gpt", "available", "gpt-default"], ["codex", "not_connected", undefined], ["custom", "not_connected", "local-model"],
  ]);
  const listed = interaction({});
  await new ModelDiscordAdapter({ router, resolvePrincipal: ownerOnly, resolveBot: () => "iseol" }).handle(listed.interaction);
  assert.match(String(listed.replies.at(-1)?.content), /기본 모델: \*\*GPT/u);
  assert.match(String(listed.replies.at(-1)?.content), /Codex.*미연결/u);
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
  await new ModelDiscordAdapter({ router, resolvePrincipal: ownerOnly, resolveBot: () => "guinyoon" }).handle(call.interaction);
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
    gptConnected: true,
    gpt: async ({ accountRef }) => { calls.push(accountRef); return "ok"; },
  });
  await router.submit({ bot: "iseol", userId: "owner", requestId: "i1", content: "a", selection: { provider: "guinyoon-gpt", modelId: "gpt-default" } });
  await router.submit({ bot: "guinyoon", userId: "owner", requestId: "g1", content: "b", selection: { provider: "guinyoon-gpt", modelId: "gpt-default" } });
  assert.deepEqual(calls, ["iseol-gpt", "guinyoon-gpt"]);
});

test("GPT connection is checked dynamically per bot and the selected role account is passed through", async () => {
  const calls: string[] = [];
  let iseolConnected = false;
  const router = new InHouseModelRequestRouter({
    botAccounts: {
      iseol: { accountRef: "iseol-profile", modelId: "gpt-default" },
      guinyoon: { accountRef: "guinyoon-profile", modelId: "gpt-default" },
    },
    gptConnected: ({ bot }) => bot === "iseol" ? iseolConnected : true,
    gpt: async ({ accountRef }) => { calls.push(accountRef); return "ok"; },
  });

  assert.equal((await router.catalog({ bot: "iseol", userId: "owner" })).routes[0]?.status, "not_connected");
  assert.equal((await router.catalog({ bot: "guinyoon", userId: "owner" })).routes[0]?.status, "available");
  await assert.rejects(router.submit({
    bot: "iseol", userId: "owner", requestId: "i1", content: "hello",
    selection: { provider: "guinyoon-gpt", modelId: "gpt-default" },
  }), (error: unknown) => error instanceof ModelRouteUnavailableError && error.reason === "provider_not_connected");

  iseolConnected = true;
  await router.submit({
    bot: "iseol", userId: "owner", requestId: "i2", content: "hello",
    selection: { provider: "guinyoon-gpt", modelId: "gpt-default" },
  });
  assert.deepEqual(calls, ["iseol-profile"]);
});

test("custom listed models are resolved and executed through the same bot-specific account", async () => {
  const catalogRequests: string[] = [];
  const execution: string[] = [];
  const router = new InHouseModelRequestRouter({
    botAccounts: {
      iseol: { accountRef: "iseol-profile", modelId: "gpt-default" },
      guinyoon: { accountRef: "guinyoon-profile", modelId: "gpt-default" },
    },
    gptConnected: true,
    gpt: async () => "default",
    listCustomModels: async ({ bot }) => { catalogRequests.push(bot); return ["gpt-model-x"]; },
    custom: async ({ bot, modelId }) => { execution.push(`${bot}:${modelId}`); return "custom"; },
  });

  const catalog = await router.catalog({ bot: "iseol", userId: "owner" });
  assert.equal(catalog.routes.find((route) => route.provider === "custom")?.status, "available");
  await router.submit({
    bot: "iseol", userId: "owner", requestId: "i3", content: "hello",
    selection: { provider: "custom", modelId: "gpt-model-x" },
  });
  assert.deepEqual(catalogRequests, ["iseol", "iseol"]);
  assert.deepEqual(execution, ["iseol:gpt-model-x"]);
});

test("GPT remains the declared default but is shown unavailable until the in-house adapter is connected", async () => {
  const router = new InHouseModelRequestRouter({
    botAccounts: { iseol: { accountRef: "iseol-account", modelId: "gpt-default" } },
    gpt: async () => "must not run",
  });
  const catalog = await router.catalog({ bot: "iseol", userId: "owner" });
  assert.deepEqual(catalog.default, { provider: "guinyoon-gpt", modelId: "gpt-default" });
  assert.equal(catalog.routes[0]?.status, "not_connected");
  await assert.rejects(router.submit({
    bot: "iseol", userId: "owner", requestId: "gpt-1", content: "hello",
    selection: { provider: "guinyoon-gpt", modelId: "gpt-default" },
  }), (error: unknown) => error instanceof ModelRouteUnavailableError && error.reason === "provider_not_connected");
});

test("model routes require an owner allowlist and resolve the bot by Discord application ID", async () => {
  let catalogCalls = 0;
  const router: ModelRequestRouter = {
    catalog: async () => { catalogCalls += 1; return { default: { provider: "guinyoon-gpt", modelId: "gpt-default" }, routes: [] }; },
    submit: async () => { throw new Error("not used"); },
  };
  const adapter = new ModelDiscordAdapter({
    router,
    resolvePrincipal: ownerOnly,
    resolveBot: (input) => input.applicationId === "iseol-app" ? "iseol" : input.applicationId === "guinyoon-app" ? "guinyoon" : undefined,
  });
  const unauthorized = interaction({}, "stranger");
  await adapter.handle(unauthorized.interaction);
  assert.match(String(unauthorized.replies[0]?.content), /등록된 소유자만/u);
  assert.equal(catalogCalls, 0);

  const unknownApp = interaction({}, "owner-1", "unknown-app");
  await adapter.handle(unknownApp.interaction);
  assert.match(String(unknownApp.replies[0]?.content), /앱에는 모델 경로가 연결/u);
  assert.equal(catalogCalls, 0);

  const guinyoon = interaction({}, "owner-1", "guinyoon-app");
  await adapter.handle(guinyoon.interaction);
  assert.equal(catalogCalls, 1);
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

test("selecting a model without a request does not pretend the selection was saved", async () => {
  let calls = 0;
  const router: ModelRequestRouter = {
    catalog: async () => ({ default: { provider: "guinyoon-gpt", modelId: "gpt-default" }, routes: [] }),
    submit: async () => { calls += 1; throw new Error("must not submit"); },
  };
  const call = interaction({ provider: "codex" });
  await new ModelDiscordAdapter({ router, resolvePrincipal: ownerOnly, resolveBot: () => "iseol" }).handle(call.interaction);
  assert.match(String(call.replies[0]?.content), /모델 선택은 저장되지 않습니다/u);
  assert.equal(calls, 0);
});
