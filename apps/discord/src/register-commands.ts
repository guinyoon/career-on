import { REST, Routes } from "discord.js";
import { codexCommand } from "./commands/codex.js";
import { contestCommandV2 } from "./commands/contest-v2.js";
import { contestListCommand } from "./commands/contest-list.js";
import { debateCommand } from "./commands/debate.js";
import { githubCommand } from "./commands/github.js";
import { gptCommand } from "./commands/gpt.js";
import { guinyoonStatusCommand } from "./commands/guinyoon-status.js";
import { modelCommand } from "./commands/model.js";
import { config } from "./config.js";
import { projectCommand } from "./commands/project.js";
import { remoteCommand } from "./commands/remote.js";
import { scrumCommand } from "./commands/scrum.js";
import { scheduleCommand } from "./commands/schedule.js";
import { recruitCommand } from "./services/team-recruit-discord.js";
import { buildDualBotCommandRegistrationPlan } from "./services/dual-bot-command-registration.js";

const standardCommands = [
  projectCommand.toJSON(),
  contestCommandV2.toJSON(),
  contestListCommand.toJSON(),
  githubCommand.toJSON(),
  scrumCommand.toJSON(),
  scheduleCommand.toJSON(),
  recruitCommand.toJSON(),
  remoteCommand.toJSON(),
  gptCommand.toJSON(),
  modelCommand.toJSON(),
  codexCommand.toJSON(),
];
const registrations = buildDualBotCommandRegistrationPlan({
  enabled: config.dualBotDebateCommandsEnabled,
  iseol: { token: config.discordToken, applicationId: config.discordClientId },
  ...(config.dualBotDebateCommandsEnabled ? {
    guinyoon: { token: config.guinyoonDiscordToken, applicationId: config.guinyoonDiscordClientId },
  } : {}),
  standardCommands,
  guinyoonCommands: [guinyoonStatusCommand.toJSON(), gptCommand.toJSON(), codexCommand.toJSON()],
  debateCommand: debateCommand.toJSON(),
});

for (const registration of registrations) {
  const rest = new REST({ version: "10" }).setToken(registration.token);
  await rest.put(Routes.applicationCommands(registration.applicationId), { body: registration.commands });

  console.log(`${registration.role} global slash command 등록 완료: ${registration.commands.length}개`);

  if (registration.role === "iseol" && config.discordGuildId) {
    try {
      await rest.put(
        Routes.applicationGuildCommands(registration.applicationId, config.discordGuildId),
        { body: [] },
      );
      console.log(`기존 Guild slash command 정리 완료: ${config.discordGuildId}`);
    } catch (error) {
      console.warn(`기존 Guild slash command 정리 실패 (${config.discordGuildId})`, error);
    }
  }
}
