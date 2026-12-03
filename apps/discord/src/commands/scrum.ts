import {
  AutocompleteInteraction,
  ChannelType,
  ChatInputCommandInteraction,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from "discord.js";
import {
  clearDailyScrumProject,
  DAILY_SCRUM_CHANNEL_NAME,
  findDailyScrumChannel,
  getDailyScrumRecord,
  previousSeoulDateKey,
  findProjectForChannel,
  splitScrumItems,
} from "../services/daily-scrum.js";
import { listProjects, type StoredProject } from "../services/projects.js";
import { canViewScrumChannel, startScrumWriteFlow, writeScrumRecord } from "../services/daily-scrum-discord.js";

export const scrumCommand = new SlashCommandBuilder()
  .setName("scrum")
  .setDescription("프로젝트 데일리 스크럼 채널과 기록을 관리합니다.")
  .addSubcommand((subcommand) =>
    subcommand
      .setName("create")
      .setDescription("선택한 프로젝트에 데일리 스크럼 채널을 생성합니다.")
      .addStringOption((option) =>
        option
          .setName("project")
          .setDescription("데일리 스크럼 채널을 만들 프로젝트")
          .setRequired(false)
          .setAutocomplete(true),
      ),
  )
  .addSubcommand((subcommand) =>
    subcommand
      .setName("write")
      .setDescription("오늘의 TODO와 DID를 기록합니다.")
      .addStringOption((option) =>
        option
          .setName("todo")
          .setDescription("오늘 할 일 (선택, 줄바꿈 또는 쉼표로 구분)")
          .setRequired(false)
          .setMinLength(1)
          .setMaxLength(1000),
      )
      .addStringOption((option) =>
        option
          .setName("did")
          .setDescription("완료한 일 (선택, 전날 TODO에서 선택 가능)")
          .setRequired(false)
          .setAutocomplete(true)
          .setMaxLength(1000),
      )
      .addStringOption((option) =>
        option
          .setName("project")
          .setDescription("기록할 프로젝트 (프로젝트 채널에서 생략 가능)")
          .setRequired(false)
          .setAutocomplete(true),
      ),
  )
  .addSubcommand((subcommand) =>
    subcommand
      .setName("delete")
      .setDescription("선택한 프로젝트의 데일리 스크럼 채널과 기록을 삭제합니다.")
      .addStringOption((option) =>
        option
          .setName("project")
          .setDescription("데일리 스크럼 채널을 삭제할 프로젝트")
          .setRequired(false)
          .setAutocomplete(true),
      ),
  );

type ScrumProjectResult =
  | { project: StoredProject; source: "option" | "channel" }
  | { project: null; reason: "unknown-option" | "not-in-project" };

export function resolveScrumProject(
  projects: StoredProject[],
  guildId: string,
  target: string | null,
  channel: unknown,
): ScrumProjectResult {
  const option = target?.trim();
  if (option) {
    const normalized = option.toLowerCase();
    const project = projects.find((item) => item.guildId === guildId && (
      item.categoryId === option || item.id === option || item.name.trim().toLowerCase() === normalized
    ));
    return project ? { project, source: "option" } : { project: null, reason: "unknown-option" };
  }
  const project = findProjectForChannel(projects, guildId, channel);
  return project ? { project, source: "channel" } : { project: null, reason: "not-in-project" };
}

export function scrumProjectMissingText(reason: "unknown-option" | "not-in-project"): string {
  return reason === "unknown-option"
    ? "❌ 지정한 프로젝트를 찾을 수 없습니다."
    : "❌ 프로젝트 카테고리 안에서 실행하거나 `project` 옵션으로 지정해주세요.";
}

async function listGuildProjects(guildId: string): Promise<StoredProject[]> {
  return (await listProjects()).filter((project) => project.guildId === guildId);
}

async function resolveInteractionProject(
  interaction: ChatInputCommandInteraction | AutocompleteInteraction,
): Promise<ScrumProjectResult> {
  if (!interaction.guildId) return { project: null, reason: "not-in-project" };
  return resolveScrumProject(
    await listGuildProjects(interaction.guildId),
    interaction.guildId,
    interaction.options.getString("project"),
    interaction.channel,
  );
}

async function respondProjectChoices(interaction: AutocompleteInteraction): Promise<void> {
  if (!interaction.guildId) {
    await interaction.respond([]);
    return;
  }

  const query = String(interaction.options.getFocused() ?? "").trim().toLowerCase();
  const projects = await listGuildProjects(interaction.guildId);
  const choices = projects
    .filter((project) => {
      const category = interaction.guild?.channels.cache.get(project.categoryId);
      return category?.type === ChannelType.GuildCategory
        && (category.permissionsFor(interaction.user)?.has(PermissionFlagsBits.ViewChannel) ?? false)
        && (!query || project.name.toLowerCase().includes(query));
    })
    .slice(0, 25)
    .map((project) => ({
      name: project.name.slice(0, 100),
      value: project.categoryId,
    }));

  await interaction.respond(choices);
}

export async function handleScrumAutocomplete(interaction: AutocompleteInteraction): Promise<void> {
  if (!interaction.inGuild() || !interaction.guild || interaction.commandName !== "scrum") return;

  let subcommand: string;
  try {
    subcommand = interaction.options.getSubcommand();
  } catch {
    await interaction.respond([]);
    return;
  }

  const focused = interaction.options.getFocused(true);
  if (focused.name === "project") {
    await respondProjectChoices(interaction);
    return;
  }

  if (subcommand !== "write" || focused.name !== "did") {
    await interaction.respond([]);
    return;
  }

  const { project } = await resolveInteractionProject(interaction);
  if (!project || !await canViewScrumChannel(interaction.guild, project, interaction.user)) {
    await interaction.respond([]);
    return;
  }

  const yesterday = previousSeoulDateKey();
  const yesterdayRecord = await getDailyScrumRecord(project.id, interaction.user.id, yesterday);
  const previousItems = splitScrumItems(yesterdayRecord?.todo ?? "");
  if (previousItems.length === 0) {
    await interaction.respond([]);
    return;
  }

  const rawFocused = String(focused.value ?? "");
  const parts = rawFocused.split(",");
  const query = (parts.pop() ?? "").trim().toLowerCase();
  const selected = parts.map((item) => item.trim()).filter(Boolean);
  const selectedLower = new Set(selected.map((item) => item.toLowerCase()));
  const prefix = selected.length > 0 ? `${selected.join(", ")}, ` : "";

  const choices: Array<{ name: string; value: string }> = [];
  const allValue = previousItems.join(", ");
  if (!rawFocused.trim() && allValue.length <= 100) {
    choices.push({ name: "✅ 전날 TODO 전체 선택", value: allValue });
  }

  for (const item of previousItems) {
    if (choices.length >= 25) break;
    if (selectedLower.has(item.toLowerCase())) continue;
    if (query && !item.toLowerCase().includes(query)) continue;

    const value = `${prefix}${item}`;
    if (value.length > 100) continue;

    choices.push({
      name: `${selected.length > 0 ? "+ " : ""}${item}`.slice(0, 100),
      value,
    });
  }

  await interaction.respond(choices.slice(0, 25));
}

function canManageScrumChannel(interaction: ChatInputCommandInteraction): boolean {
  return interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels) ?? false;
}

async function handleCreateScrumChannel(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!interaction.guild) return;

  if (!canManageScrumChannel(interaction)) {
    await interaction.reply({ content: "❌ 채널 관리 권한이 있는 사용자만 데일리 스크럼 채널을 생성할 수 있습니다.", ephemeral: true });
    return;
  }

  await interaction.deferReply({ ephemeral: true });
  const result = await resolveInteractionProject(interaction);
  if (!result.project) {
    await interaction.editReply(scrumProjectMissingText(result.reason));
    return;
  }

  const { project } = result;
  const existing = await findDailyScrumChannel(interaction.guild, project);
  if (existing) {
    await interaction.editReply(`ℹ️ **${project.name}** 프로젝트에는 이미 데일리 스크럼 채널이 있습니다.\n<#${existing.id}>`);
    return;
  }

  const category = await interaction.guild.channels.fetch(project.categoryId).catch(() => null);
  if (!category || category.type !== ChannelType.GuildCategory) {
    await interaction.editReply("❌ 프로젝트 카테고리를 찾을 수 없습니다.");
    return;
  }

  try {
    const channel = await interaction.guild.channels.create({
      name: DAILY_SCRUM_CHANNEL_NAME,
      type: ChannelType.GuildText,
      parent: category.id,
      reason: `${project.name} 데일리 스크럼 채널 사용자 생성`,
    });

    const children = await interaction.guild.channels.fetch();
    const discussion = children.find((item) =>
      item?.type === ChannelType.GuildText
      && item.parentId === category.id
      && item.name === "💬・토론",
    );
    if (discussion) {
      await channel.setPosition(discussion.position + 1).catch(() => undefined);
    }

    await channel.send({
      content:
        "📋 **데일리 스크럼 채널입니다.**\n" +
        "`/scrum write`로 전날 완료한 일과 오늘 할 일을 기록하세요.\n" +
        "TODO/DID는 줄바꿈이나 쉼표(`,`)로 구분할 수 있습니다.\n" +
        "DID는 선택값이며 입력할 때 전날 TODO를 자동완성으로 선택할 수 있습니다.\n" +
        "매일 오전 8시(한국시간)에 @everyone 작성 알림이 전송됩니다.",
      allowedMentions: { parse: [] },
    });

    await interaction.editReply(`✅ **${project.name}** 프로젝트에 데일리 스크럼 채널을 생성했습니다.\n<#${channel.id}>`);
  } catch (error) {
    const message = error instanceof Error ? error.message : "알 수 없는 오류가 발생했습니다.";
    await interaction.editReply(`❌ 데일리 스크럼 채널 생성에 실패했습니다.\n\`${message}\``);
  }
}

async function handleDeleteScrumChannel(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!interaction.guild) return;

  if (!canManageScrumChannel(interaction)) {
    await interaction.reply({ content: "❌ 채널 관리 권한이 있는 사용자만 데일리 스크럼 채널을 삭제할 수 있습니다.", ephemeral: true });
    return;
  }

  await interaction.deferReply({ ephemeral: true });
  const result = await resolveInteractionProject(interaction);
  if (!result.project) {
    await interaction.editReply(scrumProjectMissingText(result.reason));
    return;
  }

  const { project } = result;
  const channel = await findDailyScrumChannel(interaction.guild, project);
  if (!channel) {
    await interaction.editReply(`ℹ️ **${project.name}** 프로젝트에는 데일리 스크럼 채널이 없습니다.`);
    return;
  }

  try {
    await channel.delete(`${project.name} 데일리 스크럼 채널 사용자 삭제`);
    const cleared = await clearDailyScrumProject(project.id);
    await interaction.editReply(
      `✅ **${project.name}** 데일리 스크럼 채널을 삭제했습니다.\n저장된 스크럼 기록 **${cleared.toLocaleString("ko-KR")}개**도 함께 정리했습니다.`,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "알 수 없는 오류가 발생했습니다.";
    await interaction.editReply(`❌ 데일리 스크럼 채널 삭제에 실패했습니다.\n\`${message}\``);
  }
}

async function handleWriteScrum(interaction: ChatInputCommandInteraction): Promise<void> {
  const result = await resolveInteractionProject(interaction);
  if (!result.project) {
    await interaction.reply({ content: scrumProjectMissingText(result.reason), ephemeral: true });
    return;
  }
  const todo = interaction.options.getString("todo")?.trim();
  const did = interaction.options.getString("did")?.trim() ?? "";
  if (did && !todo) {
    await interaction.reply({ content: "DID를 명령에 직접 입력하려면 TODO도 입력해주세요. 선택 화면에서 작성하려면 두 옵션을 비워주세요.", ephemeral: true });
    return;
  }
  if (todo) {
    await writeScrumRecord(interaction, result.project, todo, did);
    return;
  }
  await startScrumWriteFlow(interaction, result.project);
}

export async function handleScrumCommand(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!interaction.inGuild() || !interaction.guild) {
    await interaction.reply({ content: "서버 안에서만 사용할 수 있습니다.", ephemeral: true });
    return;
  }

  const subcommand = interaction.options.getSubcommand();
  if (subcommand === "create") {
    await handleCreateScrumChannel(interaction);
    return;
  }
  if (subcommand === "delete") {
    await handleDeleteScrumChannel(interaction);
    return;
  }
  if (subcommand === "write") {
    await handleWriteScrum(interaction);
  }
}
