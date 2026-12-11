import {
  ActionRowBuilder,
  AutocompleteInteraction,
  ButtonBuilder,
  ButtonInteraction,
  ButtonStyle,
  ChannelType,
  ChatInputCommandInteraction,
  Guild,
  PermissionFlagsBits,
  SlashCommandBuilder,
  TextChannel,
} from "discord.js";
import { createHash, randomUUID } from "node:crypto";
import { config, type Config } from "../config.js";
import { CalendarStateStore } from "../services/calendar/calendar-state.js";
import { GoogleCalendarService } from "../services/calendar/google-calendar.js";
import { FigmaWebhookService } from "../services/figma.js";
import { GitHubWebhookService } from "../services/github.js";
import { showProjectCreateNameModal } from "../services/project-experience/project-create-flow.js";
import { deleteProject, findProject, listProjects, type StoredProject } from "../services/projects.js";
import { resolveProjectFromChannel, type ProjectContextDeps } from "../ux/project-context.js";
import { readPlanningBriefAttachment } from "../services/project-brief-intake.js";
import { SQLiteProjectWorkflowStore, type ProjectWorkflow } from "../services/project-workflow.js";
import { projectWorkflowCard } from "../services/project-workflow-discord-controls.js";
import { DiscordGuildProjectWorkflowPort, projectWorkflowCategoryName, provisionProjectWorkflowSpace } from "../services/project-workflow-discord.js";
import type { ProjectGitHubSnapshotService } from "../services/project-github-review.js";
import {
  issueDraftApprovalCard,
  issueDraftButtonId,
  parseIssueDraftButtonId,
  ProjectGitHubIssueDraftService,
  SQLiteProjectGitHubIssueDraftStore,
} from "../services/project-github-actions.js";
import { buildProjectGitHubResearchContext, type SQLiteProjectGitHubFindingStore } from "../services/project-github-findings.js";

export const projectCommand = new SlashCommandBuilder()
  .setName("project")
  .setDescription("프로젝트용 Discord 채널과 연동을 자동 관리합니다.")
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
  .addSubcommand((subcommand) =>
    subcommand
      .setName("create")
      .setDescription("이름만 입력하고 저장소는 목록에서 골라 프로젝트 공간을 만들어요."),
  )
  .addSubcommand((subcommand) =>
    subcommand
      .setName("delete")
      .setDescription("생성된 프로젝트 방과 연결 정보를 삭제합니다.")
      .addStringOption((option) => option
        .setName("name")
        .setDescription("삭제할 프로젝트 (프로젝트 채널 안에서는 비워도 돼요)")
        .setRequired(false)
        .setAutocomplete(true)),
  )
  .addSubcommand((subcommand) => subcommand
    .setName("workflow-reset")
    .setDescription("공모전 workflow 방을 비우고 다시 만들어 이어 실행합니다.")
    .addStringOption((option) => option.setName("workflow").setDescription("초기화할 workflow ID").setRequired(true).setMaxLength(64)))
  .addSubcommand((subcommand) => subcommand
    .setName("brief")
    .setDescription("기획서를 프로젝트에 넣고 GPT 조사·상호 검토를 시작합니다.")
    .addStringOption((option) => option.setName("title").setDescription("프로젝트 이름").setRequired(true).setMaxLength(100))
    .addAttachmentOption((option) => option.setName("file").setDescription(".md 또는 .txt 기획서 (최대 300 KB)").setRequired(true))
    .addStringOption((option) => option.setName("repository").setDescription("선택: 기획 조사에 포함할 허용 GitHub 저장소 owner/repo").setRequired(false).setMaxLength(200)));

projectCommand.addSubcommand((subcommand) => subcommand
  .setName("github-review")
  .setDescription("프로젝트에 허용된 저장소의 이슈·PR·검사·보안 상태를 읽습니다.")
  .addStringOption((option) => option.setName("workflow").setDescription("프로젝트 workflow ID").setRequired(true).setMaxLength(64))
  .addStringOption((option) => option.setName("repository").setDescription("관리자가 허용목록에 등록한 owner/repo").setRequired(true).setMaxLength(200)));

projectCommand.addSubcommand((subcommand) => subcommand
  .setName("issue-draft")
  .setDescription("프로젝트 버전에 묶인 GitHub 이슈 초안을 만들고 별도 승인 대기합니다.")
  .addStringOption((option) => option.setName("workflow").setDescription("프로젝트 workflow ID").setRequired(true).setMaxLength(64))
  .addStringOption((option) => option.setName("repository").setDescription("허용목록 저장소 owner/repo").setRequired(true).setMaxLength(200))
  .addStringOption((option) => option.setName("title").setDescription("이슈 제목").setRequired(true).setMaxLength(300))
  .addStringOption((option) => option.setName("body").setDescription("이슈 내용").setRequired(true).setMaxLength(6_000)));

projectCommand.addSubcommand((subcommand) => subcommand
  .setName("pull-request-draft")
  .setDescription("프로젝트 버전에 묶인 GitHub PR 초안을 만들고 별도 승인 대기합니다.")
  .addStringOption((option) => option.setName("workflow").setDescription("프로젝트 workflow ID").setRequired(true).setMaxLength(64))
  .addStringOption((option) => option.setName("repository").setDescription("허용목록 저장소 owner/repo").setRequired(true).setMaxLength(200))
  .addStringOption((option) => option.setName("head").setDescription("PR 원본 브랜치").setRequired(true).setMaxLength(255))
  .addStringOption((option) => option.setName("base").setDescription("PR 대상 브랜치").setRequired(true).setMaxLength(255))
  .addStringOption((option) => option.setName("title").setDescription("PR 제목").setRequired(true).setMaxLength(300))
  .addStringOption((option) => option.setName("body").setDescription("PR 설명").setRequired(true).setMaxLength(6_000)));

export async function handleProjectAutocomplete(interaction: AutocompleteInteraction): Promise<void> {
  if (!interaction.inGuild() || !interaction.guild || interaction.commandName !== "project") return;

  let subcommand: string;
  try {
    subcommand = interaction.options.getSubcommand();
  } catch {
    return;
  }
  if (subcommand !== "delete") return;

  const focused = interaction.options.getFocused().toString().trim().toLowerCase();
  const projects = (await listProjects()).filter((project) => project.guildId === interaction.guild!.id);
  await interaction.respond(
    projects
      .filter((project) => !focused || project.name.toLowerCase().includes(focused))
      .slice(0, 25)
      .map((project) => ({ name: project.name.slice(0, 100), value: project.categoryId })),
  );
}

type WebhookCleanupConfig = Pick<
  Config,
  "githubToken" | "hasFigmaToken" | "figmaToken" | "publicBaseUrl" | "figmaWebhookPasscode"
>;

export type ProjectWebhookCleanupDeps = {
  config?: WebhookCleanupConfig;
  createGitHub?: (token: string) => Pick<GitHubWebhookService, "deleteWebhook">;
  createFigma?: (cfg: WebhookCleanupConfig) => Pick<FigmaWebhookService, "deleteWebhook">;
};

export const FIGMA_CLEANUP_SKIPPED_MESSAGE =
  "FIGMA_TOKEN이 설정되지 않아 Figma 연동 정리를 건너뛰었습니다. 나머지 정리는 진행했습니다.";

/**
 * 프로젝트의 GitHub webhook과 Figma 연동을 정리한다.
 * Figma는 선택 연동이라 FIGMA_TOKEN이 없으면 건너뛰고 `skipped`에 안내 문구를 남긴다.
 * Notion은 외부에 등록한 webhook이 없어 삭제할 때 정리할 것이 없다.
 */
export async function cleanupProjectWebhooks(
  project: StoredProject,
  deps: ProjectWebhookCleanupDeps = {},
): Promise<{ warnings: string[]; skipped: string[] }> {
  const cfg = deps.config ?? config;
  const createGitHub = deps.createGitHub ?? ((token: string) => new GitHubWebhookService(token));
  const createFigma = deps.createFigma ?? ((value: WebhookCleanupConfig) => new FigmaWebhookService(
    value.figmaToken,
    value.publicBaseUrl,
    value.figmaWebhookPasscode,
  ));
  const warnings: string[] = [];
  const skipped: string[] = [];
  const github = createGitHub(cfg.githubToken);

  const githubHooks = [
    [project.frontend, project.frontendHookId, "Frontend GitHub webhook"],
    [project.backend, project.backendHookId, "Backend GitHub webhook"],
    [project.frontend, project.frontendAutomationHookId, "Frontend automation webhook"],
    [project.backend, project.backendAutomationHookId, "Backend automation webhook"],
  ] as const;

  for (const [repository, hookId, label] of githubHooks) {
    if (hookId === undefined) continue;
    try {
      await github.deleteWebhook(repository, hookId);
    } catch (error) {
      console.warn(`${label} 삭제 실패 (${project.name})`, error);
      warnings.push(label);
    }
  }

  if (project.figmaWebhookId) {
    if (!cfg.hasFigmaToken) {
      console.info(`Figma 연동 정리 건너뜀: FIGMA_TOKEN 없음 (${project.name})`);
      skipped.push(FIGMA_CLEANUP_SKIPPED_MESSAGE);
    } else {
      try {
        await createFigma(cfg).deleteWebhook(project.figmaWebhookId);
      } catch (error) {
        console.warn(`Figma 연동 정리 실패 (${project.name})`, error);
        warnings.push("Figma");
      }
    }
  }

  return { warnings, skipped };
}

export type ProjectDeletionSummary = { warnings: string[]; skipped: string[] };

/** Removes a project's external hooks, calendar, Discord category/channels and stored record. */
async function deleteProjectEverything(
  guild: Guild,
  project: StoredProject,
  actor: ButtonInteraction["user"],
): Promise<ProjectDeletionSummary> {
  const channels = await guild.channels.fetch();
  const category = channels.get(project.categoryId);
  if (category?.type !== ChannelType.GuildCategory) throw new Error("프로젝트 카테고리를 찾을 수 없습니다.");
  const children = Array.from(channels.values()).filter((channel) => channel?.parentId === category.id);
  const bot = guild.members.me;
  const affected = [...children, category];
  const permissions = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ManageChannels];
  if (!bot || affected.some((channel) => !channel?.permissionsFor(actor)?.has(permissions)
    || !channel.permissionsFor(bot)?.has(permissions))) {
    throw new Error("사용자와 봇 모두 프로젝트와 하위 채널을 관리할 권한이 필요합니다.");
  }

  const { warnings, skipped } = await cleanupProjectWebhooks(project);

  if (project.calendarId) {
    if (config.googleClientId && config.googleClientSecret && config.googleRefreshToken) {
      try {
        await new GoogleCalendarService(
          config.googleClientId,
          config.googleClientSecret,
          config.googleRefreshToken,
          config.googleRedirectUri,
        ).deleteProjectCalendar(project.calendarId);
        await new CalendarStateStore().removeProject(project.id);
      } catch (error) {
        console.warn(`Google Calendar 삭제 실패 (${project.name})`, error);
        warnings.push("Google Calendar");
      }
    } else {
      warnings.push("Google Calendar");
    }
  }

  for (const channel of affected) {
    await channel?.delete(project.name + " 프로젝트 방 삭제");
  }

  if (!await deleteProject(project.id)) {
    throw new Error("프로젝트 저장 정보를 삭제하지 못했습니다.");
  }
  return { warnings, skipped };
}

function deletionReport(project: StoredProject, summary: ProjectDeletionSummary): string {
  const warningText = summary.warnings.length
    ? `\n⚠️ 외부 연동 정리 실패: ${summary.warnings.join(", ")} (서버 로그 확인)`
    : "";
  const skippedText = summary.skipped.map((note) => `\nℹ️ ${note}`).join("");
  return `✅ **${project.name}** 프로젝트 방과 저장 정보를 삭제했습니다.${warningText}${skippedText}`;
}

export function buildProjectDeleteId(action: "confirm" | "cancel", projectId: string): string {
  return `project_delete:${action}:${projectId}`;
}

export function parseProjectDeleteId(customId: string): { action: "confirm" | "cancel"; projectId: string } | null {
  const match = /^project_delete:(confirm|cancel):([A-Za-z0-9_-]+)$/.exec(customId);
  return match ? { action: match[1] as "confirm" | "cancel", projectId: match[2]! } : null;
}

/** Ephemeral confirmation for both project deletion paths. */
export function projectDeleteConfirmPanel(project: StoredProject) {
  return {
    content: [
      `🗑️ 프로젝트 **${project.name}**을(를) 삭제할까요?`,
      "카테고리와 하위 채널, GitHub webhook, 저장 정보가 모두 지워지고 되돌릴 수 없어요.",
    ].join("\n"),
    components: [new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId(buildProjectDeleteId("confirm", project.id))
        .setLabel("삭제")
        .setEmoji("🗑️")
        .setStyle(ButtonStyle.Danger),
      new ButtonBuilder()
        .setCustomId(buildProjectDeleteId("cancel", project.id))
        .setLabel("취소")
        .setStyle(ButtonStyle.Secondary),
    )],
    ephemeral: true as const,
  };
}

export type ProjectCommandDeps = {
  context?: ProjectContextDeps;
  workflow?: { store: SQLiteProjectWorkflowStore; enabled: boolean; isOwner: (userId: string) => boolean; worker?: import("../services/project-workflow-worker.js").ProjectWorkflowWorker };
  githubReview?: { service: ProjectGitHubSnapshotService; findings: SQLiteProjectGitHubFindingStore; enabled: boolean; isOwner: (userId: string) => boolean };
  githubDraft?: { service: ProjectGitHubIssueDraftService; store: SQLiteProjectGitHubIssueDraftStore; enabled: boolean; isOwner: (userId: string) => boolean };
};

async function canManageProjectCategory(
  guild: Guild,
  project: StoredProject,
  user: ChatInputCommandInteraction["user"],
): Promise<boolean> {
  const category = await guild.channels.fetch(project.categoryId).catch(() => null);
  return category?.type === ChannelType.GuildCategory
    && (category.permissionsFor(user)?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ManageChannels]) ?? false);
}

async function handleDeleteProject(
  interaction: ChatInputCommandInteraction,
  deps: ProjectCommandDeps = {},
): Promise<void> {
  if (!interaction.guild) return;
  const target = interaction.options.getString("name")?.trim() ?? "";
  const project = target
    ? (await (deps.context?.listProjects ?? listProjects)()).find((item) =>
        item.guildId === interaction.guildId
        && (item.categoryId === target || item.name.trim().toLowerCase() === target.toLowerCase()),
      ) ?? null
    : await resolveProjectFromChannel(interaction, deps.context);
  if (!project) {
    await interaction.reply({
      content: target
        ? "❌ 이설로 생성한 프로젝트 정보를 찾을 수 없습니다."
        : "ℹ️ 이 채널은 프로젝트 채널이 아니에요. 프로젝트 채널 안에서 실행하거나 `name`에서 프로젝트를 골라 주세요.",
      ephemeral: true,
    });
    return;
  }
  if (!await canManageProjectCategory(interaction.guild, project, interaction.user)) {
    await interaction.reply({ content: "대상 프로젝트의 채널 관리 권한이 있어야 삭제할 수 있어요.", ephemeral: true });
    return;
  }
  await interaction.reply(projectDeleteConfirmPanel(project));
}

export async function handleProjectDeleteButton(interaction: ButtonInteraction): Promise<boolean> {
  const parsed = parseProjectDeleteId(interaction.customId);
  if (!parsed) return false;

  if (parsed.action === "cancel") {
    await interaction.update({ content: "삭제를 취소했어요.", components: [] });
    return true;
  }
  if (!interaction.guild || !interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels)) {
    await interaction.reply({ content: "채널 관리 권한이 있어야 삭제할 수 있어요.", ephemeral: true });
    return true;
  }
  const project = await findProject(parsed.projectId);
  if (!project || project.guildId !== interaction.guild.id) {
    await interaction.update({ content: "이미 삭제되었거나 찾을 수 없는 프로젝트예요.", components: [] });
    return true;
  }

  if (!await canManageProjectCategory(interaction.guild, project, interaction.user)) {
    await interaction.reply({ content: "대상 프로젝트의 채널 관리 권한이 있어야 삭제할 수 있어요.", ephemeral: true });
    return true;
  }
  await interaction.update({ content: `⏳ **${project.name}** 프로젝트를 삭제하고 있어요.`, components: [] });
  let report: string;
  try {
    report = deletionReport(project, await deleteProjectEverything(interaction.guild, project, interaction.user));
  } catch (error) {
    const message = error instanceof Error ? error.message : "알 수 없는 오류가 발생했습니다.";
    report = `❌ 프로젝트 방 삭제에 실패했습니다.\n\`${message}\``;
  }
  // The channel this ran in may be gone now; fall back to a DM so the result is not lost.
  await interaction.editReply({ content: report, components: [] })
    .catch(() => interaction.user.send(report))
    .catch(() => undefined);
  return true;
}

export async function handleProjectCommand(
  interaction: ChatInputCommandInteraction,
  deps: ProjectCommandDeps = {},
): Promise<void> {
  if (!interaction.inGuild() || !interaction.guild) {
    await interaction.reply({ content: "서버 안에서만 사용할 수 있습니다.", ephemeral: true });
    return;
  }

  if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels)) {
    await interaction.reply({ content: "채널 관리 권한이 필요해요.", ephemeral: true });
    return;
  }
  const subcommand = interaction.options.getSubcommand();
  if (subcommand === "github-review") {
    await handleProjectGitHubReview(interaction, deps.githubReview, deps.workflow);
    return;
  }
  if (subcommand === "issue-draft") {
    await handleProjectWriteDraft(interaction, deps, "create_issue");
    return;
  }
  if (subcommand === "pull-request-draft") {
    await handleProjectWriteDraft(interaction, deps, "create_pr");
    return;
  }
  if (subcommand === "workflow-reset") {
    await handleWorkflowResetRequest(interaction, deps.workflow);
    return;
  }
  if (subcommand === "create") {
    await showProjectCreateNameModal(interaction);
    return;
  }
  if (subcommand === "brief") {
    await handleProjectBrief(interaction, deps.workflow, deps.githubReview);
    return;
  }
  if (subcommand === "delete") {
    await handleDeleteProject(interaction, deps);
  }
}

const workflowResetButtonId = (action: "confirm" | "cancel", workflowId: string, version: number): string =>
  `pwr:v1:${workflowId}:${version}:${action}`;

async function handleWorkflowResetRequest(
  interaction: ChatInputCommandInteraction,
  deps: ProjectCommandDeps["workflow"],
): Promise<void> {
  if (!deps?.enabled || !deps.worker) {
    await interaction.reply({ content: "프로젝트 workflow 실행기가 비활성 상태입니다.", ephemeral: true });
    return;
  }
  if (!deps.isOwner(interaction.user.id)) {
    await interaction.reply({ content: "등록된 창업자만 workflow 방을 초기화할 수 있습니다.", ephemeral: true });
    return;
  }
  const workflow = deps.store.get(interaction.options.getString("workflow", true));
  if (!workflow || workflow.ownerId !== interaction.user.id || workflow.guildId !== interaction.guildId) {
    await interaction.reply({ content: "이 서버와 창업자 계정에 연결된 workflow를 찾을 수 없습니다.", ephemeral: true });
    return;
  }
  if (!workflow.categoryId || !["paused", "failed"].includes(workflow.status)
    || !["research", "debate", "development", "security_review", "code_review", "troubleshooting"].includes(workflow.stage)) {
    await interaction.reply({ content: "방 초기화는 저장된 단계에서 이어갈 수 있는 paused/failed workflow에만 허용됩니다.", ephemeral: true });
    return;
  }
  const confirm = new ButtonBuilder().setCustomId(workflowResetButtonId("confirm", workflow.id, workflow.version))
    .setLabel("이 방 삭제 후 재생성").setStyle(ButtonStyle.Danger);
  const cancel = new ButtonBuilder().setCustomId(workflowResetButtonId("cancel", workflow.id, workflow.version))
    .setLabel("취소").setStyle(ButtonStyle.Secondary);
  await interaction.reply({
    content: `⚠️ **${workflow.title}**의 Discord 카테고리와 안의 ${Object.keys(workflow.channels ?? {}).length || "모든"} workflow 채널 및 메시지 기록을 삭제하고 새 방으로 재생성합니다. 원장과 조사 증거는 보존합니다. 재생성 후 **${workflow.stage}** 단계에서 Codex 자동 작업을 재개합니다. 이 삭제는 되돌릴 수 없습니다.`,
    components: [new ActionRowBuilder<ButtonBuilder>().addComponents(confirm, cancel)],
    ephemeral: true,
  });
}

export async function handleWorkflowResetButton(
  interaction: ButtonInteraction,
  deps: ProjectCommandDeps["workflow"],
): Promise<boolean> {
  const match = /^pwr:v1:([A-Za-z0-9_-]{1,64}):([1-9]\d{0,8}):(confirm|cancel)$/u.exec(interaction.customId);
  if (!match) return false;
  const [, workflowId, versionText, action] = match;
  if (!workflowId || !versionText || !interaction.guild || !interaction.inGuild()) {
    await interaction.reply({ content: "서버에서만 사용할 수 있습니다.", ephemeral: true });
    return true;
  }
  if (action === "cancel") {
    await interaction.update({ content: "workflow 방 초기화를 취소했습니다.", components: [] });
    return true;
  }
  if (!deps?.enabled || !deps.worker || !deps.isOwner(interaction.user.id)
    || !interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels)) {
    await interaction.reply({ content: "등록된 창업자와 채널 관리 권한이 필요합니다.", ephemeral: true });
    return true;
  }
  const version = Number(versionText);
  const workflow = deps.store.get(workflowId);
  if (!workflow || workflow.ownerId !== interaction.user.id || workflow.guildId !== interaction.guild.id
    || workflow.version !== version || !workflow.categoryId || !["paused", "failed"].includes(workflow.status)
    || !["research", "debate", "development", "security_review", "code_review", "troubleshooting"].includes(workflow.stage)) {
    await interaction.update({ content: "대상이 바뀌었거나 재개할 수 없습니다. 최신 workflow 상태를 확인하세요.", components: [] });
    return true;
  }
  await interaction.deferUpdate();
  try {
    const categoryName = projectWorkflowCategoryName(workflow.title, workflow.id);
    const botMember = interaction.guild.members.me ?? await interaction.guild.members.fetchMe();
    if (!botMember.permissions.has(PermissionFlagsBits.ManageChannels)) throw new Error("bot_missing_manage_channels");
    const port = new DiscordGuildProjectWorkflowPort(interaction.guild);
    await port.deleteWorkflowSpace({ workflowId: workflow.id, categoryId: workflow.categoryId, categoryName });
    const space = await provisionProjectWorkflowSpace({ store: deps.store, port, workflowId: workflow.id,
      guildId: workflow.guildId, actorId: interaction.user.id, resetExistingBinding: true });
    const overview = await interaction.guild.channels.fetch(space.channels.overview).catch(() => null);
    if (!(overview instanceof TextChannel)) throw new Error("workflow_overview_channel_unavailable");
    const message = await overview.send({ ...projectWorkflowCard(space.workflow), allowedMentions: { parse: [] } });
    const withCard = deps.store.setControlMessage(space.workflow.id, interaction.user.id, space.workflow.version, message.id);
    await message.edit(projectWorkflowCard(withCard));
    const resumed = deps.store.resume(interaction.user.id, withCard.id, withCard.version);
    await interaction.editReply({ content: `✅ **${workflow.title}** 방을 삭제하고 새로 만들었습니다. 원장·조사 증거는 보존했고 **${resumed.stage}** 단계부터 Codex workflow를 재개했습니다. 진행 결과: <#${space.channels.overview}>`, components: [] });
  } catch (error) {
    const code = error instanceof Error && /^[a-z0-9_:-]{1,90}$/iu.test(error.message) ? error.message : "workflow_reset_failed";
    await interaction.editReply({ content: `❌ workflow 방을 안전하게 초기화하지 못했습니다. \`${code}\``, components: [] });
  }
  return true;
}

async function handleProjectWriteDraft(interaction: ChatInputCommandInteraction, deps: ProjectCommandDeps, action: "create_issue" | "create_pr"): Promise<void> {
  const github = deps.githubDraft;
  const workflowDeps = deps.workflow;
  if (!github?.enabled || !workflowDeps?.enabled) {
    await interaction.reply({ content: "GitHub 이슈 초안 기능은 서버에서 비활성 상태입니다.", ephemeral: true });
    return;
  }
  if (!github.isOwner(interaction.user.id) || !workflowDeps.isOwner(interaction.user.id)) {
    await interaction.reply({ content: "등록된 창업자 계정만 사용할 수 있습니다.", ephemeral: true });
    return;
  }
  const workflow = workflowDeps.store.get(interaction.options.getString("workflow", true));
  if (!workflow || workflow.ownerId !== interaction.user.id || workflow.guildId !== interaction.guildId) {
    await interaction.reply({ content: "이 서버와 창업자 계정에 연결된 workflow를 찾을 수 없습니다.", ephemeral: true });
    return;
  }
  if (!["awaiting_owner", "paused", "done"].includes(workflow.status)) {
    await interaction.reply({ content: "자동 작업이 진행 중입니다. workflow가 승인 대기·중지·완료 상태일 때만 GitHub 이슈 초안을 만들 수 있습니다.", ephemeral: true });
    return;
  }
  try {
    const input = { workflowId: workflow.id, workflowVersion: workflow.version, guildId: workflow.guildId, ownerId: workflow.ownerId,
      repository: interaction.options.getString("repository", true), title: interaction.options.getString("title", true), body: interaction.options.getString("body", true) };
    const draft = action === "create_issue"
      ? github.service.createDraft(input)
      : github.service.createPullRequestDraft({ ...input, headBranch: interaction.options.getString("head", true), baseBranch: interaction.options.getString("base", true) });
    const card = issueDraftApprovalCard(draft);
    const components = [new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId(issueDraftButtonId("approve", draft)).setLabel(draft.action === "create_pr" ? "이 초안으로 PR 생성" : "이 초안으로 이슈 생성").setStyle(ButtonStyle.Danger),
      new ButtonBuilder().setCustomId(issueDraftButtonId("cancel", draft)).setLabel("취소").setStyle(ButtonStyle.Secondary),
    )];
    await interaction.reply({ ...card, components, ephemeral: true });
  } catch (error) {
    const code = error instanceof Error ? error.message : "github_draft_failed";
    const safe = new Set(["github_repository_not_allowlisted", "github_project_binding_conflict", "invalid_github_repository"]);
    await interaction.reply({ content: `GitHub 이슈 초안을 만들지 못했습니다. \`${safe.has(code) ? code : "github_draft_failed"}\``, ephemeral: true });
  }
}

export async function handleProjectGitHubDraftButton(
  interaction: ButtonInteraction,
  deps: { drafts: ProjectGitHubIssueDraftService; store: SQLiteProjectGitHubIssueDraftStore; workflows: SQLiteProjectWorkflowStore; isOwner: (userId: string) => boolean },
): Promise<boolean> {
  const parsed = parseIssueDraftButtonId(interaction.customId);
  if (!parsed) return false;
  if (!interaction.guildId || !deps.isOwner(interaction.user.id)) {
    await interaction.reply({ content: "등록된 창업자 계정만 승인할 수 있습니다.", ephemeral: true });
    return true;
  }
  const draft = deps.store.get(parsed.id);
  const workflow: ProjectWorkflow | null = draft ? deps.workflows.get(draft.workflowId) : null;
  if (!draft || !workflow || workflow.guildId !== interaction.guildId || workflow.ownerId !== interaction.user.id) {
    await interaction.reply({ content: "초안이나 연결 workflow를 확인할 수 없습니다.", ephemeral: true });
    return true;
  }
  await interaction.deferUpdate();
  if (parsed.action === "cancel") {
    const cancelled = deps.drafts.cancel({ id: parsed.id, actorId: interaction.user.id, guildId: interaction.guildId,
      workflowVersion: parsed.workflowVersion, digestPrefix: parsed.digestPrefix });
    await interaction.editReply({ content: cancelled ? "GitHub 이슈 초안을 취소했습니다." : "이미 처리된 초안입니다. 새 작업은 실행하지 않았습니다.", components: [], allowedMentions: { parse: [] } });
    return true;
  }
  try {
    const result = await deps.drafts.approve({ id: parsed.id, actorId: interaction.user.id, guildId: interaction.guildId,
      currentWorkflowVersion: workflow.version, workflowVersion: parsed.workflowVersion, digestPrefix: parsed.digestPrefix,
      isWorkflowVersionCurrent: () => deps.workflows.get(workflow.id)?.version === parsed.workflowVersion });
    const message = result.state === "created"
      ? `✅ GitHub ${result.action === "create_pr" ? "PR" : "이슈"} 생성 완료: ${result.issueUrl}`
      : result.state === "uncertain" || result.state === "executing"
        ? "⚠️ GitHub 요청 결과를 확정할 수 없어 재실행하지 않았습니다. 저장소에서 초안의 SHA 표식을 확인한 뒤 수동으로 조치하세요."
        : "초안 상태가 이미 변경되어 새 요청을 보내지 않았습니다.";
    await interaction.editReply({ content: message, components: [], allowedMentions: { parse: [] } });
  } catch (error) {
    const code = error instanceof Error ? error.message : "github_draft_confirmation_failed";
    const message = code === "github_draft_workflow_stale" || code === "github_draft_confirmation_stale"
      ? "workflow 버전이나 payload digest가 바뀌어 승인을 거부했습니다. 새 초안을 작성하세요."
      : "초안 승인 권한을 확인할 수 없어 GitHub 요청을 보내지 않았습니다.";
    await interaction.editReply({ content: message, components: [], allowedMentions: { parse: [] } });
  }
  return true;
}

async function handleProjectGitHubReview(
  interaction: ChatInputCommandInteraction,
  githubDeps: ProjectCommandDeps["githubReview"],
  workflowDeps: ProjectCommandDeps["workflow"],
): Promise<void> {
  if (!githubDeps?.enabled || !workflowDeps?.enabled) {
    await interaction.reply({ content: "프로젝트 GitHub 읽기 검수가 서버에서 비활성 상태입니다.", ephemeral: true });
    return;
  }
  if (!githubDeps.isOwner(interaction.user.id) || !workflowDeps.isOwner(interaction.user.id)) {
    await interaction.reply({ content: "등록된 창업자 계정만 사용할 수 있습니다.", ephemeral: true });
    return;
  }
  const workflowId = interaction.options.getString("workflow", true);
  const repository = interaction.options.getString("repository", true);
  const workflow = workflowDeps.store.get(workflowId);
  if (!workflow || workflow.ownerId !== interaction.user.id || workflow.guildId !== interaction.guildId) {
    await interaction.reply({ content: "이 서버와 창업자 계정에 연결된 workflow를 찾을 수 없습니다.", ephemeral: true });
    return;
  }
  try {
    githubDeps.service.bindProject({ workflowId: workflow.id, guildId: workflow.guildId, ownerId: workflow.ownerId, repository });
  } catch (error) {
    const code = error instanceof Error ? error.message : "github_binding_failed";
    const safe = new Set(["github_repository_not_allowlisted", "github_project_binding_conflict", "invalid_github_repository"]);
    await interaction.reply({ content: `저장소 연결을 확인할 수 없습니다. \`${safe.has(code) ? code : "github_binding_failed"}\``, ephemeral: true });
    return;
  }
  await interaction.deferReply({ ephemeral: true });
  try {
    const snapshot = await githubDeps.service.getSnapshot(repository);
    const findings = githubDeps.findings.recordSnapshot(workflow.id, snapshot);
    let researchEvidenceStatus = "workflow가 조사 단계를 지난 경우에는 현재 승인 계획을 바꾸지 않았습니다.";
    const currentWorkflow = workflowDeps.store.get(workflow.id);
    if (currentWorkflow?.ownerId === interaction.user.id && currentWorkflow.guildId === interaction.guildId
      && currentWorkflow.status === "running" && ["research", "debate"].includes(currentWorkflow.stage)) {
      try {
        const evidence = buildProjectGitHubResearchContext(snapshot, findings);
        const attached = workflowDeps.store.attachResearchEvidence(currentWorkflow.id, interaction.user.id, currentWorkflow.version, {
          ref: `github:${snapshot.repository.owner}/${snapshot.repository.repo}@${snapshot.fetchedAt}`,
          text: evidence, sha256: createHash("sha256").update(evidence).digest("hex"),
        });
        researchEvidenceStatus = attached.version === currentWorkflow.version
          ? "동일 스냅샷이 이미 조사 근거에 첨부되어 있습니다."
          : "승인 전 기획 조사 근거에 버전 고정해 첨부했습니다. 진행 중인 이전 단계 결과는 폐기하고 최신 근거로 이어집니다.";
      } catch (error) {
        const code = error instanceof Error ? error.message : "research_evidence_unavailable";
        if (code === "research_evidence_stage_closed" || code === "stale_workflow_version") {
          researchEvidenceStatus = "검수 도중 workflow가 승인 단계로 이동해 근거를 계획에 붙이지 않았습니다. 기존 승인 내용은 그대로입니다.";
        } else researchEvidenceStatus = "GitHub 결과는 기록했지만 workflow 조사 artifact에는 붙이지 못했습니다.";
      }
    }
    const severityCounts = ["critical", "high", "medium", "low", "unknown"]
      .map((severity) => `${severity} ${findings.filter((finding) => finding.severity === severity).length}`)
      .filter((entry) => !entry.endsWith(" 0"));
    const issues = snapshot.issues.slice(0, 4).map((item) => `• #${item.number} ${safeGitHubTitle(item.title)}`);
    const pulls = snapshot.pullRequests.slice(0, 4).map((item) => {
      const checks = snapshot.checks.find((check) => check.pullNumber === item.number);
      const state = checks ? ` · checks ${checks.failed} 실패/${checks.pending} 대기` : " · checks 미확인";
      return `• PR #${item.number} ${safeGitHubTitle(item.title)}${state}`;
    });
    const alerts = snapshot.securityAlerts.slice(0, 5).map((item) => `• ${item.source} ${item.severity}: ${safeGitHubTitle(item.summary)}`);
    await interaction.editReply({ content: [
      `✅ **${snapshot.repository.owner}/${snapshot.repository.repo}** 읽기 검수 완료 · 프로젝트 \`${workflow.id}\``,
      `열린 이슈 ${snapshot.issues.length}개 · 열린 PR ${snapshot.pullRequests.length}개 · PR 검사 ${snapshot.checks.length}개`,
      `보안 경고 ${snapshot.securityAlerts.length}개 · 조회 제한 항목 ${snapshot.unavailable.length}개`,
      `기록된 finding ${findings.length}개 (중복 ID는 갱신, 자동 닫기 없음)${severityCounts.length ? ` · ${severityCounts.join(", ")}` : ""}`,
      researchEvidenceStatus,
      "", "최근 이슈:", ...(issues.length ? issues : ["• 없음"]),
      "", "최근 PR:", ...(pulls.length ? pulls : ["• 없음"]),
      "", "보안 경고:", ...(alerts.length ? alerts : ["• 없음"]),
      "", "프로젝트 finding:", ...findings.slice(0, 3).map((finding) => `• [${finding.severity}] ${safeGitHubTitle(finding.summary).slice(0, 120)} — ${safeGitHubTitle(finding.remediation).slice(0, 100)}`),
      `캐시 기준 ${new Date(snapshot.fetchedAt).toISOString()}. API 내용은 신뢰할 수 없는 입력으로 취급하고 외부 동작은 하지 않았습니다.`,
    ].join("\n"), allowedMentions: { parse: [] } });
  } catch (error) {
    const code = error instanceof Error ? error.message : "github_read_failed";
    const safe = new Set(["invalid_github_repository", "github_repository_not_allowlisted", "github_public_read_budget_exhausted"]);
    await interaction.editReply(`GitHub 읽기 검수를 진행하지 못했습니다. \`${safe.has(code) ? code : "github_read_unavailable"}\``);
  }
}

function safeGitHubTitle(value: string): string {
  return value.replace(/@(everyone|here)/giu, "@$1").replace(/[\r\n\t]+/gu, " ").slice(0, 180);
}

async function handleProjectBrief(
  interaction: ChatInputCommandInteraction,
  workflowDeps: ProjectCommandDeps["workflow"],
  githubDeps: ProjectCommandDeps["githubReview"],
): Promise<void> {
  if (!workflowDeps?.enabled) {
    await interaction.reply({ content: "프로젝트 자동화는 서버에서 비활성 상태입니다. 관리자가 승인된 workflow 설정을 켜야 합니다.", ephemeral: true });
    return;
  }
  if (!workflowDeps.isOwner(interaction.user.id)) {
    await interaction.reply({ content: "프로젝트 기획은 등록된 창업자 계정만 시작할 수 있습니다.", ephemeral: true });
    return;
  }
  const title = interaction.options.getString("title", true).trim();
  const repository = interaction.options.getString("repository")?.trim();
  if (repository && (!githubDeps?.enabled || !githubDeps.isOwner(interaction.user.id))) {
    await interaction.reply({ content: "GitHub 조사는 서버에서 꺼져 있거나 창업자 전용입니다. 저장소 없이 계속하려면 repository를 비워 주세요.", ephemeral: true });
    return;
  }
  const attachment = interaction.options.getAttachment("file", true);
  if (!(interaction.channel instanceof TextChannel)) {
    await interaction.reply({ content: "프로젝트 권한을 이어받을 서버 텍스트 채널에서 실행해 주세요.", ephemeral: true });
    return;
  }
  await interaction.deferReply({ ephemeral: true });
  try {
    const brief = await readPlanningBriefAttachment({ url: attachment.url, filename: attachment.name, contentType: attachment.contentType ?? undefined });
    let workflow = workflowDeps.store.create({
      id: randomUUID(), idempotencyKey: `brief:${interaction.guildId}:${interaction.user.id}:${attachment.id}`,
      ownerId: interaction.user.id, guildId: interaction.guildId!, title,
      source: { kind: "brief", ref: `discord:attachment:${attachment.id}`, filename: brief.filename, sha256: brief.sha256 },
    });
    workflow = workflowDeps.store.attachBrief(workflow.id, interaction.user.id, workflow.version, brief, Date.now());
    if (repository && githubDeps) githubDeps.service.bindProject({ workflowId: workflow.id, guildId: workflow.guildId, ownerId: workflow.ownerId, repository });
    const space = await provisionProjectWorkflowSpace({
      store: workflowDeps.store,
      port: new DiscordGuildProjectWorkflowPort(interaction.guild!, interaction.channel),
      workflowId: workflow.id,
      guildId: interaction.guildId!,
      actorId: interaction.user.id,
    });
    workflow = space.workflow;
    const overview = await interaction.guild!.channels.fetch(space.channels.overview).catch(() => null);
    if (!(overview instanceof TextChannel)) throw new Error("workflow_overview_channel_unavailable");
    const message = await overview.send({ ...projectWorkflowCard(workflow), allowedMentions: { parse: [] } });
    workflow = workflowDeps.store.setControlMessage(workflow.id, interaction.user.id, workflow.version, message.id);
    await message.edit(projectWorkflowCard(workflow));
    await interaction.editReply(`✅ **${title}** 프로젝트 공간과 기획 workflow를 만들었습니다.${repository ? `\nGitHub 읽기 근거: ${repository}` : ""}\n📁 ${space.categoryName}\n자동 진행 상태는 <#${space.channels.overview}>에서 확인할 수 있습니다.`);
  } catch (error) {
    const code = error instanceof Error ? error.message : "project_brief_start_failed";
    const safe = /^[a-z0-9_:-]{1,90}$/iu.test(code) ? code : "project_brief_start_failed";
    await interaction.editReply(`❌ 기획 workflow를 시작하지 못했습니다.\n\`${safe}\`\n같은 기획서 파일로 다시 실행하면 저장된 프로젝트 공간 복구를 시도합니다.`);
  }
}
