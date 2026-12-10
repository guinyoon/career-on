import assert from "node:assert/strict";
import test from "node:test";
import { DebateDiscordAdapter } from "../src/commands/debate.js";
import { DualBotDebate, InMemoryDebateStore, type DebateRole } from "../src/services/dual-bot-debate.js";
import { DualBotDebateOwnerController } from "../src/services/dual-bot-debate-owner-controller.js";

const botUserIds: Record<DebateRole, string> = { iseol: "iseol-bot-1", guinyoon: "guinyoon-bot-1" };

function setup() {
  let nextId = 0;
  const store = new InMemoryDebateStore();
  const debate = new DualBotDebate(store, () => `00000000-0000-4000-8000-${String(++nextId).padStart(12, "0")}`);
  const controller = new DualBotDebateOwnerController(debate, store, botUserIds, ["owner-1"]);
  const published: string[] = [];
  const adapter = new DebateDiscordAdapter({
    controller,
    botUserIds,
    modelRoutes: {
      iseol: { accountRef: "iseol-gpt-account", modelId: "gpt-default" },
      guinyoon: { accountRef: "guinyoon-gpt-account", modelId: "gpt-default" },
    },
    resolveOwner: (id) => id === "owner-1",
    publishManualTurn: async () => { published.push("published"); },
  });
  return { adapter, controller, published };
}

function customId(row: any, index = 0): string { return row.components[index].data.custom_id; }

test("debate button prepares the current role's manual GPT prompt, records pasted answer, and rejects stale reuse", async () => {
  const { adapter, controller, published } = setup();
  const startReply: any[] = [];
  await adapter.handleCommand({
    commandName: "debate", user: { id: "owner-1" }, guildId: "guild-1", channelId: "channel-1",
    options: { getSubcommand: () => "start", getString: (key: string) => ({ subject: "MVP 검토", task_id: "task-1", revision: "v3", first_bot: "iseol" })[key] },
    deferReply: async () => undefined, fetchReply: async () => ({ id: "root-message" }),
    editReply: async (body: any) => { startReply.push(body); },
  } as any);

  const buttonRows = startReply[0].components;
  assert.equal(buttonRows[0].components[0].data.disabled, false);
  assert.equal(buttonRows[0].components[1].data.disabled, true);
  const promptButtonId = customId(buttonRows[0]);
  assert.ok(promptButtonId.length <= 100, "Discord component custom_id must fit its 100 character limit");
  const parts = /^d:prompt:v1:([^:]+):([^:]+):(iseol|guinyoon)$/u.exec(promptButtonId)!;
  const promptMessages: any[] = [];
  await adapter.handleButton({
    customId: promptButtonId, user: { id: "owner-1" },
    reply: async (body: any) => { promptMessages.push(body); },
    followUp: async (body: any) => { promptMessages.push(body); },
  } as any);
  assert.match(promptMessages[0].content, /iseol-gpt-account/u);
  assert.match(promptMessages[0].content, /GPT는 자동 호출되지 않습니다/u);
  assert.equal(promptMessages.at(-1).components[0].components[0].data.custom_id,
    `d:answer:v1:${parts[1]}:${parts[2]}:iseol`);

  const answerButtonId = promptMessages.at(-1).components[0].components[0].data.custom_id;
  assert.ok(answerButtonId.length <= 100, "answer button custom_id must fit Discord's limit");
  const modalResult: any[] = [];
  await adapter.handleButton({
    customId: answerButtonId, user: { id: "owner-1" },
    showModal: async (modal: any) => { modalResult.push(modal.toJSON()); },
  } as any);
  const submitId = modalResult[0].custom_id as string;
  assert.ok(submitId.length <= 100, "modal custom_id must fit Discord's limit");
  await adapter.handleModal({
    customId: submitId, user: { id: "owner-1" }, id: "modal-interaction-1",
    fields: { getTextInputValue: () => JSON.stringify({ kind: "proposal", body: "조사 범위를 좁히겠습니다.", evidence: ["기획 근거"] }) },
    reply: async (body: any) => { modalResult.push(body); },
  } as any);

  const session = controller.get("owner-1", parts[1]!);
  assert.equal(session.turns.length, 1);
  assert.equal(session.turns[0]?.actor, "iseol");
  assert.equal(session.turns[0]?.body, "조사 범위를 좁히겠습니다.");
  assert.equal(session.nextActor, "guinyoon");
  assert.deepEqual(published, ["published"]);
  await adapter.handleButton({
    customId: promptButtonId, user: { id: "owner-1" }, reply: async (body: any) => { modalResult.push(body); },
  } as any);
  assert.match(modalResult.at(-1).content, /stale_debate_turn/u);
});

test("manual GPT prompt buttons and answer modal are owner-only", async () => {
  const { adapter } = setup();
  const replies: any[] = [];
  await adapter.handleButton({
    customId: "d:prompt:v1:unknown:stale:iseol", user: { id: "intruder" },
    reply: async (body: any) => { replies.push(body); },
  } as any);
  assert.match(replies[0].content, /오너만/u);
  const handled = await adapter.handleModal({
    customId: "d:submit:v1:unknown:stale:iseol", user: { id: "intruder" },
    fields: { getTextInputValue: () => "{}" }, reply: async (body: any) => { replies.push(body); },
  } as any);
  assert.equal(handled, true);
  assert.match(replies[1].content, /오너만/u);
});
