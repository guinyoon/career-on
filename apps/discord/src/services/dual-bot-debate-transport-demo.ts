import { EventEmitter } from "node:events";
import { Events, type Client, type Interaction, type Message } from "discord.js";
import type { DebateAgent, DebateRole } from "./dual-bot-debate.js";
import { DualBotDebateApplication } from "./dual-bot-debate-application.js";
import { startDualBotDebateIfEnabled } from "./dual-bot-debate-start-gate.js";

const ownerId = "synthetic-owner";
const botUserIds: Record<DebateRole, string> = { iseol: "synthetic-iseol", guinyoon: "synthetic-guinyoon" };
const sourceMessageId = "synthetic-owner-message";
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

/** Walks the application bundle in-process with memory stores, fake clients, and fixed agents. */
async function main(): Promise<void> {
  const iseolClient = new SyntheticDiscordClient("iseol");
  const guinyoonClient = new SyntheticDiscordClient("guinyoon");
  const clients = { iseol: iseolClient, guinyoon: guinyoonClient } as unknown as Record<DebateRole, Client>;
  const startup = startDualBotDebateIfEnabled(true, () => new DualBotDebateApplication({
    clients,
    botUserIds,
    ownerIds: [ownerId],
    resolveOwner: (discordUserId) => discordUserId === ownerId,
    agents: { iseol: createAgent("iseol"), guinyoon: createAgent("guinyoon") },
    databasePaths: { debate: ":memory:", inbox: ":memory:", publication: ":memory:" },
  }));
  if (startup.status !== "started") throw new Error("synthetic_debate_start_failed");
  const application = startup.application;
  let commandReply = "";

  try {
    const commandHandled = new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("synthetic_command_timed_out")), 3000);
      const interaction = {
        isChatInputCommand: () => true,
        commandName: "debate",
        user: { id: ownerId },
        guildId: "synthetic-guild",
        channelId: "synthetic-channel",
        options: {
          getSubcommand: () => "start",
          getString: (name: string) => ({
            subject: "모바일 업무 진행 화면을 어떻게 구성할까?",
            task_id: "synthetic-demo-task",
            revision: "synthetic-brief-v1",
            first_bot: "iseol",
          }[name]),
        },
        deferReply: async () => undefined,
        fetchReply: async () => ({ id: sourceMessageId }),
        editReply: async (content: string) => {
          commandReply = content;
          clearTimeout(timeout);
          resolve();
          return { id: sourceMessageId };
        },
      } as unknown as Interaction;
      iseolClient.emit(Events.InteractionCreate, interaction);
    });
    await commandHandled;

    const ownerMessage = {
      id: sourceMessageId,
      author: { id: ownerId, bot: false },
      guildId: "synthetic-guild",
      channelId: "synthetic-channel",
      content: `<@${botUserIds.iseol}> 조사 결과를 바탕으로 구인윤 구현 관점 반박과 수정도 이어서 정리해줘.`,
      mentions: { users: { has: (id: string) => id === botUserIds.iseol } },
      reference: null,
    } as unknown as Message;
    iseolClient.emit(Events.MessageCreate, ownerMessage);
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("synthetic_transport_timed_out")), 3000);
      void transportRunComplete.then(() => { clearTimeout(timeout); resolve(); });
    });

    console.log("합성 앱 전달 결과 (네트워크·로그인·실제 AI 호출 없음)");
    console.log(commandReply);
    for (const sent of sentMessages) console.log(`[${sent.role}] ${sent.content}`);
  } finally {
    application.close();
  }
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "synthetic_debate_demo_failed");
  process.exitCode = 1;
});
