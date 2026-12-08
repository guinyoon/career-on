import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  SlashCommandBuilder,
} from "discord.js";
import { z } from "zod";
import { DualBotDebateOwnerController } from "../services/dual-bot-debate-owner-controller.js";
import type { DebateRole, StartDebateInput } from "../services/dual-bot-debate.js";

const decisionValues = ["accept", "revise", "reject"] as const;
const decisionCustomId = /^debate:decision:v1:([^:]{1,36}):([^:]{1,36}):(accept|revise|reject)$/u;

export const debateCommand = new SlashCommandBuilder()
  .setName("debate")
  .setDescription("이설과 구인윤의 토론을 시작하고 결과를 확인합니다")
  .addSubcommand((command) => command.setName("start")
    .setDescription("두 봇의 검토 session을 시작합니다")
    .addStringOption((option) => option.setName("subject").setDescription("토론 주제").setRequired(true).setMaxLength(240))
    .addStringOption((option) => option.setName("task_id").setDescription("공통 작업 ID").setRequired(true).setMaxLength(120))
    .addStringOption((option) => option.setName("revision").setDescription("검토할 기획 버전").setRequired(true).setMaxLength(120))
    .addStringOption((option) => option.setName("first_bot").setDescription("첫 번째로 검토할 봇").setRequired(true)
      .addChoices({ name: "구인윤", value: "guinyoon" }, { name: "이설", value: "iseol" })))
  .addSubcommand((command) => command.setName("result")
    .setDescription("내 토론 결과와 오너 결정 대기를 확인합니다")
    .addStringOption((option) => option.setName("session_id").setDescription("토론 session ID").setRequired(true).setMaxLength(120)));

export interface DebateDiscordAdapterOptions {
  controller: DualBotDebateOwnerController;
  botUserIds: Record<DebateRole, string>;
  resolveOwner: (discordUserId: string) => boolean;
}

/** Command adapter only. The application does not instantiate or register it by default. */
export class DebateDiscordAdapter {
  constructor(private readonly options: DebateDiscordAdapterOptions) {}

  async handleCommand(interaction: ChatInputCommandInteraction): Promise<void> {
    if (interaction.commandName !== "debate") return;
    if (!this.options.resolveOwner(interaction.user.id)) {
      await interaction.reply({ content: "토론 관리는 등록된 오너만 사용할 수 있습니다.", ephemeral: true });
      return;
    }
    const command = interaction.options.getSubcommand();
    if (command === "start") {
      await this.start(interaction);
      return;
    }
    if (command === "result") await this.result(interaction);
  }

  async handleButton(interaction: ButtonInteraction): Promise<boolean> {
    if (!interaction.customId.startsWith("debate:decision:")) return false;
    const parsed = decisionCustomId.exec(interaction.customId);
    if (!parsed) {
      await interaction.reply({ content: "유효하지 않거나 오래된 토론 결정 버튼입니다.", ephemeral: true });
      return true;
    }
    if (!this.options.resolveOwner(interaction.user.id)) {
      await interaction.reply({ content: "토론 결정은 해당 오너만 할 수 있습니다.", ephemeral: true });
      return true;
    }
    try {
      const session = this.options.controller.decide(
        interaction.user.id, parsed[1]!, parsed[2]!, parsed[3]! as typeof decisionValues[number],
      );
      const message = session.status === "active"
        ? "수정 요청을 기록했습니다. 두 봇의 재검토를 기다립니다."
        : `오너 결정 **${decisionLabel(session.decision?.value)}**을 기록했습니다.`;
      await interaction.update({ content: message, components: [] });
    } catch (error) {
      await interaction.reply({ content: `결정을 적용하지 못했어요: ${safeError(error)}`, ephemeral: true });
    }
    return true;
  }

  private async start(interaction: ChatInputCommandInteraction): Promise<void> {
    if (!interaction.guildId || !interaction.channelId) {
      await interaction.reply({ content: "토론은 Discord 서버 채널에서 시작해 주세요.", ephemeral: true });
      return;
    }
    await interaction.deferReply({ ephemeral: false });
    const root = await interaction.fetchReply();
    try {
      const firstActor = interaction.options.getString("first_bot", true) as DebateRole;
      const input: Omit<StartDebateInput, "ownerId" | "botUserIds"> = {
        subject: interaction.options.getString("subject", true),
        taskId: interaction.options.getString("task_id", true),
        sourceRevision: interaction.options.getString("revision", true),
        guildId: interaction.guildId,
        channelId: interaction.channelId,
        sourceMessageId: root.id,
        firstActor,
      };
      const session = this.options.controller.start(interaction.user.id, input);
      await interaction.editReply({
        content: `토론을 시작했어요.\n주제: **${session.subject}**\n작업: \`${session.taskId}\` · 버전: \`${session.sourceRevision}\`\n첫 검토자: **${roleLabel(session.nextActor)}**\nSession: \`${session.id}\`\n\n요청이나 반박을 이어서 보낼 때 이 메시지에 답글로 해당 봇을 멘션해 주세요. 최종 승인은 오너 결정으로만 처리됩니다.`,
        allowedMentions: { parse: [] },
      });
    } catch (error) {
      await interaction.editReply("토론을 시작하지 못했어요. 요청 값과 오너 권한을 확인해 주세요.");
      void safeError(error);
    }
  }

  private async result(interaction: ChatInputCommandInteraction): Promise<void> {
    try {
      const session = this.options.controller.get(interaction.user.id, interaction.options.getString("session_id", true));
      const latest = [...session.turns].reverse().slice(0, 4).reverse()
        .map((turn) => `**${roleLabel(turn.actor)} · ${turn.kind}**\n${turn.body}`).join("\n\n");
      const report = session.report
        ? `\n\n**공동 결론**\n${session.report.conclusion}\n남은 위험: ${session.report.unresolvedRisks.slice(0, 3).join(" / ") || "없음"}`
        : "";
      const content = `토론 ${session.status} · 작업 \`${session.taskId}\` · 버전 \`${session.sourceRevision}\`\n${latest || "아직 기록된 발언이 없습니다."}${report}`.slice(0, 1900);
      const components = session.status === "owner_decision" && session.report
        ? decisionButtons(session.id, session.pendingEventId) : [];
      await interaction.reply({ content, components, ephemeral: true, allowedMentions: { parse: [] } });
    } catch (error) {
      await interaction.reply({ content: `토론 결과를 불러오지 못했어요: ${safeError(error)}`, ephemeral: true });
    }
  }
}

function decisionButtons(sessionId: string, pendingEventId: string): ActionRowBuilder<ButtonBuilder>[] {
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(decisionId(sessionId, pendingEventId, "accept")).setLabel("수용").setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(decisionId(sessionId, pendingEventId, "revise")).setLabel("수정 요청").setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId(decisionId(sessionId, pendingEventId, "reject")).setLabel("거절").setStyle(ButtonStyle.Danger),
  );
  return [row];
}

function decisionId(sessionId: string, eventId: string, decision: typeof decisionValues[number]): string {
  const id = `debate:decision:v1:${sessionId}:${eventId}:${decision}`;
  if (id.length > 100) throw new Error("debate_decision_id_too_long");
  return id;
}

function roleLabel(role: DebateRole): string { return role === "iseol" ? "이설" : "구인윤"; }
function decisionLabel(value?: string): string {
  if (value === "accept") return "수용";
  if (value === "revise") return "수정 요청";
  if (value === "reject") return "거절";
  return "기록";
}
function safeError(error: unknown): string {
  const code = error instanceof Error ? error.message : "debate_request_failed";
  return z.string().regex(/^[a-z0-9_]{1,80}$/u).safeParse(code).success ? code : "debate_request_failed";
}
