import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  EmbedBuilder,
  type ButtonInteraction,
  type Guild,
  type TextChannel,
} from "discord.js";
import type { ContestApplicationSchedule } from "./contest-schedule-store.js";
import { SQLiteContestScheduleStore } from "./contest-schedule-store.js";

export const SHARED_SCHEDULE_CHANNEL_NAME = "📅・일정";
export const SHARED_SCHEDULE_CHANNEL_MARKER = "guinyoon-shared-contest-calendar:v1";
const PANEL_MARKER = "GUINYOON_SHARED_CONTEST_CALENDAR_V1";

export async function ensureSharedScheduleChannel(guild: Guild, preferredCategoryId?: string): Promise<TextChannel> {
  const channels = await guild.channels.fetch();
  const current = [...channels.values()].find((channel) => channel?.type === ChannelType.GuildText
    && channel.topic === SHARED_SCHEDULE_CHANNEL_MARKER);
  const category = (preferredCategoryId ? channels.get(preferredCategoryId) : undefined)
    ?? [...channels.values()].find((channel) => channel?.type === ChannelType.GuildCategory && channel.name === "🏆 공모전");
  let categoryId = category?.type === ChannelType.GuildCategory ? category.id : undefined;
  let categoryPosition = category?.type === ChannelType.GuildCategory ? category.position : 0;
  if (!categoryId) {
    const createdCategory = await guild.channels.create({ name: "🏆 공모전", type: ChannelType.GuildCategory,
      reason: "공용 공모전 일정 공간" });
    categoryId = createdCategory.id;
    categoryPosition = createdCategory.position;
  }
  if (current?.type === ChannelType.GuildText) {
    if (current.parentId !== categoryId) await current.setParent(categoryId, { lockPermissions: true, reason: "공용 일정 채널로 이동" });
    if (current.name !== SHARED_SCHEDULE_CHANNEL_NAME) await current.setName(SHARED_SCHEDULE_CHANNEL_NAME, "공용 일정 채널로 정리");
    const firstCategoryPosition = categoryPosition + 1;
    if (current.position !== firstCategoryPosition) await current.setPosition(firstCategoryPosition, { reason: "공모전 카테고리 상단에 일정 배치" });
    return current;
  }

  // Adopt the single legacy project calendar only when it is empty. Never move old project notes silently.
  const legacy = [...channels.values()].filter((channel): channel is TextChannel => channel?.type === ChannelType.GuildText
    && /^career-project-workflow:[A-Za-z0-9_-]+:calendar$/u.test(channel.topic ?? ""));
  if (legacy.length === 1) {
    const last = await legacy[0]!.messages.fetch({ limit: 1 }).catch(() => null);
    if (last?.size === 0) {
      await legacy[0]!.setParent(categoryId, { lockPermissions: true, reason: "빈 프로젝트 일정 채널을 공용 일정으로 전환" });
      await legacy[0]!.setName(SHARED_SCHEDULE_CHANNEL_NAME, "공용 일정 채널로 전환");
      await legacy[0]!.setTopic(SHARED_SCHEDULE_CHANNEL_MARKER, "공용 일정 채널");
      const firstCategoryPosition = categoryPosition + 1;
      await legacy[0]!.setPosition(firstCategoryPosition, { reason: "공모전 카테고리 상단에 일정 배치" });
      return legacy[0]!;
    }
  }
  const created = await guild.channels.create({ name: SHARED_SCHEDULE_CHANNEL_NAME, type: ChannelType.GuildText,
    parent: categoryId, topic: SHARED_SCHEDULE_CHANNEL_MARKER, reason: "공용 공모전 일정 채널" });
  const firstCategoryPosition = categoryPosition + 1;
  if (created.position !== firstCategoryPosition) await created.setPosition(firstCategoryPosition, { reason: "공모전 카테고리 상단에 일정 배치" });
  return created;
}

export async function refreshSharedSchedulePanel(channel: TextChannel, store: SQLiteContestScheduleStore, now = new Date()): Promise<void> {
  const month = seoulMonthKey(now);
  const payload = {
    embeds: [scheduleCalendarEmbed(store.list(channel.guildId), month, now, true)],
    components: scheduleMonthControls(month),
  };
  const pinned = await channel.messages.fetchPinned().catch(() => null);
  const existing = pinned?.find((message) => message.embeds.some((embed) => embed.footer?.text === PANEL_MARKER));
  if (existing) await existing.edit(payload);
  else {
    const message = await channel.send(payload);
    await message.pin().catch(() => undefined);
  }
}

export function scheduleCalendarEmbed(
  entries: ContestApplicationSchedule[], month: string, now = new Date(), pinned = false,
): EmbedBuilder {
  const parsed = parseMonth(month) ?? parseMonth(seoulMonthKey(now))!;
  const [year, monthNumber] = parsed;
  const firstWeekday = (new Date(Date.UTC(year, monthNumber - 1, 1)).getUTCDay() + 6) % 7;
  const monthDays = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const eventsByDay = new Set(entries.flatMap((entry) => entry.deadlineDate?.startsWith(month) ? [Number(entry.deadlineDate.slice(-2))] : []));
  const cells = Array.from({ length: 42 }, (_, index) => {
    const day = index - firstWeekday + 1;
    if (day < 1 || day > monthDays) return "  ";
    return `${eventsByDay.has(day) ? "•" : " "}${String(day).padStart(2, " ")}`;
  });
  const grid = ["월 화 수 목 금 토 일", ...Array.from({ length: 6 }, (_, week) => cells.slice(week * 7, week * 7 + 7).join(" "))].join("\n");
  const monthlyEntries = entries.filter((entry) => entry.deadlineDate?.startsWith(month));
  const list = monthlyEntries.length
    ? monthlyEntries.slice(0, 12).map((entry) => `• ${entry.deadlineDate!.slice(5).replace("-", "/")} 마감 · [${safeTitle(entry.title)}](${entry.url})`).join("\n")
    : "이번 달에 등록된 지원 마감이 없습니다.";
  const unknownDates = entries.filter((entry) => !entry.deadlineDate).slice(0, 5);
  const unknown = unknownDates.length ? `\n\n**날짜 확인 필요**\n${unknownDates.map((entry) => `• ${safeTitle(entry.title)}`).join("\n")}` : "";
  return new EmbedBuilder()
    .setTitle(`📅 ${year}년 ${monthNumber}월 공모전 일정`)
    .setDescription(`\`\`\`text\n${grid}\n\`\`\`\n${list}${unknown}`)
    .setFooter({ text: pinned ? PANEL_MARKER : "지원 등록한 공모전의 마감 일정 · /schedule 행사이름으로 조회" });
}

export function scheduleMonthControls(month: string): ActionRowBuilder<ButtonBuilder>[] {
  const parsed = parseMonth(month);
  if (!parsed) return [];
  const [year, monthNumber] = parsed;
  const previous = monthKey(year, monthNumber - 1);
  const next = monthKey(year, monthNumber + 1);
  return [new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(`schedule:month:${previous}`).setLabel("이전 달").setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`schedule:month:${seoulMonthKey(new Date())}`).setLabel("이번 달").setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId(`schedule:month:${next}`).setLabel("다음 달").setStyle(ButtonStyle.Secondary),
  )];
}

export async function handleScheduleMonthButton(interaction: ButtonInteraction, store: SQLiteContestScheduleStore): Promise<boolean> {
  const match = /^schedule:month:(\d{4}-\d{2})$/u.exec(interaction.customId);
  if (!match?.[1]) return false;
  const month = parseMonth(match[1]) ? match[1] : seoulMonthKey(new Date());
  await interaction.update({ embeds: [scheduleCalendarEmbed(store.list(interaction.guildId ?? ""), month, new Date(), true)], components: scheduleMonthControls(month) });
  return true;
}

export function findScheduleEntries(entries: ContestApplicationSchedule[], query: string): ContestApplicationSchedule[] {
  const normalized = normalize(query);
  return entries.filter((entry) => normalize(entry.title).includes(normalized)).slice(0, 8);
}

export function formatScheduleEntry(entry: ContestApplicationSchedule): string {
  const deadline = entry.deadlineDate ? `마감 **${entry.deadlineDate}**` : "마감 날짜 **확인 필요**";
  const exact = entry.deadlineAt ? ` · 시각 ${entry.deadlineAt}` : "";
  const result = entry.outcome
    ? `\n내가 기록한 결과: ${entry.outcome.status === "waiting" ? "심사 결과 대기" : entry.outcome.status === "awarded" ? "수상" : "미선정"}${entry.outcome.evidenceUrl ? ` · 근거 ${entry.outcome.evidenceUrl}` : ""}`
    : "\n심사 결과: 아직 기록되지 않음";
  const submission = entry.submission?.status === "receipt_linked"
    ? `\n접수 증빙 링크: 사용자가 입력 (${entry.submission.receiptUrl}; 접수 여부 미검증)`
    : "\n접수 상태: 사용자가 지원 완료로 표시; 접수증빙은 아직 연결되지 않음";
  return `**[${safeTitle(entry.title)}](${entry.url})**\n${deadline}${exact} · 신청 등록 ${new Date(entry.appliedAt).toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul" })}${entry.host ? ` · 주최 ${safeTitle(entry.host)}` : ""}${submission}${result}`;
}

export function seoulMonthKey(date: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit" }).format(date);
}

function parseMonth(value: string): [number, number] | null {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/u.exec(value);
  return match ? [Number(match[1]), Number(match[2])] : null;
}

function monthKey(year: number, month: number): string {
  const date = new Date(Date.UTC(year, month - 1, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

function normalize(value: string): string {
  return value.normalize("NFKC").toLowerCase().replace(/[\s\p{P}\p{S}]/gu, "");
}

function safeTitle(value: string): string { return value.replace(/[\\[\]()<>`\n\r]/gu, " ").slice(0, 180); }
