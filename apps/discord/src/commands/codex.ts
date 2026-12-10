import { ChatInputCommandInteraction, PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import { CodexJobError, type CodexJobCommandAdapter } from "../services/codex-executor/domain.js";

export const codexCommand = new SlashCommandBuilder()
  .setName("codex")
  .setDescription("일반 대화와 분리된 Codex 개발 작업을 등록·조회·취소합니다")
  .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
  .addSubcommand((subcommand) => subcommand.setName("request")
    .setDescription("허용된 workspace에서 개발 작업을 요청합니다")
    .addStringOption((option) => option.setName("workspace").setDescription("사전 허용된 workspace ID").setRequired(true).setMaxLength(120))
    .addStringOption((option) => option.setName("action").setDescription("개발 작업 유형").setRequired(true)
      .addChoices(
        { name: "검토", value: "review" },
        { name: "구현", value: "implement" },
        { name: "테스트", value: "test" },
      ))
    .addStringOption((option) => option.setName("task").setDescription("작업 설명").setRequired(true).setMaxLength(6000)))
  .addSubcommand((subcommand) => subcommand.setName("status")
    .setDescription("내 Codex 작업 상태와 제한된 로그를 봅니다")
    .addStringOption((option) => option.setName("job_id").setDescription("Codex 작업 ID").setRequired(true).setMaxLength(120)))
  .addSubcommand((subcommand) => subcommand.setName("cancel")
    .setDescription("내 Codex 작업을 취소합니다")
    .addStringOption((option) => option.setName("job_id").setDescription("Codex 작업 ID").setRequired(true).setMaxLength(120)));

export interface CodexDiscordAdapterOptions {
  jobs?: CodexJobCommandAdapter;
  onQueued?: (jobId: string) => void;
  makeRequestId?: (interaction: ChatInputCommandInteraction) => string;
}

/** Discord UX for the scoped job ledger; execution is owned by an explicitly configured host worker. */
export class CodexDiscordAdapter {
  constructor(private readonly options: CodexDiscordAdapterOptions = {}) {}

  async handle(interaction: ChatInputCommandInteraction): Promise<void> {
    if (interaction.commandName !== "codex") return;
    const jobs = this.options.jobs;
    if (!jobs) {
      await interaction.reply({ content: "Codex 개발 작업 연결은 아직 비활성입니다. 기본 GPT 설정이나 계정은 변경되지 않았습니다.", ephemeral: true });
      return;
    }
    try {
      const subcommand = interaction.options.getSubcommand();
      if (subcommand === "request") {
        const result = jobs.submit({
          userId: interaction.user.id,
          requestId: this.options.makeRequestId?.(interaction) ?? interaction.id,
          workspaceId: interaction.options.getString("workspace", true),
          action: interaction.options.getString("action", true) as "review" | "implement" | "test",
          task: interaction.options.getString("task", true),
        });
        if (!result.duplicate && result.job.status === "queued") this.options.onQueued?.(result.job.id);
        await interaction.reply({
          content: clipDiscordText(`${result.duplicate ? "기존" : "새"} Codex 개발 작업을 대기열에 등록했습니다.\n작업 ID: \`${result.job.id}\`\n상태: ${result.job.status}\n진행 결과는 /codex status에서 확인하세요.`),
          allowedMentions: { parse: [] },
          ephemeral: true,
        });
        return;
      }
      const jobId = interaction.options.getString("job_id", true);
      const job = subcommand === "status"
        ? jobs.get({ userId: interaction.user.id, jobId })
        : subcommand === "cancel" ? jobs.cancel({ userId: interaction.user.id, jobId }) : undefined;
      if (!job) throw new CodexJobError("job_not_found");
      const logs = job.logs.slice(-5).map((entry) => `• ${entry.level}: ${entry.text}`).join("\n");
      const summary = job.result && typeof job.result === "object" && "summary" in job.result
        && typeof job.result.summary === "string" ? job.result.summary : "";
      await interaction.reply({
        content: clipDiscordText(`Codex 작업 **${job.status}** · ${job.action}\n작업 ID: \`${job.id}\`${job.errorCode ? `\n오류: ${job.errorCode}` : ""}${summary ? `\n\n결과\n${summary}` : ""}${logs ? `\n\n로그\n${logs}` : ""}`),
        allowedMentions: { parse: [] },
        ephemeral: subcommand !== "status",
      });
    } catch (error) {
      const code = error instanceof CodexJobError ? error.code : "codex_job_failed";
      await interaction.reply({ content: `Codex 작업 요청을 처리하지 못했습니다: ${code}`, ephemeral: true });
    }
  }
}

function clipDiscordText(value: string, maxLength = 1850): string {
  if (value.length <= maxLength) return value;
  let clipped = value.slice(0, maxLength - 1);
  const last = clipped.charCodeAt(clipped.length - 1);
  if (last >= 0xd800 && last <= 0xdbff) clipped = clipped.slice(0, -1);
  return `${clipped}…`;
}
