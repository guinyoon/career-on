import { ChatInputCommandInteraction, SlashCommandBuilder } from "discord.js";
import { findContestFeed } from "../services/contest-feed.js";
import { formatContestList } from "../services/contest-list.js";
import { listContestVotesForChannel } from "../services/contest-votes.js";

export const contestListCommand = new SlashCommandBuilder()
  .setName("목록")
  .setDescription("마감이 가까운 공모전을 한 줄씩 확인합니다.");

export async function handleContestListCommand(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!interaction.inGuild() || !interaction.guild) {
    await interaction.reply({ content: "서버 안에서만 사용할 수 있습니다.", ephemeral: true });
    return;
  }

  await interaction.deferReply();
  try {
    const feed = await findContestFeed(interaction.guild.id);
    if (!feed) {
      await interaction.editReply({ content: "공모전 수집 공간이 아직 없어요. 먼저 `/contest setup`을 실행해 주세요." });
      return;
    }
    const lines = formatContestList(await listContestVotesForChannel(interaction.guild.id, feed.channelId));
    if (lines.length === 0) {
      await interaction.editReply({ content: "마감 전인 저장된 공모전이 없어요." });
      return;
    }

    const chunks: string[] = [];
    let chunk = "**공모전 목록 · 마감 임박 순**\n";
    for (const line of lines) {
      if (chunk.length + line.length + 1 > 1_850) {
        chunks.push(chunk);
        chunk = "";
      }
      chunk += `${chunk ? "\n" : ""}${line}`;
    }
    if (chunk) chunks.push(chunk);
    await interaction.editReply({ content: chunks[0]!, allowedMentions: { parse: [] } });
    for (const next of chunks.slice(1)) {
      await interaction.followUp({ content: next, allowedMentions: { parse: [] } });
    }
  } catch {
    await interaction.editReply({ content: "저장된 공모전 목록을 읽지 못했어요. 잠시 후 다시 시도해 주세요." });
  }
}
