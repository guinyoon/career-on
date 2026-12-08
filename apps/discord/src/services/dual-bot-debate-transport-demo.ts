import { EventEmitter } from "node:events";
import { Events, type Client, type Message } from "discord.js";
import {
  DualBotDebate,
  DualBotDebateRunner,
  SQLiteDebateStore,
  type DebateAgent,
  type DebateRole,
} from "./dual-bot-debate.js";
import { SQLiteDebatePublicationOutbox, DualBotDebatePublicationDispatcher } from "./dual-bot-debate-publication-outbox.js";
import { SQLiteMentionInboxStore } from "./dual-bot-debate-mention-inbox.js";
import { createDebateRunnerMentionProcessor, createDualBotDebateRuntime } from "./dual-bot-debate-runtime.js";

const botUserIds: Record<DebateRole, string> = { iseol: "synthetic-iseol", guinyoon: "synthetic-guinyoon" };
const sentMessages: Array<{ role: DebateRole; content: string }> = [];
let completeTransportRun: (() => void) | undefined;
const transportRunComplete = new Promise<void>((resolve) => { completeTransportRun = resolve; });

class SyntheticDiscordClient extends EventEmitter {
  constructor(readonly role: DebateRole) { super(); }

  readonly channels = {
    fetch: async () => ({
      isTextBased: () => true,
      send: async (message: { content: string }) => {
        sentMessages.push({ role: this.role, content: message.content });
        if (sentMessages.length === 5) completeTransportRun?.();
        return { id: `synthetic-message-${sentMessages.length}` };
      },
    }),
  };
}

function createAgent(role: DebateRole): DebateAgent {
  return {
    role,
    discordUserId: botUserIds[role],
    route: { provider: "synthetic", model: "fixed-script", accountRef: `synthetic-${role}` },
    async generate(context) {
      const label = role === "iseol" ? "이설 조사 관점" : "구인윤 구현 관점";
      const text = context.expectedKind === "proposal" ? `${label}: 핵심 사용자 흐름부터 작은 범위로 시작합니다.`
        : context.expectedKind === "challenge" ? `${label}: 근거 수집 전에 범위를 고정하면 누락 위험이 있습니다.`
          : context.expectedKind === "revision" ? `${label}: 수집은 유지하고 첫 배포 범위만 줄이겠습니다.`
            : `${label}: 수정안은 원래 근거를 보존하면서 구현 범위를 줄였습니다.`;
      return { kind: context.expectedKind, body: text, evidence: [] };
    },
  };
}

/** In-process transport walkthrough. It uses fixed agents and never opens a socket or logs in. */
async function main(): Promise<void> {
  const iseolClient = new SyntheticDiscordClient("iseol");
  const guinyoonClient = new SyntheticDiscordClient("guinyoon");
  const clients = { iseol: iseolClient, guinyoon: guinyoonClient } as unknown as Record<DebateRole, Client>;
  const debateStore = new SQLiteDebateStore(":memory:");
  const inboxStore = new SQLiteMentionInboxStore(":memory:");
  const outbox = new SQLiteDebatePublicationOutbox(":memory:");
  const debate = new DualBotDebate(debateStore);
  const runner = new DualBotDebateRunner(debateStore, debate, { iseol: createAgent("iseol"), guinyoon: createAgent("guinyoon") });
  const dispatcher = new DualBotDebatePublicationDispatcher(outbox, debateStore, clients);
  const processMention = createDebateRunnerMentionProcessor(runner, {
    onTurn: (session, turn) => { outbox.enqueue(session, turn); },
  });
  const runtime = createDualBotDebateRuntime({
    clients,
    botUserIds,
    debateStore,
    inboxStore,
    process: async (session, event) => {
      const summary = await processMention(session, event);
      for (let attempt = 0; attempt < 40; attempt += 1) {
        if ((await dispatcher.deliverNext("synthetic-demo")).status === "empty") break;
      }
      return summary;
    },
  });

  const session = debate.start({
    subject: "모바일 업무 진행 화면을 어떻게 구성할까?",
    taskId: "synthetic-demo-task",
    ownerId: "synthetic-owner",
    botUserIds,
    guildId: "synthetic-guild",
    channelId: "synthetic-channel",
    sourceMessageId: "synthetic-owner-message",
    sourceRevision: "synthetic-brief-v1",
    maxRounds: 2,
  });

  try {
    runtime.start();
    const ownerMessage = {
      id: session.sourceMessageId,
      author: { id: session.ownerId, bot: false },
      guildId: session.guildId,
      channelId: session.channelId,
      content: `<@${botUserIds.iseol}> 먼저 조사하고, <@${botUserIds.guinyoon}> 반박과 구현안을 정리해줘.`,
      mentions: { users: { has: (id: string) => id === botUserIds.iseol } },
      reference: null,
    } as unknown as Message;
    iseolClient.emit(Events.MessageCreate, ownerMessage);
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("synthetic_transport_timed_out")), 3000);
      void transportRunComplete.then(() => { clearTimeout(timeout); resolve(); });
    });

    console.log("합성 Discord 전달 결과 (네트워크·로그인·실제 AI 호출 없음)");
    for (const sent of sentMessages) console.log(`[${sent.role}] ${sent.content}`);
    console.log(`세션 상태: ${debateStore.get(session.id)?.status ?? "missing"}`);
  } finally {
    runtime.stop();
    inboxStore.close();
    outbox.close();
    debateStore.close();
  }
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "synthetic_debate_demo_failed");
  process.exitCode = 1;
});
