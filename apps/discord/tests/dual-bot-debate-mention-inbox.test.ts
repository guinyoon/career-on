import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import test from "node:test";
import { DualBotDebate, InMemoryDebateStore, SQLiteDebateStore } from "../src/services/dual-bot-debate.js";
import { DualBotDebateMentionInbox, SQLiteMentionInboxStore } from "../src/services/dual-bot-debate-mention-inbox.js";
import type { BotMentionEvent } from "../src/services/dual-bot-discord-bridge.js";

const ids = { iseol: "iseol-bot", guinyoon: "guinyoon-bot" };
function event(overrides: Partial<BotMentionEvent> = {}): BotMentionEvent {
  return { eventId: "discord-msg-2", fromRole: "iseol", toRole: "guinyoon", authorId: ids.iseol,
    guildId: "guild-1", channelId: "channel-1", messageId: "discord-msg-2", replyToMessageId: "root-1", content: "근거를 검토해줘", ...overrides };
}
function makeSession(store = new InMemoryDebateStore()) {
  const debate = new DualBotDebate(store, (() => { let i = 0; return () => `id-${++i}`; })());
  const session = debate.start({ subject: "모바일 운영 검토", taskId: "task-1", ownerId: "owner-1", guildId: "guild-1", channelId: "channel-1",
    sourceMessageId: "root-1", sourceRevision: "brief-v3", botUserIds: ids, firstActor: "guinyoon" });
  return { debate, session, store };
}

test("inbox binds mention events to exact owner, bot, guild, channel, root and active session", async () => {
  const { session, store } = makeSession();
  let calls = 0;
  const inbox = new DualBotDebateMentionInbox({ debateStore: store, inboxStore: new SQLiteMentionInboxStore(":memory:"), botUserIds: ids,
    resolveBinding: () => ({ sessionId: session.id, taskId: session.taskId, sourceRevision: session.sourceRevision, rootMessageId: session.sourceMessageId }), process: () => { calls++; return "확인했습니다."; } });
  assert.equal(await inbox.handle(event()), "확인했습니다.");
  assert.equal(await inbox.handle(event({ guildId: "other" })), undefined);
  assert.equal(await inbox.handle(event({ channelId: "other" })), undefined);
  assert.equal(await inbox.handle(event({ replyToMessageId: "other-root" })), undefined);
  assert.equal(await inbox.handle(event({ authorId: "stranger" })), undefined);
  assert.equal(await inbox.handle(event({ toRole: "iseol" })), undefined);
  assert.equal(await inbox.handle(event({ fromRole: "owner", authorId: "owner-1", toRole: "iseol" })), undefined, "owner must target the session's next actor");
  assert.equal(calls, 1);
});

test("failed callback releases its durable claim for retry; a completed duplicate after restart is not resent", async () => {
  const dir = mkdtempSync(join(tmpdir(), "debate-inbox-"));
  const debatePath = join(dir, "debate.sqlite"), inboxPath = join(dir, "inbox.sqlite");
  try {
    let store = new SQLiteDebateStore(debatePath);
    const debate = new DualBotDebate(store, () => "pending-next");
    const session = debate.start({ subject: "재시도 검토", taskId: "task-2", ownerId: "owner-1", guildId: "guild-1", channelId: "channel-1",
      sourceMessageId: "root-1", sourceRevision: "brief-v1", botUserIds: ids, firstActor: "guinyoon" });
    let inboxStore = new SQLiteMentionInboxStore(inboxPath), calls = 0;
    let failOnce = true;
    const createInbox = () => new DualBotDebateMentionInbox({ debateStore: store, inboxStore, botUserIds: ids,
      resolveBinding: () => ({ sessionId: session.id, taskId: session.taskId, sourceRevision: session.sourceRevision, rootMessageId: session.sourceMessageId }), process: () => { calls++; if (failOnce) { failOnce = false; throw new Error("temporary"); } return "검토 결과"; } });
    const handler = createInbox();
    await assert.rejects(() => handler.handle(event()), /temporary/u);
    assert.equal(await handler.handle(event()), "검토 결과");
    inboxStore.close(); store.close();

    store = new SQLiteDebateStore(debatePath);
    inboxStore = new SQLiteMentionInboxStore(inboxPath);
    const afterRestart = new DualBotDebateMentionInbox({ debateStore: store, inboxStore, botUserIds: ids,
      resolveBinding: () => ({ sessionId: session.id, taskId: session.taskId, sourceRevision: session.sourceRevision, rootMessageId: session.sourceMessageId }), process: () => { calls++; return "중복 회신"; } });
    assert.equal(await afterRestart.handle(event()), undefined, "at-most-once delivery: a completed duplicate is not sent again");
    assert.equal(calls, 2);
    inboxStore.close(); store.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("event ID reuse with changed content does not invoke callback twice", async () => {
  const { session, store } = makeSession();
  const inboxStore = new SQLiteMentionInboxStore(":memory:");
  let calls = 0;
  const inbox = new DualBotDebateMentionInbox({ debateStore: store, inboxStore, botUserIds: ids, resolveBinding: () => ({ sessionId: session.id, taskId: session.taskId, sourceRevision: session.sourceRevision, rootMessageId: session.sourceMessageId }),
    process: () => { calls++; return "완료"; } });
  await inbox.handle(event());
  assert.equal(await inbox.handle(event({ content: "다른 문장" })), undefined);
  assert.equal(calls, 1);
  inboxStore.close();
});

test("stale processing claims are reclaimed after the bounded lease", async () => {
  const dir = mkdtempSync(join(tmpdir(), "debate-inbox-lease-"));
  const path = join(dir, "inbox.sqlite");
  try {
    const first = new SQLiteMentionInboxStore(path);
    assert.equal(first.claim("discord-msg-2", "expired-fingerprint"), true);
    first.close();
    const db = new DatabaseSync(path);
    db.prepare("UPDATE dual_bot_mention_inbox SET created_at = ? WHERE event_id = ?").run(Date.now() - 180_000, "discord-msg-2");
    db.close();
    const inboxStore = new SQLiteMentionInboxStore(path);
    assert.equal(inboxStore.claim("discord-msg-2", "expired-fingerprint"), true);
    inboxStore.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
