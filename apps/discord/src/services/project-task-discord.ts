import { randomUUID } from "node:crypto";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonInteraction,
  ButtonStyle,
  EmbedBuilder,
  Guild,
  ModalBuilder,
  ModalSubmitInteraction,
  PermissionFlagsBits,
  StringSelectMenuBuilder,
  StringSelectMenuInteraction,
  TextChannel,
  TextInputBuilder,
  TextInputStyle,
} from "discord.js";
import { config } from "../config.js";
import { uxPreferences } from "../ux/preferences.js";
import {
  formatKstDateTime,
  isPastStart,
  parseTimeChoiceValue,
  timeInputHint,
  timePickerMenu,
  timeQuickChoices,
} from "../ux/time-picker.js";
import { resolveCalendarRange } from "./calendar/calendar-discord.js";
import { GoogleCalendarService } from "./calendar/google-calendar.js";
import { GitHubWebhookService, type RepositoryRef } from "./github.js";
import { findGitHubAccount } from "./github-user.js";
import {
  findProjectTask,
  listMemberProjectTasks,
  saveProjectTask,
  updateProjectTask,
  type ProjectTaskStatus,
  type StoredProjectTask,
} from "./project-task.js";
import { findProject, type StoredProject } from "./projects.js";

export type ProjectTaskAction = "create" | "my" | "complete" | "edit" | "more" | "retry";

export type ProjectTaskCreatePlan = {
  repositorySide: "frontend";
  repository: RepositoryRef;
  creatorDiscordId: string;
  githubUsername?: string;
  title: string;
  body: string;
  start: string;
  end: string;
};

export type ProjectTaskCompletionPlan = {
  shouldCloseIssue: boolean;
  nextStatus: ProjectTaskStatus;
  calendarSummary: string;
};

export type ProjectTaskEditPlan = {
  title: string;
  body: string;
  start: string;
  end: string;
};

export function buildProjectTaskId(action: ProjectTaskAction, id: string): string {
  return `project_task:${action}:${id}`;
}

export function parseProjectTaskId(customId: string): { action: ProjectTaskAction; id: string } | null {
  const match = /^project_task:(create|my|complete|edit|more|retry):([A-Za-z0-9_-]+)$/.exec(customId);
  return match ? { action: match[1] as ProjectTaskAction, id: match[2]! } : null;
}

export function canManageProjectTask(task: StoredProjectTask, userId: string, canManageChannels: boolean): boolean {
  return task.creatorDiscordId === userId || canManageChannels;
}

export function projectTaskCreatePlan(
  project: StoredProject,
  creatorDiscordId: string,
  githubUsername: string | undefined,
  title: string,
  body: string,
  startText: string,
  now = new Date(),
): ProjectTaskCreatePlan {
  const range = resolveCalendarRange(startText, "", now);
  return {
    repositorySide: "frontend",
    repository: project.frontend,
    creatorDiscordId,
    ...(githubUsername ? { githubUsername } : {}),
    title: title.trim(),
    body: body.trim(),
    start: range.start,
    end: range.end,
  };
}

export function projectTaskCompletionPlan(task: StoredProjectTask): ProjectTaskCompletionPlan {
  return {
    shouldCloseIssue: task.status !== "completed",
    nextStatus: "completed",
    calendarSummary: `✅ ${task.title}`,
  };
}

export function projectTaskEditPlan(
  _task: StoredProjectTask,
  title: string,
  body: string,
  startText: string,
  now = new Date(),
): ProjectTaskEditPlan {
  const range = resolveCalendarRange(startText, "", now);
  return {
    title: title.trim(),
    body: body.trim(),
    start: range.start,
    end: range.end,
  };
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function formatKstInput(value: string): string {
  const instant = new Date(value);
  if (Number.isNaN(instant.getTime())) return "";
  const shifted = new Date(instant.getTime() + 9 * 60 * 60 * 1000);
  return `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())} ${pad2(shifted.getUTCHours())}:${pad2(shifted.getUTCMinutes())}`;
}

function formatKstDisplay(value: string): string {
  const input = formatKstInput(value);
  if (!input) return "시간 없음";
  const [date, time] = input.split(" ");
  const [, month, day] = date!.split("-");
  return `${Number(month)}/${Number(day)} ${time}`;
}

function textInput(
  id: string,
  label: string,
  placeholder: string,
  required: boolean,
  style = TextInputStyle.Short,
  value?: string,
): ActionRowBuilder<TextInputBuilder> {
  const input = new TextInputBuilder()
    .setCustomId(id)
    .setLabel(label)
    .setPlaceholder(placeholder)
    .setRequired(required)
    .setStyle(style);
  if (value) input.setValue(value.slice(0, 4000));
  return new ActionRowBuilder<TextInputBuilder>().addComponents(input);
}

const DUE_PLACEHOLDER = "예: 내일 18:00 · 12/5 09:30 · 2026-12-05 18:00";

export function taskCreateModal(
  projectId: string,
  values: { title?: string; start?: string; body?: string } = {},
): ModalBuilder {
  return new ModalBuilder()
    .setCustomId(`project_task_create_modal:${projectId}`)
    .setTitle("작업 만들기")
    .addComponents(
      textInput("title", "작업", "예: 로그인 API 연동", true, TextInputStyle.Short, values.title),
      textInput("start", "마감", DUE_PLACEHOLDER, true, TextInputStyle.Short, values.start),
      textInput("body", "설명 (선택)", "완료 조건이나 참고 내용을 적어주세요.", false, TextInputStyle.Paragraph, values.body),
    );
}

export function taskEditModal(
  task: StoredProjectTask,
  values?: { title: string; start: string; body: string },
): ModalBuilder {
  return new ModalBuilder()
    .setCustomId(`project_task_edit_modal:${task.id}`)
    .setTitle("작업 수정")
    .addComponents(
      textInput("title", "작업", "예: 로그인 API 연동", true, TextInputStyle.Short, values?.title ?? task.title),
      textInput("start", "마감", DUE_PLACEHOLDER, true, TextInputStyle.Short, values?.start ?? formatKstInput(task.start)),
      textInput("body", "설명 (선택)", "완료 조건이나 참고 내용을 적어주세요.", false, TextInputStyle.Paragraph, values?.body ?? task.body),
    );
}

// ---------------------------------------------------------------------------------------------
// X-10: deadline quick pick, parse-error retry and "수정" right after writing.

export function parseProjectTaskTimeSelectId(customId: string): string | null {
  return /^project_task_time:([A-Za-z0-9_-]+)$/.exec(customId)?.[1] ?? null;
}

export function taskTimePickerPayload(projectId: string, now: Date, rememberedKind?: string | null) {
  const menu = timePickerMenu(`project_task_time:${projectId}`, timeQuickChoices(now, rememberedKind), "마감 선택");
  return {
    content: "마감을 골라주세요. 고르면 작업 이름만 적으면 돼요. 다른 날짜는 **직접 입력**을 골라주세요.",
    components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu)],
  };
}

type TaskRetrySession = {
  flow: "create" | "edit";
  /** Project id for create, task id for edit. */
  targetId: string;
  values: { title: string; start: string; body: string };
  expiresAt: number;
};

const TASK_RETRY_TTL_MS = 30 * 60 * 1000;
const taskRetrySessions = new Map<string, TaskRetrySession>();

export function createTaskRetrySession(session: Omit<TaskRetrySession, "expiresAt">, now = Date.now()): string {
  for (const [token, item] of taskRetrySessions) {
    if (item.expiresAt <= now) taskRetrySessions.delete(token);
  }
  const token = randomUUID().replaceAll("-", "").slice(0, 24);
  taskRetrySessions.set(token, { ...session, expiresAt: now + TASK_RETRY_TTL_MS });
  return token;
}

export function getTaskRetrySession(token: string, now = Date.now()): Omit<TaskRetrySession, "expiresAt"> | null {
  const session = taskRetrySessions.get(token);
  if (!session || session.expiresAt <= now) {
    taskRetrySessions.delete(token);
    return null;
  }
  const { expiresAt: _expiresAt, ...rest } = session;
  return rest;
}

/** Parse-error reply: example-rich hint and a button that reopens the modal with what was typed. */
export function taskRetryMessage(startText: string, reason: string, retryToken: string) {
  return {
    content: timeInputHint({ start: startText }, reason, undefined, false),
    components: [new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId(buildProjectTaskId("retry", retryToken))
        .setLabel("다시 입력")
        .setEmoji("✏️")
        .setStyle(ButtonStyle.Primary),
    )],
  };
}

/** Success reply: what was written, how the deadline was read, and "수정" (the existing edit modal). */
export function taskResultMessage(headline: string, task: Pick<StoredProjectTask, "id" | "start">, now = new Date()) {
  const content = [
    headline,
    `📅 마감 ${formatKstDateTime(task.start)}로 등록했어요.`,
    isPastStart(task.start, now) ? "⚠️ 이미 지난 시간이에요. 맞는지 확인해주세요." : "",
    "다르게 들어갔다면 **수정**을 눌러 바로 고칠 수 있어요.",
  ].filter(Boolean).join("\n");
  return {
    content,
    components: [new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId(buildProjectTaskId("edit", task.id))
        .setLabel("수정")
        .setEmoji("✏️")
        .setStyle(ButtonStyle.Secondary),
    )],
  };
}

function parseFailure(error: unknown): string {
  return error instanceof Error ? error.message : "알 수 없는 형식입니다.";
}

export async function handleProjectTaskSelect(interaction: StringSelectMenuInteraction): Promise<boolean> {
  const projectId = parseProjectTaskTimeSelectId(interaction.customId);
  if (!projectId) return false;

  const project = await findProject(projectId);
  if (!project || project.guildId !== interaction.guildId) {
    await interaction.reply({ content: "프로젝트 정보를 찾을 수 없습니다.", ephemeral: true });
    return true;
  }
  const choice = parseTimeChoiceValue(interaction.values[0] ?? "");
  if (!choice) {
    await interaction.reply({ content: "선택을 읽지 못했어요. 다시 골라주세요.", ephemeral: true });
    return true;
  }
  await interaction.showModal(taskCreateModal(project.id, { start: choice.kind === "custom" ? "" : choice.input }));
  await uxPreferences().remember(interaction.guildId, interaction.user.id, {
    timeChoice: { scope: "task", kind: choice.kind },
  });
  return true;
}

async function handleTaskRetryButton(interaction: ButtonInteraction, token: string): Promise<boolean> {
  const session = getTaskRetrySession(token);
  if (!session) {
    await interaction.reply({ content: "입력 시간이 지났어요. 프로젝트 허브에서 다시 시작해주세요.", ephemeral: true });
    return true;
  }
  if (session.flow === "create") {
    const project = await findProject(session.targetId);
    if (!project || project.guildId !== interaction.guildId) {
      await interaction.reply({ content: "프로젝트 정보를 찾을 수 없습니다.", ephemeral: true });
      return true;
    }
    await interaction.showModal(taskCreateModal(project.id, session.values));
    return true;
  }
  const task = await findProjectTask(session.targetId);
  if (!task || task.guildId !== interaction.guildId) {
    await interaction.reply({ content: "작업 정보를 찾을 수 없습니다.", ephemeral: true });
    return true;
  }
  if (!interactionCanManageTask(interaction, task)) {
    await interaction.reply({ content: "이 작업은 작성자 또는 프로젝트 관리자만 변경할 수 있습니다.", ephemeral: true });
    return true;
  }
  await interaction.showModal(taskEditModal(task, session.values));
  return true;
}

export function taskCardPayload(task: StoredProjectTask) {
  const completed = task.status === "completed";
  const side = task.repositorySide === "frontend" ? "Frontend" : "Backend";
  const description = [
    `👤 <@${task.creatorDiscordId}>`,
    `📅 ${formatKstDisplay(task.start)}`,
    `🐙 ${side} #${task.issueNumber}`,
    completed ? "✅ 완료" : "🟡 진행 중",
    task.body.trim() ? `\n${task.body.trim()}` : "",
  ].filter(Boolean).join("\n");

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(buildProjectTaskId("complete", task.id))
      .setLabel("완료")
      .setEmoji("✅")
      .setStyle(ButtonStyle.Success)
      .setDisabled(completed),
    new ButtonBuilder()
      .setCustomId(buildProjectTaskId("edit", task.id))
      .setLabel("수정")
      .setEmoji("✏️")
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(buildProjectTaskId("more", task.id))
      .setLabel("더보기")
      .setStyle(ButtonStyle.Secondary),
  );

  return {
    embeds: [new EmbedBuilder()
      .setTitle(`${completed ? "✅" : "📌"} ${task.title}`)
      .setDescription(description)
      .setURL(task.issueUrl)],
    components: [row],
  };
}

export function memberTaskSummary(tasks: StoredProjectTask[]): string {
  const open = tasks
    .filter((task) => task.status === "open")
    .sort((a, b) => new Date(a.start).getTime() - new Date(b.start).getTime())
    .slice(0, 10);

  if (open.length === 0) return "열린 작업이 없습니다.";

  return open.map((task) => {
    const side = task.repositorySide === "frontend" ? "Frontend" : "Backend";
    return `• **${task.title}** · ${formatKstDisplay(task.start)} · [${side} #${task.issueNumber}](${task.issueUrl})`;
  }).join("\n");
}

function taskCalendarService(): GoogleCalendarService | null {
  if (!config.googleClientId || !config.googleClientSecret || !config.googleRefreshToken) return null;
  return new GoogleCalendarService(
    config.googleClientId,
    config.googleClientSecret,
    config.googleRefreshToken,
    config.googleRedirectUri,
  );
}

async function resolveTaskChannel(interaction: ModalSubmitInteraction, project: StoredProject): Promise<TextChannel | null> {
  if (!interaction.guild) return null;

  if (project.calendarChannelId) {
    const stored = await interaction.guild.channels.fetch(project.calendarChannelId).catch(() => null);
    if (stored instanceof TextChannel) return stored;
  }

  const channels = await interaction.guild.channels.fetch();
  const found = channels.find((channel) =>
    channel instanceof TextChannel
    && channel.parentId === project.categoryId
    && channel.name === "📅・일정",
  );
  return found instanceof TextChannel ? found : null;
}

async function refreshStoredTaskCard(guild: Guild | null, task: StoredProjectTask): Promise<void> {
  if (!guild || !task.discordChannelId || !task.discordMessageId) return;
  const channel = await guild.channels.fetch(task.discordChannelId).catch(() => null);
  if (!(channel instanceof TextChannel)) return;
  const message = await channel.messages.fetch(task.discordMessageId).catch(() => null);
  if (!message) return;
  await message.edit(taskCardPayload(task)).catch(() => undefined);
}

async function handleTaskCompletion(interaction: ButtonInteraction, task: StoredProjectTask): Promise<boolean> {
  const project = await findProject(task.projectId);
  if (!project || project.guildId !== interaction.guildId || task.guildId !== interaction.guildId) {
    await interaction.reply({ content: "작업의 프로젝트 정보를 찾을 수 없습니다.", ephemeral: true });
    return true;
  }

  const plan = projectTaskCompletionPlan(task);
  if (!plan.shouldCloseIssue) {
    await refreshStoredTaskCard(interaction.guild, task);
    await interaction.reply({ content: "이미 완료된 작업입니다.", ephemeral: true });
    return true;
  }

  await interaction.deferReply({ ephemeral: true });
  const github = new GitHubWebhookService(config.githubToken);
  await github.closeIssue(task.repository, task.issueNumber);

  let calendarWarning = false;
  const calendar = taskCalendarService();
  if (calendar && project.calendarId && task.calendarEventId) {
    try {
      await calendar.updateEvent(project.calendarId, task.calendarEventId, {
        summary: plan.calendarSummary,
        description: [task.body, `GitHub Issue #${task.issueNumber}`, task.issueUrl].filter(Boolean).join("\n\n"),
        start: task.start,
        end: task.end,
        metadata: {
          iseolProjectId: project.id,
          source: "task",
          repository: task.repository,
          number: String(task.issueNumber),
          status: "completed",
        },
      });
    } catch (error) {
      calendarWarning = true;
      console.warn(`완료 작업 Calendar 갱신 실패 (${project.name} #${task.issueNumber})`, error);
    }
  }

  const updated = await updateProjectTask(task.id, { status: plan.nextStatus }) ?? { ...task, status: plan.nextStatus };
  await refreshStoredTaskCard(interaction.guild, updated);
  await interaction.editReply(`✅ **${updated.title}** 완료 · GitHub Issue Close${calendarWarning ? "\n⚠️ Calendar 완료 표시 확인 필요" : ""}`);
  return true;
}

function interactionCanManageTask(
  interaction: ButtonInteraction | ModalSubmitInteraction,
  task: StoredProjectTask,
): boolean {
  return canManageProjectTask(
    task,
    interaction.user.id,
    interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels) ?? false,
  );
}

export async function handleProjectTaskButton(interaction: ButtonInteraction): Promise<boolean> {
  const parsed = parseProjectTaskId(interaction.customId);
  if (!parsed) return false;
  if (parsed.action === "retry") return handleTaskRetryButton(interaction, parsed.id);

  if (parsed.action === "create") {
    const project = await findProject(parsed.id);
    if (!project || project.guildId !== interaction.guildId) {
      await interaction.reply({ content: "프로젝트 정보를 찾을 수 없습니다.", ephemeral: true });
      return true;
    }
    const preference = await uxPreferences().get(interaction.guildId, interaction.user.id);
    await interaction.reply({
      ...taskTimePickerPayload(project.id, new Date(), preference?.timeChoice?.task),
      ephemeral: true,
    });
    return true;
  }

  if (parsed.action === "my") {
    const project = await findProject(parsed.id);
    if (!project || project.guildId !== interaction.guildId) {
      await interaction.reply({ content: "프로젝트 정보를 찾을 수 없습니다.", ephemeral: true });
      return true;
    }
    const tasks = await listMemberProjectTasks(project.guildId, project.id, interaction.user.id);
    await interaction.reply({ content: `📋 **내 작업**\n${memberTaskSummary(tasks)}`, ephemeral: true });
    return true;
  }

  const task = await findProjectTask(parsed.id);
  if (!task || task.guildId !== interaction.guildId) {
    await interaction.reply({ content: "작업 정보를 찾을 수 없습니다.", ephemeral: true });
    return true;
  }

  if ((parsed.action === "complete" || parsed.action === "edit") && !interactionCanManageTask(interaction, task)) {
    await interaction.reply({ content: "이 작업은 작성자 또는 프로젝트 관리자만 변경할 수 있습니다.", ephemeral: true });
    return true;
  }

  if (parsed.action === "complete") return handleTaskCompletion(interaction, task);

  if (parsed.action === "edit") {
    await interaction.showModal(taskEditModal(task));
    return true;
  }

  const project = await findProject(task.projectId);
  const lines = [
    `🐙 [GitHub Issue #${task.issueNumber}](${task.issueUrl})`,
    project?.calendarUrl ? `📅 [Google Calendar 열기](${project.calendarUrl})` : "📅 Google Calendar 미연결",
  ];
  await interaction.reply({ content: lines.join("\n"), ephemeral: true });
  return true;
}

async function handleTaskEditModal(interaction: ModalSubmitInteraction, taskId: string): Promise<boolean> {
  const task = await findProjectTask(taskId);
  if (!task || task.guildId !== interaction.guildId) {
    await interaction.reply({ content: "작업 정보를 찾을 수 없습니다.", ephemeral: true });
    return true;
  }
  const project = await findProject(task.projectId);
  if (!project || project.guildId !== interaction.guildId) {
    await interaction.reply({ content: "작업의 프로젝트 정보를 찾을 수 없습니다.", ephemeral: true });
    return true;
  }
  if (!interactionCanManageTask(interaction, task)) {
    await interaction.reply({ content: "이 작업은 작성자 또는 프로젝트 관리자만 변경할 수 있습니다.", ephemeral: true });
    return true;
  }

  const now = new Date();
  const typed = {
    title: interaction.fields.getTextInputValue("title"),
    body: interaction.fields.getTextInputValue("body"),
    start: interaction.fields.getTextInputValue("start"),
  };
  let plan: ProjectTaskEditPlan;
  try {
    plan = projectTaskEditPlan(task, typed.title, typed.body, typed.start, now);
  } catch (error) {
    const token = createTaskRetrySession({ flow: "edit", targetId: task.id, values: typed });
    await interaction.reply({ ...taskRetryMessage(typed.start, parseFailure(error), token), ephemeral: true });
    return true;
  }
  if (!plan.title) {
    await interaction.reply({ content: "작업 제목을 입력해주세요.", ephemeral: true });
    return true;
  }

  await interaction.deferReply({ ephemeral: true });
  const github = new GitHubWebhookService(config.githubToken);
  await github.updateIssue(task.repository, task.issueNumber, { title: plan.title, body: plan.body });

  let calendarWarning = false;
  const calendar = taskCalendarService();
  if (calendar && project.calendarId && task.calendarEventId) {
    try {
      await calendar.updateEvent(project.calendarId, task.calendarEventId, {
        summary: task.status === "completed" ? `✅ ${plan.title}` : `[${project.name}] ${plan.title}`,
        description: [plan.body, `GitHub Issue #${task.issueNumber}`, task.issueUrl].filter(Boolean).join("\n\n"),
        start: plan.start,
        end: plan.end,
        metadata: {
          iseolProjectId: project.id,
          source: "task",
          repository: task.repository,
          number: String(task.issueNumber),
          status: task.status,
        },
      });
    } catch (error) {
      calendarWarning = true;
      console.warn(`작업 Calendar 수정 실패 (${project.name} #${task.issueNumber})`, error);
    }
  }

  const updated = await updateProjectTask(task.id, plan) ?? { ...task, ...plan };
  await refreshStoredTaskCard(interaction.guild, updated);
  await interaction.editReply(taskResultMessage(
    `✅ **${updated.title}** 수정 완료${calendarWarning ? "\n⚠️ Calendar 반영 확인 필요" : ""}`,
    updated,
    now,
  ));
  return true;
}

export async function handleProjectTaskModal(interaction: ModalSubmitInteraction): Promise<boolean> {
  const edit = /^project_task_edit_modal:([A-Za-z0-9_-]+)$/.exec(interaction.customId);
  if (edit) return handleTaskEditModal(interaction, edit[1]!);

  const create = /^project_task_create_modal:([A-Za-z0-9_-]+)$/.exec(interaction.customId);
  if (!create) return false;

  const project = await findProject(create[1]!);
  if (!project || project.guildId !== interaction.guildId) {
    await interaction.reply({ content: "프로젝트 정보를 찾을 수 없습니다.", ephemeral: true });
    return true;
  }

  const title = interaction.fields.getTextInputValue("title").trim();
  const startText = interaction.fields.getTextInputValue("start").trim();
  const body = interaction.fields.getTextInputValue("body").trim();
  if (!title) {
    await interaction.reply({ content: "작업 제목을 입력해주세요.", ephemeral: true });
    return true;
  }

  const now = new Date();
  try {
    // Parse before any lookup so a typo comes back with the typed values intact.
    resolveCalendarRange(startText, "", now);
  } catch (error) {
    const token = createTaskRetrySession({ flow: "create", targetId: project.id, values: { title, start: startText, body } });
    await interaction.reply({ ...taskRetryMessage(startText, parseFailure(error), token), ephemeral: true });
    return true;
  }
  const linkedAccount = interaction.guildId
    ? await findGitHubAccount(interaction.guildId, interaction.user.id)
    : null;
  const plan = projectTaskCreatePlan(
    project,
    interaction.user.id,
    linkedAccount?.githubLogin,
    title,
    body,
    startText,
    now,
  );

  await interaction.deferReply({ ephemeral: true });
  const github = new GitHubWebhookService(config.githubToken);
  const issue = await github.createIssue(plan.repository, plan.title, plan.body);

  let calendarEventId: string | undefined;
  let calendarWarning = false;
  const calendar = taskCalendarService();
  if (calendar && project.calendarId) {
    try {
      const event = await calendar.createEvent(project.calendarId, {
        summary: `[${project.name}] ${plan.title}`,
        description: [plan.body, `GitHub Issue #${issue.number}`, issue.htmlUrl].filter(Boolean).join("\n\n"),
        start: plan.start,
        end: plan.end,
        metadata: {
          iseolProjectId: project.id,
          source: "task",
          repository: `${plan.repository.owner}/${plan.repository.repo}`,
          number: String(issue.number),
          status: "open",
        },
      });
      calendarEventId = event.id;
    } catch (error) {
      calendarWarning = true;
      console.warn(`작업 Calendar 자동 등록 실패 (${project.name} #${issue.number})`, error);
    }
  } else if (project.calendarId) {
    calendarWarning = true;
  }

  let stored = await saveProjectTask({
    projectId: project.id,
    guildId: project.guildId,
    creatorDiscordId: plan.creatorDiscordId,
    ...(plan.githubUsername ? { githubUsername: plan.githubUsername } : {}),
    repositorySide: plan.repositorySide,
    repository: `${plan.repository.owner}/${plan.repository.repo}`,
    issueNumber: issue.number,
    issueUrl: issue.htmlUrl,
    ...(calendarEventId ? { calendarEventId } : {}),
    title: plan.title,
    body: plan.body,
    start: plan.start,
    end: plan.end,
    status: "open",
  });

  const channel = await resolveTaskChannel(interaction, project);
  let cardWarning = false;
  if (channel) {
    try {
      const message = await channel.send(taskCardPayload(stored));
      stored = await updateProjectTask(stored.id, {
        discordChannelId: channel.id,
        discordMessageId: message.id,
      }) ?? stored;
    } catch (error) {
      cardWarning = true;
      console.warn(`Discord 작업 카드 생성 실패 (${project.name} #${issue.number})`, error);
    }
  } else {
    cardWarning = true;
  }

  const warnings = [
    calendarWarning ? "Calendar 연동 확인 필요" : "",
    cardWarning ? "일정 채널 자동 복구 필요" : "",
  ].filter(Boolean);
  const warningText = warnings.length ? `\n⚠️ ${warnings.join(" · ")}` : "";
  await interaction.editReply(taskResultMessage(
    `✅ **${stored.title}** 작업 생성 완료 · GitHub #${stored.issueNumber}${warningText}\n${stored.issueUrl}`,
    stored,
    now,
  ));
  return true;
}
