import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";
import type { Client, Message } from "discord.js";
import { DualBotDiscordBridge, type BotMentionEvent } from "../src/services/dual-bot-discord-bridge.js";

const ids = { iseol: "10000000000000001", guinyoon: "20000000000000002" };
function fakeClient() {
  const emitter = new EventEmitter();
  const sent: Array<Record<string, unknown>> = [];
  const client = Object.assign(emitter, {
    channels: {
      fetch: async () => ({
        isTextBased: () => true,
        send: async (payload: Record<string, unknown>) => { sent.push(payload); },
      }),
    },
  }) as unknown as Client;
  return { client, emitter, sent };
}
function message({ id, authorId, bot = false, mentions = [], content }: { id: string; authorId: string; bot?: boolean; mentions?: string[]; content: string }): Message {
  return {
    id, author: { id: authorId, bot },
    mentions: { users: new Map(mentions.map((userId) => [userId, { id: userId }])) },
    content, guildId: "guild-1", channelId: "channel-1",
  } as unknown as Message;
}

test("human mobile mention routes to exactly one bot account, strips its mention, and sends as that account", async () => {
  const iseol = fakeClient();
  const guinyoon = fakeClient();
  const received: BotMentionEvent[] = [];
  const bridge = new DualBotDiscordBridge({
    clients: { iseol: iseol.client, guinyoon: guinyoon.client }, botUserIds: ids,
    onMention: async (event) => { received.push(event); return "구인윤이 확인했어요."; },
  });
  bridge.start();
  try {
    const input = message({ id: "message-1", authorId: "owner-1", mentions: [ids.guinyoon], content: `<@${ids.guinyoon}> 공모전 기획을 검토해줘` });
    iseol.emitter.emit("messageCreate", input);
    guinyoon.emitter.emit("messageCreate", input);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(received.length, 1);
    assert.equal(received[0]?.fromRole, "owner");
    assert.equal(received[0]?.toRole, "guinyoon");
    assert.equal(received[0]?.content, "공모전 기획을 검토해줘");
    assert.equal(guinyoon.sent.length, 1);
    assert.equal(iseol.sent.length, 0);
    assert.equal((guinyoon.sent[0]?.reply as { messageReference: string }).messageReference, "message-1");
  } finally { bridge.stop(); }
});

test("bot-to-bot mentions hand off once; ambiguous, unrelated and self mentions are ignored", async () => {
  const iseol = fakeClient();
  const guinyoon = fakeClient();
  const received: BotMentionEvent[] = [];
  const bridge = new DualBotDiscordBridge({
    clients: { iseol: iseol.client, guinyoon: guinyoon.client }, botUserIds: ids,
    onMention: (event) => { received.push(event); },
  });
  bridge.start();
  try {
    const handoff = message({ id: "handoff-1", authorId: ids.iseol, bot: true, mentions: [ids.guinyoon], content: `<@${ids.guinyoon}> 근거가 이 주장과 맞지 않으니 다시 검토해줘` });
    iseol.emitter.emit("messageCreate", handoff);
    guinyoon.emitter.emit("messageCreate", handoff);
    iseol.emitter.emit("messageCreate", message({ id: "ambiguous", authorId: "owner-1", mentions: Object.values(ids), content: "둘 다 봐줘" }));
    iseol.emitter.emit("messageCreate", message({ id: "self", authorId: ids.iseol, bot: true, mentions: [ids.iseol], content: "나 자신" }));
    iseol.emitter.emit("messageCreate", message({ id: "stranger-bot", authorId: "30000000000000003", bot: true, mentions: [ids.guinyoon], content: "외부 봇" }));
    iseol.emitter.emit("messageCreate", message({ id: "no-mention", authorId: "owner-1", content: "그냥 채팅" }));
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(received.length, 1);
    assert.equal(received[0]?.fromRole, "iseol");
    assert.equal(received[0]?.toRole, "guinyoon");
    assert.equal(received[0]?.content, "근거가 이 주장과 맞지 않으니 다시 검토해줘");
  } finally { bridge.stop(); }
});

test("bridge requires distinct bot identities and stop removes both listeners", () => {
  const iseol = fakeClient();
  const guinyoon = fakeClient();
  assert.throws(() => new DualBotDiscordBridge({ clients: { iseol: iseol.client, guinyoon: guinyoon.client }, botUserIds: { iseol: "same", guinyoon: "same" }, onMention: () => undefined }), /two_distinct_debate_accounts_required/u);
  const bridge = new DualBotDiscordBridge({ clients: { iseol: iseol.client, guinyoon: guinyoon.client }, botUserIds: ids, onMention: () => undefined });
  bridge.start();
  assert.equal(iseol.emitter.listenerCount("messageCreate"), 1);
  assert.equal(guinyoon.emitter.listenerCount("messageCreate"), 1);
  bridge.stop();
  assert.equal(iseol.emitter.listenerCount("messageCreate"), 0);
  assert.equal(guinyoon.emitter.listenerCount("messageCreate"), 0);
});
