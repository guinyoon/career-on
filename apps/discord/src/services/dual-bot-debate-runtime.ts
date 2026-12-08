import type { Client } from "discord.js";
import type { DebateRole, DebateRunOptions, DebateSession, DebateStore, DualBotDebateRunner } from "./dual-bot-debate.js";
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
  /** Injected callback. It must append the accepted turn using event.eventId as its idempotency key. */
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

/** Turns one accepted mention into a bounded two-agent run; callers choose when it is enabled. */
export function createDebateRunnerMentionProcessor(
  runner: Pick<DualBotDebateRunner, "runUntilOwnerDecision">,
  options: Pick<DebateRunOptions, "onTurn"> = {},
): (session: DebateSession, event: BotMentionEvent) => Promise<string> {
  return async (session, event) => {
    const result = await runner.runUntilOwnerDecision(session.id, { ownerPrompt: event.content, onTurn: options.onTurn });
    const lines = ["공동 검토 결과", result.report?.conclusion ?? "토론 결과를 정리하지 못했습니다."];
    for (const actor of ["iseol", "guinyoon"] as const) {
      const lastTurn = [...result.turns].reverse().find((turn) => turn.actor === actor);
      if (lastTurn) lines.push(`${actor === "iseol" ? "이설" : "구인윤"}: ${lastTurn.body}`);
    }
    if (result.report?.unresolvedRisks.length) {
      lines.push(`남은 위험: ${result.report.unresolvedRisks.slice(0, 3).join(" / ")}`);
    }
    lines.push("최종 결정은 오너 확인 대기입니다.");
    return lines.join("\n").slice(0, 1800);
  };
}
