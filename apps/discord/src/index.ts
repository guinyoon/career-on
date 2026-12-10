import "./services/fetch-fallback.js";
import {
  Client,
  Events,
  GatewayIntentBits,
  PermissionFlagsBits,
} from "discord.js";
import { handleContestCommandV2 } from "./commands/contest-v2.js";
import { handleContestVoteButton } from "./commands/contest.js";
import { handleGitHubCommand } from "./commands/github.js";
import { handleJobCommand } from "./commands/job.js";
import { ModelDiscordAdapter } from "./commands/model.js";
import { CodexDiscordAdapter } from "./commands/codex.js";
import { config } from "./config.js";
import { handleProjectAutocomplete, handleProjectCommand, handleProjectDeleteButton } from "./commands/project.js";
import { handleScrumAutocomplete, handleScrumCommand } from "./commands/scrum.js";
import { commandHelpEmbed } from "./services/command-help.js";
import { handleCalendarButton, handleCalendarModal, handleCalendarSelect } from "./services/calendar/calendar-discord.js";
import { initializeGoogleTokenStorage } from "./services/calendar/google-token-store.js";
import { startContestAudienceFeedPolling } from "./services/contest-audience-feed.js";
import { startContestFeedPolling } from "./services/contest-feed.js";
import { ensureContestPrepAnnouncementChannels } from "./services/contest-prep-announcement.js";
import { startDailyScrumReminderScheduler } from "./services/daily-scrum.js";
import { handleProjectScrumButton, handleProjectScrumModal, handleProjectScrumSelect } from "./services/daily-scrum-discord.js";
import { resetGuildState } from "./services/guild-reset.js";
import {
  handleGitHubConnectButton,
  handleGitHubConnectModal,
  handleGitHubConnectScopedModal,
  handleGitHubConnectSelect,
  handleLegacyProjectJoinButton,
  handleProjectGitHubButton,
} from "./services/github-account-discord.js";
import { startGitHubCommitFeedPolling } from "./services/github-commit-feed.js";
import { startJobFeedPolling } from "./services/job-feed.js";
import { ensureProjectDiscussionChannels } from "./services/project-discussion.js";
import { handleProjectAdminButton } from "./services/project-experience/project-admin-runtime.js";
import { handleProjectConnectButton } from "./services/project-experience/project-connect-runtime.js";
import {
  handleProjectCreateButton,
  handleProjectCreateModal,
  handleProjectCreateSelect,
} from "./services/project-experience/project-create-flow.js";
import { handleProjectHubButton } from "./services/project-experience/project-hub.js";
import { ensureAllProjectExperiences } from "./services/project-experience/project-migration.js";
import { handleProjectSetupModal } from "./services/project-experience/project-setup.js";
import {
  handleProjectSettingsButton,
  handleProjectSettingsModal,
} from "./services/project-experience/project-settings.js";
import { handleProjectTaskButton, handleProjectTaskModal, handleProjectTaskSelect } from "./services/project-task-discord.js";
import {
  handleRecruitButton,
  handleRecruitCommand,
  handleRecruitModal,
  handleRecruitSelect,
  startTeamRecruitScheduler,
} from "./services/team-recruit-discord.js";
import { startWebhookServer } from "./services/webhook-server.js";
import { createMobileOpsRuntime } from "./services/mobile-ops-runtime.js";
import { InHouseModelRequestRouter } from "./services/model-selection.js";
import { DualBotDebateApplication } from "./services/dual-bot-debate-application.js";
import { createModelRoutedDebateAgents } from "./services/dual-bot-debate-model-adapter.js";
import { startDualBotDebateHostIfEnabled } from "./services/dual-bot-debate-host.js";

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
  ],
});
const mobileOps = createMobileOpsRuntime();
const debateModelRoutes = {
  iseol: { accountRef: "iseol-gpt-default", modelId: "gpt-default" },
  guinyoon: { accountRef: "guinyoon-gpt-default", modelId: "gpt-default" },
};
// The host application's GPT program is the sole default. Provider adapters are
// deliberately not activated here; connect them only through their own approved runtime.
const modelRouter = new InHouseModelRequestRouter({
  botAccounts: debateModelRoutes,
  gpt: async () => { throw new Error("in_house_gpt_program_adapter_not_connected"); },
});
const modelOwnerIds = new Set(config.modelOwnerDiscordIds.split(",").map((value) => value.trim()).filter((value) => /^\d{17,20}$/u.test(value)));
const modelAdapter = new ModelDiscordAdapter({
  router: modelRouter,
  resolvePrincipal: (userId) => modelOwnerIds.has(userId),
  resolveBot: (interaction) => interaction.applicationId === config.discordClientId ? "iseol"
    : config.guinyoonDiscordClientId && interaction.applicationId === config.guinyoonDiscordClientId ? "guinyoon" : undefined,
});
const codexAdapter = new CodexDiscordAdapter();

client.once(Events.ClientReady, async (readyClient) => {
  console.log(`${readyClient.user.tag} 로그인 완료 · 연결 서버 ${readyClient.guilds.cache.size}개`);
  startWebhookServer(client, mobileOps?.apiOptions);
  startContestFeedPolling(client);
  startContestAudienceFeedPolling(client);
  startJobFeedPolling(client);
  startGitHubCommitFeedPolling(client);

  await ensureProjectDiscussionChannels(client);
  await ensureAllProjectExperiences(client);
  await ensureContestPrepAnnouncementChannels(client);
  startDailyScrumReminderScheduler(client);
  startTeamRecruitScheduler(client);
});

client.on(Events.GuildCreate, (guild) => {
  console.log(`Discord 서버 연결: ${guild.name} (${guild.id}) · 총 ${client.guilds.cache.size}개`);
});

client.on(Events.GuildDelete, (guild) => {
  console.log(`Discord 서버 연결 해제: ${guild.name} (${guild.id}) · 총 ${client.guilds.cache.size}개`);
});

client.on(Events.MessageCreate, async (message) => {
  if (message.author.bot || !message.inGuild()) return;

  const content = message.content.trim();
  if (content === "!관리자권한초기화") {
    if (!message.member?.permissions.has(PermissionFlagsBits.Administrator)) {
      await message.reply({
        content: "❌ 서버 관리자만 사용할 수 있습니다.",
        allowedMentions: { repliedUser: false },
      });
      return;
    }

    await message.reply({
      content: "⚠️ 이설이 생성한 서버 공간과 저장 데이터를 초기화합니다. 완료 결과는 이 채널 또는 DM으로 알려드립니다.",
      allowedMentions: { repliedUser: false },
    });

    try {
      const summary = await resetGuildState(message.guild);
      const warningText = summary.warnings.length > 0
        ? `\n⚠️ 일부 정리 실패: **${summary.warnings.length}건** (서버 로그 확인)`
        : "";
      const report =
        `✅ **${message.guild.name}** 이설 초기화 완료\n` +
        `삭제한 Discord 채널/카테고리: **${summary.deletedChannels}개**\n` +
        `초기화한 저장 데이터: **${summary.clearedRecords}건**\n` +
        `삭제한 GitHub webhook: **${summary.removedExternalHooks}개**${warningText}`;

      console.log(`관리자 서버 초기화 완료 (${message.guild.id})`, summary);
      await message.channel.send(report).catch(async () => {
        await message.author.send(report).catch(() => undefined);
      });
    } catch (error) {
      console.error(`관리자 서버 초기화 실패 (${message.guild.id})`, error);
      const detail = error instanceof Error ? error.message : "알 수 없는 오류";
      await message.author.send(`❌ 서버 초기화에 실패했습니다.\n\`${detail}\``).catch(() => undefined);
    }
    return;
  }

  if (content !== "!명령어") return;

  await message.reply({
    embeds: [commandHelpEmbed()],
    allowedMentions: { repliedUser: false },
  });
});

client.on(Events.InteractionCreate, async (interaction) => {
  try {
    if (interaction.isAutocomplete()) {
      if (interaction.commandName === "project") await handleProjectAutocomplete(interaction);
      if (interaction.commandName === "scrum") await handleScrumAutocomplete(interaction);
      return;
    }

    if (interaction.isChatInputCommand()) {
      if (interaction.commandName === "project") await handleProjectCommand(interaction);
      if (interaction.commandName === "contest") await handleContestCommandV2(interaction);
      if (interaction.commandName === "job") await handleJobCommand(interaction);
      if (interaction.commandName === "github") await handleGitHubCommand(interaction);
      if (interaction.commandName === "scrum") await handleScrumCommand(interaction);
      if (interaction.commandName === "recruit") await handleRecruitCommand(interaction);
      if (interaction.commandName === "remote") {
        if (mobileOps) await mobileOps.adapter.handleCommand(interaction);
        else await interaction.reply({ content: "원격 명령은 아직 꺼져 있습니다.", ephemeral: true });
      }
      if (interaction.commandName === "model") await modelAdapter.handle(interaction);
      if (interaction.commandName === "codex") await codexAdapter.handle(interaction);
      return;
    }

    if (interaction.isButton() && interaction.customId.startsWith("mro:")) {
      if (mobileOps) await mobileOps.adapter.handleButton(interaction);
      else await interaction.reply({ content: "원격 명령은 아직 꺼져 있습니다.", ephemeral: true });
      return;
    }

    // F-13: team recruitment post buttons, role picker and modals.
    if ("customId" in interaction && interaction.customId.startsWith("team_recruit:")) {
      if (interaction.isButton() && await handleRecruitButton(interaction)) return;
      if (interaction.isStringSelectMenu() && await handleRecruitSelect(interaction)) return;
      if (interaction.isModalSubmit() && await handleRecruitModal(interaction)) return;
    }

    // X-9: /project create repository picker, /project delete confirmation, GitHub connect picker.
    if (interaction.isButton() && interaction.customId.startsWith("project_create:")) {
      if (await handleProjectCreateButton(interaction)) return;
    }

    if (interaction.isStringSelectMenu() && interaction.customId.startsWith("project_create:")) {
      if (await handleProjectCreateSelect(interaction)) return;
    }

    if (interaction.isModalSubmit() && interaction.customId.startsWith("project_create:")) {
      if (await handleProjectCreateModal(interaction)) return;
    }

    if (interaction.isButton() && interaction.customId.startsWith("project_delete:")) {
      if (await handleProjectDeleteButton(interaction)) return;
    }

    if (interaction.isButton() && interaction.customId.startsWith("github_connect:")) {
      if (await handleGitHubConnectButton(interaction)) return;
    }

    if (interaction.isStringSelectMenu() && interaction.customId.startsWith("github_connect:")) {
      if (await handleGitHubConnectSelect(interaction)) return;
    }

    if (interaction.isModalSubmit() && interaction.customId.startsWith("github_connect:")) {
      if (await handleGitHubConnectScopedModal(interaction)) return;
    }

    if (interaction.isButton() && interaction.customId.startsWith("project_task:")) {
      if (await handleProjectTaskButton(interaction)) return;
    }

    if (interaction.isButton() && interaction.customId.startsWith("project_hub:")) {
      if (await handleProjectHubButton(interaction)) return;
    }

    if (interaction.isButton() && interaction.customId.startsWith("project_connect:")) {
      if (await handleProjectConnectButton(interaction)) return;
    }

    if (interaction.isButton() && interaction.customId.startsWith("project_admin:")) {
      if (await handleProjectAdminButton(interaction)) return;
    }

    if (interaction.isButton() && interaction.customId.startsWith("project_settings:")) {
      if (await handleProjectSettingsButton(interaction)) return;
    }

    if (interaction.isStringSelectMenu() && interaction.customId.startsWith("project_scrum_done:")) {
      if (await handleProjectScrumSelect(interaction)) return;
    }

    if (interaction.isButton() && interaction.customId.startsWith("project_scrum:")) {
      if (await handleProjectScrumButton(interaction)) return;
    }

    if (interaction.isButton() && interaction.customId.startsWith("project_github:")) {
      if (await handleProjectGitHubButton(interaction)) return;
    }

    if (interaction.isButton() && interaction.customId.startsWith("project_join:")) {
      if (await handleLegacyProjectJoinButton(interaction)) return;
    }

    if (
      interaction.isButton()
      && (
        interaction.customId.startsWith("calendar:")
        || interaction.customId.startsWith("calendar_delete_")
        || interaction.customId.startsWith("calendar_fix:")
        || interaction.customId.startsWith("calendar_retry:")
      )
    ) {
      if (await handleCalendarButton(interaction)) return;
    }

    if (
      interaction.isStringSelectMenu()
      && (
        interaction.customId.startsWith("calendar_event:")
        || interaction.customId.startsWith("calendar_issue_repo:")
        || interaction.customId.startsWith("calendar_time:")
      )
    ) {
      if (await handleCalendarSelect(interaction)) return;
    }

    if (interaction.isStringSelectMenu() && interaction.customId.startsWith("project_task_time:")) {
      if (await handleProjectTaskSelect(interaction)) return;
    }

    if (interaction.isButton() && interaction.customId.startsWith("contest_vote:")) {
      await handleContestVoteButton(interaction);
      await ensureContestPrepAnnouncementChannels(client);
      return;
    }

    if (interaction.isModalSubmit() && interaction.customId === "project_setup_modal") {
      if (await handleProjectSetupModal(interaction)) return;
    }

    if (interaction.isModalSubmit() && interaction.customId.startsWith("project_task_")) {
      if (await handleProjectTaskModal(interaction)) return;
    }

    if (interaction.isModalSubmit() && interaction.customId.startsWith("project_settings_modal:")) {
      if (await handleProjectSettingsModal(interaction)) return;
    }

    if (interaction.isModalSubmit() && interaction.customId.startsWith("project_github_connect_modal:")) {
      if (await handleGitHubConnectModal(interaction)) return;
    }

    if (interaction.isModalSubmit() && interaction.customId.startsWith("project_scrum_")) {
      if (await handleProjectScrumModal(interaction)) return;
    }

    if (interaction.isModalSubmit() && interaction.customId.startsWith("calendar_")) {
      if (await handleCalendarModal(interaction)) return;
    }
  } catch (error) {
    console.error(error);
    if (interaction.isRepliable() && !interaction.deferred && !interaction.replied) {
      await interaction.reply({ content: "명령 처리 중 오류가 발생했습니다.", ephemeral: true }).catch(() => undefined);
    }
  }
});

// One-time encryption of a legacy plaintext data/google-oauth.json; without GOOGLE_TOKEN_KEY calendar stays off.
const googleToken = await initializeGoogleTokenStorage();
if (!config.googleRefreshToken && googleToken.status === "ok") config.googleRefreshToken = googleToken.refreshToken;

await client.login(config.discordToken);

if (config.dualBotDebateEnabled) {
  const guinyoonClient = new Client({
    intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent],
  });
  try {
    const result = await startDualBotDebateHostIfEnabled(true, {
      primary: client,
      secondary: guinyoonClient,
      secondaryToken: config.guinyoonDiscordToken,
      expectedIds: { iseol: config.discordClientId, guinyoon: config.guinyoonDiscordClientId },
      createApplication: (botUserIds) => new DualBotDebateApplication({
        clients: { iseol: client, guinyoon: guinyoonClient },
        botUserIds,
        ownerIds: modelOwnerIds,
        resolveOwner: (userId) => modelOwnerIds.has(userId),
        agents: createModelRoutedDebateAgents(modelRouter, {
          discordUserIds: botUserIds,
          accountRefs: {
            iseol: debateModelRoutes.iseol.accountRef,
            guinyoon: debateModelRoutes.guinyoon.accountRef,
          },
          modelIds: {
            iseol: debateModelRoutes.iseol.modelId,
            guinyoon: debateModelRoutes.guinyoon.modelId,
          },
        }),
        databasePaths: {
          debate: "data/dual-bot-debate.sqlite",
          inbox: "data/dual-bot-debate-inbox.sqlite",
          publication: "data/dual-bot-debate-publication.sqlite",
        },
      }),
    });
    if (result.status === "started") console.log("이설 ↔ 구인윤 토론 runtime 시작 완료");
  } catch {
    console.error("이설 ↔ 구인윤 토론 runtime 시작 실패 · 이설 단독으로 계속 실행합니다");
  }
}
