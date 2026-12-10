import { SlashCommandBuilder, type ChatInputCommandInteraction } from "discord.js";

export const guinyoonStatusCommand = new SlashCommandBuilder()
  .setName("guinyoon")
  .setDescription("구인윤 봇 상태")
  .addSubcommand((command) => command
    .setName("status")
    .setDescription("구인윤 봇의 연결 상태를 확인합니다"));

export async function handleGuinyoonStatusCommand(interaction: ChatInputCommandInteraction): Promise<void> {
  if (interaction.commandName !== "guinyoon" || interaction.options.getSubcommand() !== "status") return;
  await interaction.reply({
    content: `구인윤 봇 온라인 · ${interaction.client.user?.username ?? "이름 확인 중"}`,
    ephemeral: true,
  });
}
