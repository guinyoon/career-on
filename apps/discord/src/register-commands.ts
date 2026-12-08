import { REST, Routes } from "discord.js";
import { codexCommand } from "./commands/codex.js";
import { contestCommandV2 } from "./commands/contest-v2.js";
import { githubCommand } from "./commands/github.js";
import { modelCommand } from "./commands/model.js";
import { config } from "./config.js";
import { projectCommand } from "./commands/project.js";
import { remoteCommand } from "./commands/remote.js";
import { scrumCommand } from "./commands/scrum.js";
import { recruitCommand } from "./services/team-recruit-discord.js";

const rest = new REST({ version: "10" }).setToken(config.discordToken);
const commands = [
  projectCommand.toJSON(),
  contestCommandV2.toJSON(),
  githubCommand.toJSON(),
  scrumCommand.toJSON(),
  recruitCommand.toJSON(),
  remoteCommand.toJSON(),
  modelCommand.toJSON(),
  codexCommand.toJSON(),
];

await rest.put(
  Routes.applicationCommands(config.discordClientId),
  { body: commands },
);

console.log(`Global slash command 등록 완료: ${commands.length}개`);

if (config.discordGuildId) {
  try {
    await rest.put(
      Routes.applicationGuildCommands(config.discordClientId, config.discordGuildId),
      { body: [] },
    );
    console.log(`기존 Guild slash command 정리 완료: ${config.discordGuildId}`);
  } catch (error) {
    console.warn(`기존 Guild slash command 정리 실패 (${config.discordGuildId})`, error);
  }
}
