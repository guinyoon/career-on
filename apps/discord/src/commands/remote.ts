import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChatInputCommandInteraction,
  SlashCommandBuilder,
  type ButtonInteraction,
} from "discord.js";
import { z } from "zod";
import { MobileCommandError, MobileCommandLedger, type CommandPrincipal } from "../services/mobile-command-ledger.js";
import { CommonCommandEntryAdapter } from "../services/mobile-entry-adapters/common-command-entry.js";

export const remoteCommand = new SlashCommandBuilder()
  .setName("remote")
  .setDescription("휴대폰에서 공장과 원격 작업을 관리합니다")
  .addSubcommand((subcommand) => subcommand.setName("request")
    .setDescription("작업 재개·중지 또는 공장 일시정지를 요청합니다")
    .addStringOption((option) => option.setName("action").setDescription("실행할 동작").setRequired(true)
      .addChoices(
        { name: "작업 재개", value: "task.resume" },
        { name: "작업 중지", value: "task.stop" },
        { name: "공장 일시정지", value: "factory.pause" },
      ))
    .addStringOption((option) => option.setName("task_id").setDescription("대상 작업 ID").setRequired(false))
    .addIntegerOption((option) => option.setName("version").setDescription("화면에 표시된 작업 버전").setMinValue(0).setRequired(false)))
  .addSubcommand((subcommand) => subcommand.setName("status")
    .setDescription("원격 명령 진행 상태를 확인합니다")
    .addStringOption((option) => option.setName("command_id").setDescription("명령 ID").setRequired(true)))
  .addSubcommand((subcommand) => subcommand.setName("approvals")
    .setDescription("승인 대기 명령을 다시 불러옵니다"))
  .addSubcommand((subcommand) => subcommand.setName("factory")
    .setDescription("PC 작업자 온라인 상태를 확인합니다")
    .addStringOption((option) => option.setName("worker_id").setDescription("PC 작업자 ID").setRequired(true)));

export interface MobileOpsDiscordAdapterOptions {
  ledger: MobileCommandLedger;
  entryAdapter?: CommonCommandEntryAdapter;
  resolvePrincipal: (discordUserId: string) => CommandPrincipal | undefined;
  now?: () => number;
}

const confirmIdPattern = /^mro:confirm:v1:([A-Za-z0-9._:-]{8,160}):([1-9][0-9]*)$/u;
const confirmIdSchema = z.string().regex(confirmIdPattern);
const statusIdPattern = /^mro:status:v1:([A-Za-z0-9._:-]{8,64}):([1-9][0-9]*)$/u;
const statusIdSchema = z.string().regex(statusIdPattern);

/** Discord entry adapter. Caller owns activation and injects the owner identity mapping. */
export class MobileOpsDiscordAdapter {
  private readonly now: () => number;
  private readonly entryAdapter: CommonCommandEntryAdapter;
  constructor(private readonly options: MobileOpsDiscordAdapterOptions) {
    this.now = options.now ?? Date.now;
    this.entryAdapter = options.entryAdapter ?? new CommonCommandEntryAdapter({ ledger: options.ledger, now: this.now });
  }

  async handleCommand(interaction: ChatInputCommandInteraction): Promise<void> {
    if (interaction.commandName !== "remote") return;
    const principal = this.principalFor(interaction.user.id);
    if (!principal) { await interaction.reply({ content: "이 원격 명령을 사용할 권한이 없습니다.", ephemeral: true }); return; }
    const subcommand = interaction.options.getSubcommand();
    try {
      if (subcommand === "request") {
        const command = interaction.options.getString("action", true);
        const taskId = interaction.options.getString("task_id");
        const version = interaction.options.getInteger("version");
        const payload = command === "factory.pause" ? {} : { taskId, version };
        const queued = await this.entryAdapter.fromDiscord(principal, {
          schemaVersion: 1,
          requestId: interaction.id,
          idempotencyKey: `discord:${interaction.id}`,
          command,
          payload,
          issuedAt: this.now(),
        });
        if (queued.error || !queued.commandId) {
          await interaction.reply({ content: `원격 명령을 등록하지 못했어요: ${queued.error?.code ?? "request_failed"}`, ephemeral: true });
          return;
        }
        if (queued.requiresConfirmation && queued.status === "awaiting_confirmation") {
          const customId = `mro:confirm:v1:${queued.commandId}:${queued.catalogVersion}`;
          const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
            new ButtonBuilder().setCustomId(customId).setLabel("요청 승인").setStyle(ButtonStyle.Danger),
          );
          await interaction.reply({
            content: `명령 **${queued.command}**를 등록했어요. 아래 대상을 확인한 뒤 승인해 주세요.\n${formatTarget({
              ...(typeof taskId === "string" ? { targetId: taskId } : {}),
              ...(typeof version === "number" ? { targetVersion: version } : {}),
            })}\n명령 ID: \`${queued.commandId}\``,
            components: [row], ephemeral: true,
          });
          return;
        }
        await interaction.reply({ content: `읽기 명령을 접수했어요.\n명령 ID: \`${queued.commandId}\``, ephemeral: true });
        return;
      }
      if (subcommand === "status") {
        const commandId = interaction.options.getString("command_id", true);
        const command = this.options.ledger.get(commandId, principal);
        await interaction.reply({ content: command ? formatCommand(command) : "명령을 찾을 수 없습니다.", ephemeral: true });
        return;
      }
      if (subcommand === "approvals") {
        const pending = this.options.ledger.pendingApprovals(principal, 5, this.now());
        if (pending.length === 0) {
          await interaction.reply({ content: "승인 대기 중인 원격 명령이 없습니다.", ephemeral: true });
          return;
        }
        const row = new ActionRowBuilder<ButtonBuilder>();
        const lines = pending.map((command) => {
          row.addComponents(new ButtonBuilder()
            .setCustomId(`mro:confirm:v1:${command.id}:${command.catalogVersion}`)
            .setLabel(command.command.slice(0, 80))
            .setStyle(ButtonStyle.Danger));
          return `• **${command.command}** · ${formatTarget(command)} · 명령 \`${command.id}\``;
        });
        await interaction.reply({ content: `승인 대기 명령\n${lines.join("\n")}`, components: [row], ephemeral: true });
        return;
      }
      if (subcommand === "factory") {
        if (!principal.scopes.includes("factory:read")) throw new MobileCommandError("insufficient_scope");
        const workerId = interaction.options.getString("worker_id", true);
        const status = this.options.ledger.workerStatus(workerId, this.now());
        await interaction.reply({
          content: status.online
            ? `PC **${workerId}** 온라인 · 마지막 신호 ${new Date(status.lastSeenAt!).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" })}`
            : `PC **${workerId}** 오프라인`,
          ephemeral: true,
        });
        return;
      }
      await interaction.reply({ content: "지원하지 않는 원격 명령입니다.", ephemeral: true });
      return;
    } catch (error) {
      const code = error instanceof MobileCommandError ? error.code : "remote_command_failed";
      await interaction.reply({ content: `원격 명령을 처리하지 못했어요: ${code}`, ephemeral: true });
    }
  }

  async handleButton(interaction: ButtonInteraction): Promise<void> {
    if (!interaction.customId.startsWith("mro:")) return;
    if (interaction.customId.startsWith("mro:status:")) {
      const statusParsed = statusIdSchema.safeParse(interaction.customId);
      if (!statusParsed.success) { await interaction.reply({ content: "유효하지 않은 결과 확인 버튼입니다.", ephemeral: true }); return; }
      const statusMatch = statusParsed.data.match(statusIdPattern)!;
      const statusPrincipal = this.principalFor(interaction.user.id);
      if (!statusPrincipal) { await interaction.reply({ content: "이 결과를 확인할 권한이 없습니다.", ephemeral: true }); return; }
      const command = this.options.ledger.get(statusMatch[1]!, statusPrincipal);
      if (!command || command.catalogVersion !== Number(statusMatch[2])) {
        await interaction.reply({ content: "명령이 없거나 카탈로그 버전이 바뀌었습니다. 최신 상태를 다시 조회해 주세요.", ephemeral: true });
        return;
      }
      await interaction.update({ content: formatCommand(command), components: [statusRow(command.id, command.catalogVersion)] });
      return;
    }
    const parsed = confirmIdSchema.safeParse(interaction.customId);
    if (!parsed.success) { await interaction.reply({ content: "유효하지 않은 승인 버튼입니다.", ephemeral: true }); return; }
    const match = parsed.data.match(confirmIdPattern)!;
    const principal = this.principalFor(interaction.user.id);
    if (!principal) { await interaction.reply({ content: "이 승인 버튼을 사용할 권한이 없습니다.", ephemeral: true }); return; }
    try {
      const command = this.options.ledger.confirm(match[1]!, principal, Number(match[2]), this.now());
      await interaction.update({
        content: `✅ ${command.command} 명령을 PC 배차 대기열에 넣었습니다.\n${formatTarget(command)}\n명령 ID: \`${command.id}\``,
        components: [statusRow(command.id, command.catalogVersion)],
      });
    } catch (error) {
      const code = error instanceof MobileCommandError ? error.code : "confirmation_failed";
      await interaction.reply({ content: `승인할 수 없습니다: ${code}`, ephemeral: true });
    }
  }

  private principalFor(discordUserId: string): CommandPrincipal | undefined {
    const principal = this.options.resolvePrincipal(discordUserId);
    return principal?.source === "discord" ? principal : undefined;
  }
}

function formatCommand(command: ReturnType<MobileCommandLedger["submit"]>): string {
  const result = command.result === undefined ? "" : `\n결과: \`${JSON.stringify(command.result).slice(0, 900)}\``;
  const failure = command.errorCode ? `\n오류: ${command.errorCode}` : "";
  return `명령 **${command.command}** · 상태 **${command.status}**\n${formatTarget(command)}\n명령 ID: \`${command.id}\`${failure}${result}`;
}

function formatTarget(target: { targetId?: string; targetVersion?: number }): string {
  if (target.targetId && target.targetVersion !== undefined) {
    return `대상 작업 \`${escapeInlineCode(target.targetId)}\` · 대상 버전: ${target.targetVersion}`;
  }
  return "대상 공장 전체";
}

function escapeInlineCode(value: string): string {
  return value.replace(/[\\`*_{}\[\]()#+\-.!|<>]/gu, "\\$&");
}

function statusRow(commandId: string, catalogVersion: number): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`mro:status:v1:${commandId}:${catalogVersion}`)
      .setLabel("결과 확인")
      .setStyle(ButtonStyle.Secondary),
  );
}
