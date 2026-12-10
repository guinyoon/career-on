import "dotenv/config";
import { REST, Routes } from "discord.js";
import { guinyoonStatusCommand } from "./commands/guinyoon-status.js";
import { gptCommand } from "./commands/gpt.js";
import { codexCommand } from "./commands/codex.js";
import { debateCommand } from "./commands/debate.js";

const token = process.env.GUINYOON_DISCORD_TOKEN?.trim();
if (!token) throw new Error("GUINYOON_DISCORD_TOKEN is required");

const rest = new REST({ version: "10" }).setToken(token);
const configuredApplicationId = process.env.GUINYOON_DISCORD_CLIENT_ID?.trim();
const applicationId = configuredApplicationId || (await rest.get(Routes.user()) as { id?: string }).id;
if (!applicationId || !/^\d{17,20}$/u.test(applicationId)) throw new Error("Could not determine a valid GUINYOON Discord application ID");
const existing = await rest.get(Routes.applicationCommands(applicationId)) as Array<{ name?: string }>;
const includeDebate = process.env.DUAL_BOT_DEBATE_COMMANDS_ENABLED?.trim() === "true" || existing.some((command) => command.name === debateCommand.name);
const commands = [guinyoonStatusCommand.toJSON(), gptCommand.toJSON(), codexCommand.toJSON(), ...(includeDebate ? [debateCommand.toJSON()] : [])];
await rest.put(Routes.applicationCommands(applicationId), { body: commands });
console.log(`구인윤 전용 /guinyoon status, /gpt, /codex${includeDebate ? ", /debate" : ""} 명령 등록 완료`);
