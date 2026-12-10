import "dotenv/config";
import { Client, Events, GatewayIntentBits } from "discord.js";
import { handleGuinyoonStatusCommand } from "./commands/guinyoon-status.js";

const token = process.env.GUINYOON_DISCORD_TOKEN?.trim();
if (!token) throw new Error("GUINYOON_DISCORD_TOKEN is required");

const client = new Client({ intents: [GatewayIntentBits.Guilds] });
client.once(Events.ClientReady, (readyClient) => {
  console.log(`구인윤 봇 로그인 완료 · ${readyClient.user.tag} · 연결 서버 ${readyClient.guilds.cache.size}개`);
});
client.on(Events.InteractionCreate, async (interaction) => {
  if (!interaction.isChatInputCommand()) return;
  try {
    await handleGuinyoonStatusCommand(interaction);
  } catch {
    if (!interaction.replied && !interaction.deferred) {
      await interaction.reply({ content: "명령 처리 중 오류가 발생했습니다.", ephemeral: true }).catch(() => undefined);
    }
  }
});

await client.login(token);
