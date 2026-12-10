import "dotenv/config";
import { REST, Routes } from "discord.js";
import { guinyoonStatusCommand } from "./commands/guinyoon-status.js";

const token = process.env.GUINYOON_DISCORD_TOKEN?.trim();
const applicationId = process.env.GUINYOON_DISCORD_CLIENT_ID?.trim();
if (!token || !applicationId || !/^\d{17,20}$/u.test(applicationId)) {
  throw new Error("GUINYOON_DISCORD_TOKEN and a valid GUINYOON_DISCORD_CLIENT_ID are required");
}

const rest = new REST({ version: "10" }).setToken(token);
await rest.put(Routes.applicationCommands(applicationId), { body: [guinyoonStatusCommand.toJSON()] });
console.log("구인윤 전용 /guinyoon status 명령 등록 완료");
