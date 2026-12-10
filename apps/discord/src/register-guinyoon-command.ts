import "dotenv/config";
import { REST, Routes } from "discord.js";
import { guinyoonStatusCommand } from "./commands/guinyoon-status.js";
import { gptCommand } from "./commands/gpt.js";
import { codexCommand } from "./commands/codex.js";

const token = process.env.GUINYOON_DISCORD_TOKEN?.trim();
if (!token) throw new Error("GUINYOON_DISCORD_TOKEN is required");

const rest = new REST({ version: "10" }).setToken(token);
const configuredApplicationId = process.env.GUINYOON_DISCORD_CLIENT_ID?.trim();
const applicationId = configuredApplicationId || (await rest.get(Routes.user()) as { id?: string }).id;
if (!applicationId || !/^\d{17,20}$/u.test(applicationId)) throw new Error("Could not determine a valid GUINYOON Discord application ID");
await rest.put(Routes.applicationCommands(applicationId), { body: [guinyoonStatusCommand.toJSON(), gptCommand.toJSON(), codexCommand.toJSON()] });
console.log("구인윤 전용 /guinyoon status, /gpt, /codex 명령 등록 완료");
