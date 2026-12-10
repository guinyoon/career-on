import assert from "node:assert/strict";
import test from "node:test";
import type { ModelRequestRouter } from "../src/services/model-selection.js";
import { createModelRoutedDebateAgents } from "../src/services/dual-bot-debate-model-adapter.js";

test("each debate role uses its own GPT route and returns a structured turn", async () => {
  const calls: Array<Record<string, unknown>> = [];
  const router: ModelRequestRouter = {
    async catalog() { throw new Error("not_used"); },
    async submit(input) {
      calls.push(input);
      return { status: "accepted", route: input.selection, message: JSON.stringify({ kind: "proposal", body: "검토 제안", evidence: ["공개 기록"] }) };
    },
  };
  const agents = createModelRoutedDebateAgents(router, {
    discordUserIds: { iseol: "iseol-bot", guinyoon: "guinyoon-bot" },
    accountRefs: { iseol: "iseol-chatgpt", guinyoon: "guinyoon-chatgpt" },
    modelIds: { iseol: "gpt-default", guinyoon: "gpt-default" },
  });

  const context = {
    subject: "합성 주제", taskId: "task-1", sourceRevision: "r1", requestId: "event-1", turns: [],
    expectedKind: "proposal" as const, ownerPrompt: "근거와 반론을 정리해",
  };
  const [iseolDraft, guinyoonDraft] = await Promise.all([
    agents.iseol.generate(context), agents.guinyoon.generate(context),
  ]);

  assert.deepEqual(iseolDraft, { kind: "proposal", body: "검토 제안", evidence: ["공개 기록"] });
  assert.deepEqual(guinyoonDraft, iseolDraft);
  assert.deepEqual(calls.map(({ bot, userId, selection }) => ({ bot, userId, selection })), [
    { bot: "iseol", userId: "iseol-bot", selection: { provider: "guinyoon-gpt", modelId: "gpt-default" } },
    { bot: "guinyoon", userId: "guinyoon-bot", selection: { provider: "guinyoon-gpt", modelId: "gpt-default" } },
  ]);
  assert.notEqual(calls[0]?.requestId, calls[1]?.requestId);
  assert.match(String(calls[0]?.content), /합성 주제/u);
});

test("invalid model output fails closed instead of fabricating a turn", async () => {
  const router: ModelRequestRouter = {
    async catalog() { throw new Error("not_used"); },
    async submit(input) { return { status: "accepted", route: input.selection, message: "not json" }; },
  };
  const agents = createModelRoutedDebateAgents(router, {
    discordUserIds: { iseol: "iseol-bot", guinyoon: "guinyoon-bot" },
    accountRefs: { iseol: "iseol-chatgpt", guinyoon: "guinyoon-chatgpt" },
    modelIds: { iseol: "gpt-default", guinyoon: "gpt-default" },
  });

  await assert.rejects(agents.iseol.generate({
    subject: "합성", taskId: "task-2", sourceRevision: "r1", requestId: "event-2", turns: [], expectedKind: "proposal",
  }), /invalid_debate_agent_response/u);
});

test("model request errors propagate and identical retries keep an idempotency key", async () => {
  const requestIds: string[] = [];
  const router: ModelRequestRouter = {
    async catalog() { throw new Error("not_used"); },
    async submit(input) { requestIds.push(input.requestId); throw new Error("provider_not_connected"); },
  };
  const agents = createModelRoutedDebateAgents(router, {
    discordUserIds: { iseol: "iseol-bot", guinyoon: "guinyoon-bot" },
    accountRefs: { iseol: "iseol-chatgpt", guinyoon: "guinyoon-chatgpt" },
    modelIds: { iseol: "gpt-default", guinyoon: "gpt-default" },
  });
  const context = { subject: "retry", taskId: "task-3", sourceRevision: "r1", requestId: "event-3", turns: [], expectedKind: "proposal" as const };

  await assert.rejects(agents.iseol.generate(context), /provider_not_connected/u);
  await assert.rejects(agents.iseol.generate(context), /provider_not_connected/u);
  assert.equal(requestIds.length, 2);
  assert.equal(requestIds[0], requestIds[1]);
});

test("roles may share a model ID but cannot share a GPT account reference", () => {
  const router: ModelRequestRouter = {
    async catalog() { throw new Error("not_used"); },
    async submit(input) { return { status: "accepted", route: input.selection, message: "{}" }; },
  };
  assert.throws(() => createModelRoutedDebateAgents(router, {
    discordUserIds: { iseol: "iseol-bot", guinyoon: "guinyoon-bot" },
    accountRefs: { iseol: "same", guinyoon: "same" },
    modelIds: { iseol: "gpt-default", guinyoon: "gpt-default" },
  }), /distinct_debate_model_accounts_required/u);
});
