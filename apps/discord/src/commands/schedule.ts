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
  .setDescription("지원 등록한 공모전 일정을 달력으로 확인합니다.")
  .setDMPermission(false)
  .addStringOption((option) => option
    .setName("event")
    .setNameLocalizations({ ko: "행사이름" })
    .setDescription("행사 이름을 입력하면 신청 상태와 마감 일정을 찾습니다.")
    .setMaxLength(160));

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
    if (query) {
      const matches = findScheduleEntries(store.list(interaction.guildId), query);
      await interaction.editReply(matches.length
        ? `**${query}** 일정 조회 결과\n\n${matches.map(formatScheduleEntry).join("\n\n")}`
        : `**${query}**은(는) 아직 지원 등록된 일정이 없습니다. 공고 카드의 **지원 등록** 버튼을 누르면 마감이 달력에 추가됩니다.`);
      return;
    }
    const month = seoulMonthKey(new Date());
    await interaction.editReply({ embeds: [scheduleCalendarEmbed(store.list(interaction.guildId), month)], components: scheduleMonthControls(month) });
  } catch {
    await interaction.editReply("일정 화면을 준비하지 못했습니다. 잠시 뒤 다시 시도해 주세요.");
  }
}
