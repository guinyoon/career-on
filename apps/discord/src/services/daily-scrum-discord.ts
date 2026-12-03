import {fetchDailyScrumDraft, type DailyScrumDraftOptions} from "./daily-scrum-draft.js";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonInteraction,
  ButtonStyle,
  ChatInputCommandInteraction,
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
import {
  findDailyScrumChannel,
  formatScrumItems,
  getDailyScrumRecord,
  listDailyScrumRecords,
  previousSeoulDateKey,
  saveDailyScrumRecord,
  splitScrumItems,
  type DailyScrumRecord,
} from "./daily-scrum.js";
import { findProject, type StoredProject } from "./projects.js";
import { seoulDateKey } from "./contest-time.js";

export type ProjectScrumAction = "write" | "carry" | "recent";

export function buildProjectScrumId(action: ProjectScrumAction, projectId: string): string {
  return `project_scrum:${action}:${projectId}`;
}

export function parseProjectScrumId(customId: string): {
  action: ProjectScrumAction;
  projectId: string;
} | null {
  const match = /^project_scrum:(write|carry|recent):([A-Za-z0-9_-]+)$/.exec(customId);
  return match
    ? { action: match[1] as ProjectScrumAction, projectId: match[2]! }
    : null;
}

export function scrumWriteDefaults(
  todayRecord: Pick<DailyScrumRecord, "todo" | "did"> | null,
  yesterdayRecord: Pick<DailyScrumRecord, "todo" | "did"> | null,
  carryYesterday: boolean,
): { todo: string; did: string } {
  return {
    todo: todayRecord?.todo ?? "",
    did: carryYesterday
      ? (yesterdayRecord?.todo.trim() || todayRecord?.did || "")
      : (todayRecord?.did ?? ""),
  };
}

function compactScrumItems(value: string): string {
  return splitScrumItems(value).join(", ") || "없음";
}

export function recentScrumText(records: DailyScrumRecord[]): string {
  if (records.length === 0) return "아직 작성한 데일리 스크럼 기록이 없습니다.";

  return records
    .map((record) => [
      `**${record.date}**`,
      record.did.trim() ? `✅ DID · ${compactScrumItems(record.did)}` : null,
      `🎯 TODO · ${compactScrumItems(record.todo)}`,
    ].filter((line): line is string => Boolean(line)).join("\n"))
    .join("\n\n")
    .slice(0, 1900);
}

export function scrumPanelMessage(project: StoredProject) {
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(buildProjectScrumId("write", project.id))
      .setLabel("오늘 작성/수정")
      .setEmoji("✍️")
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId(buildProjectScrumId("carry", project.id))
      .setLabel("전날 TODO 완료 처리")
      .setEmoji("✅")
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId(buildProjectScrumId("recent", project.id))
      .setLabel("내 최근 기록")
      .setEmoji("📖")
      .setStyle(ButtonStyle.Secondary),
  );

  const embed = new EmbedBuilder()
    .setTitle("📋 데일리 스크럼")
    .setDescription([
      `**${project.name}** 프로젝트의 데일리 스크럼입니다.`,
      "버튼으로 오늘 기록을 작성하거나 수정할 수 있습니다.",
      "전날 TODO 완료 처리는 저장 전에 내용을 다시 확인합니다.",
    ].join("\n"));

  return {
    embeds: [embed],
    components: [row],
  };
}

export function scrumPinnedGuideMessage(project: StoredProject, hubUrl?: string) {
  const description = [
    `**${project.name}** 프로젝트의 데일리 스크럼 안내입니다.`,
    "고정된 메시지 목록은 빠르게 찾아가는 용도로만 사용합니다.",
    "실제 작성/수정은 **📌・프로젝트 → 스크럼**에서 진행해주세요.",
    hubUrl
      ? `[📌 프로젝트 허브로 이동](${hubUrl})`
      : "`📌・프로젝트` 채널에서 **스크럼** 버튼을 눌러주세요.",
  ].join("\n");

  return {
    embeds: [new EmbedBuilder().setTitle("📋 데일리 스크럼").setDescription(description)],
    components: [],
  };
}

async function resolveProjectHubUrl(channel: TextChannel, project: StoredProject): Promise<string | undefined> {
  const channels = await channel.guild.channels.fetch().catch(() => null);
  if (!channels) return undefined;

  const overview = channels.find((candidate) =>
    candidate instanceof TextChannel
    && candidate.parentId === project.categoryId
    && candidate.name === "📌・프로젝트",
  );
  if (!(overview instanceof TextChannel)) return undefined;

  const channelUrl = `https://discord.com/channels/${channel.guild.id}/${overview.id}`;
  return project.hubPanelMessageId
    ? `${channelUrl}/${project.hubPanelMessageId}`
    : channelUrl;
}

export async function ensureScrumPanel(
  channel: TextChannel,
  project: StoredProject,
): Promise<string> {
  const hubUrl = await resolveProjectHubUrl(channel, project);
  const pinnedGuide = scrumPinnedGuideMessage(project, hubUrl);

  if (project.scrumPanelMessageId) {
    const existing = await channel.messages.fetch(project.scrumPanelMessageId).catch(() => null);
    if (existing) {
      await existing.edit(pinnedGuide);
      if (!existing.pinned) await existing.pin().catch(() => undefined);
      return existing.id;
    }
  }

  const created = await channel.send(pinnedGuide);
  await created.pin().catch(() => undefined);
  return created.id;
}

async function resolveScrumChannel(guild: Guild, project: StoredProject): Promise<TextChannel | null> {
  if (project.scrumChannelId) {
    const stored = await guild.channels.fetch(project.scrumChannelId).catch(() => null);
    if (stored instanceof TextChannel) return stored;
  }
  return findDailyScrumChannel(guild, project);
}

const SCRUM_CHANNEL_INACCESSIBLE = "이 프로젝트의 스크럼 채널에 접근할 수 없습니다.";

export async function canViewScrumChannel(
  guild: Guild,
  project: StoredProject,
  user: ButtonInteraction["user"],
): Promise<boolean> {
  const channel = await resolveScrumChannel(guild, project).catch(() => null);
  return channel?.permissionsFor(user)?.has(PermissionFlagsBits.ViewChannel) ?? false;
}

function scrumInput(
  id: string,
  label: string,
  placeholder: string,
  value: string,
  required: boolean,
): ActionRowBuilder<TextInputBuilder> {
  const input = new TextInputBuilder()
    .setCustomId(id)
    .setLabel(label)
    .setPlaceholder(placeholder)
    .setStyle(TextInputStyle.Paragraph)
    .setRequired(required);
  if (value.trim()) input.setValue(value.slice(0, 4000));
  return new ActionRowBuilder<TextInputBuilder>().addComponents(input);
}

const MAX_SCRUM_CHOICES = 25;
const EXPIRED_SCRUM_PICKER = "이 선택 메뉴가 만료됐어요. 다시 스크럼 작성을 시작해주세요.";

function parseScrumPickerDate(compact: string): string {
  return compact.slice(0, 4) + "-" + compact.slice(4, 6) + "-" + compact.slice(6);
}

export function buildScrumNextId(projectId: string, yesterdayKey: string, selected: number[]): string {
  const mask = selected.reduce((bits, index) => bits | (1 << index), 0);
  return "project_scrum:next:" + projectId + ":" + yesterdayKey.replaceAll("-", "") + ":" + mask.toString(36);
}

export function parseScrumNextId(customId: string) {
  const match = /^project_scrum:next:([A-Za-z0-9_-]+):(\d{8}):([0-9a-z]{1,5})$/.exec(customId);
  if (!match) return null;
  const mask = Number.parseInt(match[3]!, 36);
  if (mask >= 2 ** MAX_SCRUM_CHOICES) return null;
  const selected = Array.from({ length: MAX_SCRUM_CHOICES }, (_, index) => index)
    .filter((index) => (mask & (1 << index)) !== 0);
  return { projectId: match[1]!, yesterdayKey: parseScrumPickerDate(match[2]!), selected };
}

export function parseScrumDoneSelectId(customId: string) {
  const match = /^project_scrum_done:([A-Za-z0-9_-]+):(\d{8})$/.exec(customId);
  return match ? { projectId: match[1]!, yesterdayKey: parseScrumPickerDate(match[2]!) } : null;
}

export function scrumDonePickerPayload(projectId: string, yesterdayKey: string, items: string[], selected: number[]) {
  const choices = items.slice(0, MAX_SCRUM_CHOICES);
  const selectedChoices = choices.map((_, index) => index).filter((index) => selected.includes(index));
  const menu = new StringSelectMenuBuilder()
    .setCustomId("project_scrum_done:" + projectId + ":" + yesterdayKey.replaceAll("-", ""))
    .setPlaceholder("전날 완료한 TODO를 골라주세요")
    .setMinValues(0)
    .setMaxValues(choices.length)
    .addOptions(choices.map((item, index) => ({
      label: item.slice(0, 100),
      value: String(index),
      default: selectedChoices.includes(index),
    })));
  const next = new ButtonBuilder()
    .setCustomId(buildScrumNextId(projectId, yesterdayKey, selectedChoices))
    .setLabel("다음 (완료 " + selectedChoices.length + "개)")
    .setStyle(ButtonStyle.Primary);
  return {
    content: items.length > MAX_SCRUM_CHOICES
      ? "처음 25개를 선택할 수 있어요. 나머지는 다음 화면에서 직접 수정할 수 있어요."
      : "전날 완료한 일을 선택한 뒤 다음을 눌러주세요.",
    components: [
      new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu),
      new ActionRowBuilder<ButtonBuilder>().addComponents(next),
    ],
  };
}

export function scrumDefaultsFromSelection(
  items: string[],
  selected: number[],
  today: Pick<DailyScrumRecord, "todo" | "did"> | null,
) {
  const did = splitScrumItems(today?.did ?? "");
  const seen = new Set(did.map((item) => item.toLowerCase()));
  const remaining = items.filter((item, index) => {
    if (!selected.includes(index)) return true;
    const key = item.toLowerCase();
    if (!seen.has(key)) {
      did.push(item);
      seen.add(key);
    }
    return false;
  });
  return {
    todo: (today?.todo.trim() ? splitScrumItems(today.todo) : remaining).join("\n"),
    did: did.join("\n"),
  };
}

type ScrumWriter = ButtonInteraction | ChatInputCommandInteraction;

async function showScrumWriteModal(
  interaction: ScrumWriter,
  project: StoredProject,
  defaults: {todo: string; did: string},
  draftOptions: DailyScrumDraftOptions = {},
): Promise<void> {
  let did = defaults.did;
  let didLabel = "오늘 DID (선택)";
  if (!did.trim()) {
    const guildId = interaction.guildId;
    if (!interaction.guild || !guildId || guildId !== project.guildId) {
      await interaction.reply({content: SCRUM_CHANNEL_INACCESSIBLE, ephemeral: true});
      return;
    }
    const draft = await fetchDailyScrumDraft({
      guildId, localProjectId: project.id, userId: interaction.user.id, existingDid: did,
    }, draftOptions);
    did = draft.did;
    if (did.trim()) {
      if (!await canViewScrumChannel(interaction.guild, project, interaction.user)) {
        await interaction.reply({content: SCRUM_CHANNEL_INACCESSIBLE, ephemeral: true});
        return;
      }
      didLabel = draft.truncated ? "오늘 DID (활동 초안 일부)" : "오늘 DID (활동 초안)";
    }
  }
  const modal = new ModalBuilder()
    .setCustomId("project_scrum_write_modal:" + project.id)
    .setTitle("오늘 데일리 스크럼");
  modal.addComponents(
    scrumInput("todo", "오늘 TODO", "줄바꿈 또는 쉼표로 여러 개 입력", defaults.todo, true),
    scrumInput("did", didLabel, "완료한 일", did, false),
  );
  await interaction.showModal(modal);
}

export async function startScrumWriteFlow(
  interaction: ScrumWriter,
  project: StoredProject,
  options: { requireYesterday?: boolean; draft?: DailyScrumDraftOptions } = {},
): Promise<void> {
  if (!interaction.guild || !await canViewScrumChannel(interaction.guild, project, interaction.user)) {
    await interaction.reply({ content: SCRUM_CHANNEL_INACCESSIBLE, ephemeral: true });
    return;
  }
  const now = new Date();
  const yesterday = previousSeoulDateKey(now);
  const record = await getDailyScrumRecord(project.id, interaction.user.id, yesterday);
  const items = splitScrumItems(record?.todo ?? "");
  if (items.length) {
    await interaction.reply({ ...scrumDonePickerPayload(project.id, yesterday, items, []), ephemeral: true });
    return;
  }
  if (options.requireYesterday) {
    await interaction.reply({ content: "전날 완료 처리할 TODO가 없습니다.", ephemeral: true });
    return;
  }
  const today = await getDailyScrumRecord(project.id, interaction.user.id, seoulDateKey(now));
  await showScrumWriteModal(interaction, project, scrumWriteDefaults(today, null, false), options.draft);
}

async function resolveScrumPicker(
  interaction: ButtonInteraction | StringSelectMenuInteraction,
  parsed: { projectId: string; yesterdayKey: string },
) {
  const now = new Date();
  if (parsed.yesterdayKey !== previousSeoulDateKey(now)) return null;
  const project = await findProject(parsed.projectId);
  if (!project || project.guildId !== interaction.guildId || !interaction.guild
    || !await canViewScrumChannel(interaction.guild, project, interaction.user)) return null;
  const record = await getDailyScrumRecord(project.id, interaction.user.id, parsed.yesterdayKey);
  const items = splitScrumItems(record?.todo ?? "");
  return items.length ? { project, items, now } : null;
}

export async function handleProjectScrumSelect(interaction: StringSelectMenuInteraction): Promise<boolean> {
  const parsed = parseScrumDoneSelectId(interaction.customId);
  if (!parsed) return false;
  const picker = await resolveScrumPicker(interaction, parsed);
  if (!picker) {
    await interaction.reply({ content: EXPIRED_SCRUM_PICKER, ephemeral: true });
    return true;
  }

  const selected = interaction.values
    .filter((value) => /^\d{1,2}$/.test(value))
    .map(Number);
  await interaction.update(scrumDonePickerPayload(picker.project.id, parsed.yesterdayKey, picker.items, selected));
  return true;
}

export async function handleProjectScrumButton(interaction: ButtonInteraction, draftOptions: DailyScrumDraftOptions = {}): Promise<boolean> {
  const next = parseScrumNextId(interaction.customId);
  if (next) {
    const picker = await resolveScrumPicker(interaction, next);
    if (!picker) {
      await interaction.reply({ content: EXPIRED_SCRUM_PICKER, ephemeral: true });
      return true;
    }
    const today = await getDailyScrumRecord(picker.project.id, interaction.user.id, seoulDateKey(picker.now));
    await showScrumWriteModal(interaction, picker.project, scrumDefaultsFromSelection(picker.items, next.selected, today), draftOptions);
    return true;
  }
  const parsed = parseProjectScrumId(interaction.customId);
  if (!parsed) return false;

  const project = await findProject(parsed.projectId);
  if (!project || project.guildId !== interaction.guildId || !interaction.guild) {
    await interaction.reply({ content: "연결 정보를 찾을 수 없습니다.", ephemeral: true });
    return true;
  }

  const scrumChannel = await resolveScrumChannel(interaction.guild, project);
  if (!scrumChannel) {
    await interaction.reply({
      content: "스크럼 채널을 찾을 수 없습니다. 관리자에게 자동 복구를 요청해주세요.",
      ephemeral: true,
    });
    return true;
  }

  if (!scrumChannel.permissionsFor(interaction.user)?.has(PermissionFlagsBits.ViewChannel)) {
    await interaction.reply({ content: SCRUM_CHANNEL_INACCESSIBLE, ephemeral: true });
    return true;
  }

  if (parsed.action === "recent") {
    const records = await listDailyScrumRecords(project.id, interaction.user.id, 5);
    await interaction.reply({
      content: `📖 **내 최근 데일리 스크럼**\n\n${recentScrumText(records)}`,
      ephemeral: true,
    });
    return true;
  }

  await startScrumWriteFlow(interaction, project, { requireYesterday: parsed.action === "carry", draft: draftOptions });
  return true;
}

export async function handleProjectScrumModal(interaction: ModalSubmitInteraction): Promise<boolean> {
  const match = /^project_scrum_write_modal:([A-Za-z0-9_-]+)$/.exec(interaction.customId);
  if (!match) return false;

  const project = await findProject(match[1]!);
  if (!project || project.guildId !== interaction.guildId || !interaction.guild) {
    await interaction.reply({ content: "연결 정보를 찾을 수 없습니다.", ephemeral: true });
    return true;
  }

  const todo = interaction.fields.getTextInputValue("todo").trim();
  const did = interaction.fields.getTextInputValue("did").trim();
  await writeScrumRecord(interaction, project, todo, did);
  return true;
}

export async function writeScrumRecord(
  interaction: ChatInputCommandInteraction | ModalSubmitInteraction,
  project: StoredProject,
  todo: string,
  did: string,
): Promise<void> {
  if (!interaction.guild || project.guildId !== interaction.guildId) return;
  await interaction.deferReply({ ephemeral: true });
  if (!splitScrumItems(todo).length) {
    await interaction.editReply("오늘 TODO를 한 개 이상 입력해주세요.");
    return;
  }

  const scrumChannel = await resolveScrumChannel(interaction.guild, project);
  if (!scrumChannel) {
    await interaction.editReply("스크럼 채널을 찾을 수 없습니다. 관리자에게 자동 복구를 요청해주세요.");
    return;
  }
  if (!scrumChannel.permissionsFor(interaction.user)?.has(PermissionFlagsBits.ViewChannel)) {
    await interaction.editReply(SCRUM_CHANNEL_INACCESSIBLE);
    return;
  }

  const now = new Date();
  const today = seoulDateKey(now);
  const existing = await getDailyScrumRecord(project.id, interaction.user.id, today);

  const embed = new EmbedBuilder()
    .setAuthor({
      name: interaction.user.globalName ?? interaction.user.username,
      iconURL: interaction.user.displayAvatarURL(),
    })
    .setTitle(`📋 ${today} 데일리 스크럼`)
    .setFooter({ text: project.name })
    .setTimestamp(now);

  if (did) {
    embed.addFields({
      name: "✅ DID",
      value: formatScrumItems(did).slice(0, 1024),
    });
  }
  embed.addFields({
    name: "🎯 TODO",
    value: formatScrumItems(todo).slice(0, 1024),
  });

  let messageId = existing?.messageId ?? "";
  let updatedExisting = false;

  if (existing?.messageId && existing.channelId === scrumChannel.id) {
    const previousMessage = await scrumChannel.messages.fetch(existing.messageId).catch(() => null);
    if (previousMessage) {
      await previousMessage.edit({ embeds: [embed] });
      messageId = previousMessage.id;
      updatedExisting = true;
    }
  }

  if (!updatedExisting) {
    const message = await scrumChannel.send({ embeds: [embed] });
    messageId = message.id;
  }

  await saveDailyScrumRecord({
    guildId: interaction.guild.id,
    projectId: project.id,
    userId: interaction.user.id,
    date: today,
    todo,
    did,
    channelId: scrumChannel.id,
    messageId,
    updatedAt: now.toISOString(),
  });

  await interaction.editReply(
    updatedExisting
      ? `✅ 오늘 스크럼을 수정했습니다.\n<#${scrumChannel.id}>`
      : `✅ 오늘 스크럼을 기록했습니다.\n<#${scrumChannel.id}>`,
  );
}
