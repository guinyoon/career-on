import { ChatInputCommandInteraction, SlashCommandBuilder } from "discord.js";
import { SQLiteContestScheduleStore } from "../services/contest-schedule-store.js";
import {
  ensureSharedScheduleChannel,
  findScheduleEntries,
  formatScheduleEntry,
  refreshSharedSchedulePanel,
  scheduleCalendarEmbed,
  scheduleMonthControls,
  seoulMonthKey,
} from "../services/contest-schedule-discord.js";

export const scheduleCommand = new SlashCommandBuilder()
  .setName("schedule")
  .setNameLocalizations({ ko: "일정" })
  .setDescription("내 공모전 일정을 확인하고 심사 결과·접수 증빙을 기록합니다.")
  .setDMPermission(false)
  .addStringOption((option) => option
    .setName("event")
    .setNameLocalizations({ ko: "행사이름" })
    .setDescription("행사 이름을 입력하면 신청 상태와 마감 일정을 찾습니다.")
    .setMaxLength(160))
  .addStringOption((option) => option
    .setName("result_status")
    .setNameLocalizations({ ko: "결과" })
    .setDescription("내가 등록한 공모전의 심사 결과를 기록합니다. 최종 결과에는 공개 근거 링크가 필요합니다.")
    .addChoices(
      { name: "결과 대기", value: "waiting" },
      { name: "수상", value: "awarded" },
      { name: "미선정", value: "not_selected" },
    ))
  .addStringOption((option) => option
    .setName("evidence_url")
    .setNameLocalizations({ ko: "근거링크" })
    .setDescription("수상/미선정 결과의 공식 공개 URL (개인별 비공개 기록)")
    .setMaxLength(2048))
  .addStringOption((option) => option
    .setName("submission_receipt_url")
    .setNameLocalizations({ ko: "접수증빙" })
    .setDescription("접수 확인 링크 (개인별 저장; 링크와 실제 접수 여부는 확인하지 않음)")
    .setMaxLength(2048));

export async function handleScheduleCommand(
  interaction: ChatInputCommandInteraction,
  store: SQLiteContestScheduleStore,
): Promise<void> {
  if (!interaction.inGuild() || !interaction.guild) {
    await interaction.reply({ content: "Discord 서버 안에서 사용할 수 있습니다.", ephemeral: true });
    return;
  }
  await interaction.deferReply({ ephemeral: true });
  try {
    const channel = await ensureSharedScheduleChannel(interaction.guild);
    await refreshSharedSchedulePanel(channel, store);
    const query = interaction.options.getString("event")?.trim();
    const resultStatus = interaction.options.getString("result_status") as "waiting" | "awarded" | "not_selected" | null;
    const evidenceUrl = interaction.options.getString("evidence_url")?.trim();
    const submissionReceiptUrl = interaction.options.getString("submission_receipt_url")?.trim();
    if (resultStatus || evidenceUrl || submissionReceiptUrl) {
      if (!query) {
        await interaction.editReply("결과 또는 접수 증빙을 기록할 때는 행사 이름도 입력해 주세요.");
        return;
      }
      if (submissionReceiptUrl) {
        if (resultStatus || evidenceUrl) {
          await interaction.editReply("접수 증빙과 심사 결과는 한 번에 하나씩 기록해 주세요.");
          return;
        }
        const matches = findScheduleEntries(store.list(interaction.guildId, interaction.user.id), query);
        if (matches.length !== 1) {
          await interaction.editReply(matches.length
            ? `**${query}**와 일치하는 내 일정이 여러 개예요. 더 구체적인 행사 이름으로 다시 찾아주세요.`
            : `**${query}** 이름의 내 지원 등록 일정이 없어요. 접수 후 일정 등록을 먼저 해주세요.`);
          return;
        }
        try {
          const updated = store.setSubmissionReceipt({ guildId: interaction.guildId, contestId: matches[0]!.contestId,
            ownerId: interaction.user.id, receiptUrl: submissionReceiptUrl });
          await interaction.editReply(`접수 증빙 링크를 내 기록에 저장했어요. 링크의 유효성이나 실제 접수 여부는 확인하지 않았어요.\n\n${formatScheduleEntry(updated)}`);
        } catch (error) {
          const reason = error instanceof Error ? error.message : "invalid_receipt_url";
          await interaction.editReply(reason === "invalid_receipt_url"
            ? "접수 증빙은 자격정보가 포함되지 않은 HTTPS 공개 링크만 기록할 수 있어요."
            : "접수 증빙 링크를 저장하지 못했어요. 입력한 행사와 링크를 확인해 주세요.");
        }
        return;
      }
      if (!resultStatus) {
        await interaction.editReply("결과 근거 링크를 저장하려면 결과 상태도 함께 선택해 주세요.");
        return;
      }
      const matches = findScheduleEntries(store.list(interaction.guildId, interaction.user.id), query);
      if (matches.length !== 1) {
        await interaction.editReply(matches.length
          ? `**${query}**와 일치하는 내 일정이 여러 개예요. 더 구체적인 행사 이름으로 다시 찾아주세요.`
          : `**${query}** 이름의 내 지원 등록 일정이 없어요. 접수 후 일정 등록을 먼저 해주세요.`);
        return;
      }
      try {
        const updated = store.setOutcome({ guildId: interaction.guildId, contestId: matches[0]!.contestId,
          ownerId: interaction.user.id, status: resultStatus, ...(evidenceUrl ? { evidenceUrl } : {}) });
        await interaction.editReply(`내가 기록한 결과를 저장했어요. 공식 결과를 독립적으로 확인한 것은 아니에요.\n\n${formatScheduleEntry(updated)}`);
      } catch (error) {
        const reason = error instanceof Error ? error.message : "invalid_result";
        await interaction.editReply(reason === "evidence_required"
          ? "수상 또는 미선정으로 기록하려면 공개된 공식 결과 링크가 필요해요."
          : reason === "invalid_evidence_url"
            ? "근거 링크는 HTTPS 공개 URL이어야 해요."
            : "결과를 저장하지 못했어요. 입력한 행사와 근거 링크를 확인해 주세요.");
      }
      return;
    }
    if (query) {
      const matches = findScheduleEntries(store.list(interaction.guildId, interaction.user.id), query);
      await interaction.editReply(matches.length
        ? `**${query}** 일정 조회 결과\n\n${matches.map(formatScheduleEntry).join("\n\n")}`
        : `**${query}**은(는) 내 지원 등록 일정에서 찾지 못했어요. 지원 후 일정 등록을 눌러 주세요.`);
      return;
    }
    const month = seoulMonthKey(new Date());
    await interaction.editReply({ embeds: [scheduleCalendarEmbed(store.list(interaction.guildId), month)], components: scheduleMonthControls(month) });
  } catch {
    await interaction.editReply("일정 화면을 준비하지 못했습니다. 잠시 뒤 다시 시도해 주세요.");
  }
}
