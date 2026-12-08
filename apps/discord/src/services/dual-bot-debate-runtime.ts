import type { Client } from "discord.js";
import type { DebateRole, DebateSession, DebateStore } from "./dual-bot-debate.js";
import {
  DualBotDebateMentionInbox,
  type DebateMentionBinding,
  type MentionInboxStore,
} from "./dual-bot-debate-mention-inbox.js";
import type { BotMentionEvent } from "./dual-bot-discord-bridge.js";
import { DualBotDiscordBridge } from "./dual-bot-discord-bridge.js";

export interface DualBotDebateRuntimeOptions {
  clients: Record<DebateRole, Client>;
  botUserIds: Record<DebateRole, string>;
  debateStore: DebateStore;
  inboxStore: MentionInboxStore;
  resolveBinding?: (event: BotMentionEvent) => DebateMentionBinding | undefined;
  /** Provider-free callback. It must append the accepted turn using event.eventId as its idempotency key. */
  process: (session: DebateSession, event: BotMentionEvent) => Promise<string | void> | string | void;
}

export interface DualBotDebateRuntime {
  /** Attach listeners explicitly; constructing this runtime never starts Discord handling. */
  start(): void;
  stop(): void;
  readonly started: boolean;
}

/** Composes the durable inbox and two-client bridge without logging in or starting either client. */
export function createDualBotDebateRuntime(options: DualBotDebateRuntimeOptions): DualBotDebateRuntime {
  if (options.clients.iseol === options.clients.guinyoon) {
    throw new Error("two_distinct_debate_clients_required");
  }

  const inbox = new DualBotDebateMentionInbox({
    debateStore: options.debateStore,
    inboxStore: options.inboxStore,
    botUserIds: options.botUserIds,
    resolveBinding: options.resolveBinding ?? ((event) => resolveActiveDebateBinding(options.debateStore, event)),
    process: options.process,
  });
  const bridge = new DualBotDiscordBridge({
    clients: options.clients,
    botUserIds: options.botUserIds,
    onMention: (event) => inbox.handle(event),
  });
  let started = false;

  return {
    get started() { return started; },
    start() {
      if (started) return;
      bridge.start();
      started = true;
    },
    stop() {
      if (!started) return;
      bridge.stop();
      started = false;
    },
  };
}

/** Resolve only a unique active root in the same guild and channel; ambiguous matches fail closed. */
export function resolveActiveDebateBinding(store: DebateStore, event: BotMentionEvent): DebateMentionBinding | undefined {
  if (!event.guildId) return undefined;
  const rootMessageId = event.replyToMessageId ?? event.messageId;
  const sessions = store.findActiveByRoot(event.guildId, event.channelId, rootMessageId);
  if (sessions.length !== 1) return undefined;
  const [session] = sessions;
  if (!session) return undefined;
  return {
    sessionId: session.id,
    taskId: session.taskId,
    sourceRevision: session.sourceRevision,
    rootMessageId: session.sourceMessageId,
  };
}
