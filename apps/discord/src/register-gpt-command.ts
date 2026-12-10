import { REST, Routes } from "discord.js";
import { gptCommand } from "./commands/gpt.js";
import { config } from "./config.js";

const token = config.discordToken.trim();
if (!token) throw new Error("DISCORD_TOKEN is required");

const rest = new REST({ version: "10" }).setToken(token);
const configuredApplicationId = config.discordClientId.trim();
const applicationId = configuredApplicationId || (await rest.get(Routes.user()) as { id?: string }).id;
if (!applicationId || !/^\d{17,20}$/u.test(applicationId)) throw new Error("Could not determine a valid Discord application ID");

const route = Routes.applicationCommands(applicationId);
const current = await rest.get(route) as Array<{ id?: string; name?: string }>;
const existing = current.find((command) => command.name === gptCommand.name);
if (existing?.id) {
  await rest.patch(Routes.applicationCommand(applicationId, existing.id), { body: gptCommand.toJSON() });
  console.log("기존 글로벌 /gpt 명령만 갱신했습니다.");
} else {
  await rest.post(route, { body: gptCommand.toJSON() });
  console.log("글로벌 /gpt 명령만 추가했습니다.");
}
