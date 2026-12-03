import { randomUUID } from "node:crypto";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonInteraction,
  ButtonStyle,
  EmbedBuilder,
  ModalBuilder,
  ModalSubmitInteraction,
  StringSelectMenuBuilder,
  StringSelectMenuInteraction,
  StringSelectMenuOptionBuilder,
  TextInputBuilder,
  TextInputStyle,
} from "discord.js";
import { config } from "../../config.js";
import { findProject } from "../projects.js";
import { GitHubWebhookService } from "../github.js";
import { GitHubScheduleSyncService } from "../github-schedule-sync.js";
import {
  DEFAULT_EVENT_MINUTES,
  formatDuration,
  formatKstRange,
  isPastStart,
  kstInputText,
  parseTimeChoiceValue,
  rememberableEventMinutes,
  timeInputHint,
  timePickerMenu,
  timeQuickChoices,
} from "../../ux/time-picker.js";
import { uxPreferences } from "../../ux/preferences.js";
import { CalendarStateStore } from "./calendar-state.js";
import { GoogleCalendarService, type CalendarEventInput, type CalendarEventPatch, type CalendarEventRef } from "./google-calendar.js";

export type CalendarAction = "add" | "view" | "update" | "delete" | "issue";
export type CalendarEventSelectAction = "update" | "delete";

type CalendarEventOptionSource = {
  id?: string | null;
  summary?: string | null;
  start?: {
    dateTime?: string | null;
    date?: string | null;
  } | null;
  end?: {
    dateTime?: string | null;
    date?: string | null;
  } | null;
};

type CalendarSelectionSession = {
  projectId: string;
  eventId: string;
  action: CalendarEventSelectAction;
  expiresAt: number;
  /** X-10: current values of the selected event, used to prefill the update modal after a quick pick. */
  defaults?: { title: string; start: string; end: string };
};

const CALENDAR_SELECTION_TTL_MS = 10 * 60 * 1000;
const calendarSelectionSessions = new Map<string, CalendarSelectionSession>();

export function parseCalendarCustomId(customId: string): { action: CalendarAction; projectId: string } | null {
  const match = /^calendar:(add|view|update|delete|issue):([A-Za-z0-9_-]+)$/.exec(customId);
  return match ? { action: match[1] as CalendarAction, projectId: match[2]! } : null;
}

export function parseCalendarEventSelectId(customId: string): { action: CalendarEventSelectAction; projectId: string } | null {
  const match = /^calendar_event:(update|delete):([A-Za-z0-9_-]+)$/.exec(customId);
  return match ? { action: match[1] as CalendarEventSelectAction, projectId: match[2]! } : null;
}

export function parseCalendarDeleteDecisionId(customId: string): { decision: "confirm" | "cancel"; token: string } | null {
  const match = /^calendar_delete_(confirm|cancel):([A-Za-z0-9]+)$/.exec(customId);
  return match ? { decision: match[1] as "confirm" | "cancel", token: match[2]! } : null;
}

export function parseCalendarIssueRepositorySelectId(customId: string): string | null {
  const match = /^calendar_issue_repo:([A-Za-z0-9_-]+)$/.exec(customId);
  return match?.[1] ?? null;
}

export function parseRepositorySide(value: string): "frontend" | "backend" {
  const normalized = value.trim().toLowerCase();
  if (normalized === "frontend" || normalized === "backend") return normalized;
  throw new Error("repository는 frontend 또는 backend로 입력해주세요.");
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function kstParts(now: Date): { year: number; month: number; day: number } {
  const shifted = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
  };
}

function isValidCalendarDate(year: number, month: number, day: number, hour: number, minute: number): boolean {
  if (!Number.isInteger(year) || year < 1970 || year > 9999) return false;
  if (!Number.isInteger(month) || month < 1 || month > 12) return false;
  if (!Number.isInteger(day) || day < 1) return false;
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) return false;
  if (!Number.isInteger(minute) || minute < 0 || minute > 59) return false;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return day <= daysInMonth;
}

function formatKst(year: number, month: number, day: number, hour: number, minute: number): string {
  if (!isValidCalendarDate(year, month, day, hour, minute)) {
    throw new Error("올바른 날짜/시간을 입력해주세요.");
  }
  return `${year}-${pad2(month)}-${pad2(day)}T${pad2(hour)}:${pad2(minute)}:00+09:00`;
}

function formatKstInstant(date: Date): string {
  const shifted = new Date(date.getTime() + 9 * 60 * 60 * 1000);
  return formatKst(
    shifted.getUTCFullYear(),
    shifted.getUTCMonth() + 1,
    shifted.getUTCDate(),
    shifted.getUTCHours(),
    shifted.getUTCMinutes(),
  );
}

function formatKstInput(date: Date): string {
  const shifted = new Date(date.getTime() + 9 * 60 * 60 * 1000);
  return `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())} ${pad2(shifted.getUTCHours())}:${pad2(shifted.getUTCMinutes())}`;
}

function eventInputDateTime(value?: string | null, date?: string | null): string {
  if (value) {
    const instant = new Date(value);
    if (!Number.isNaN(instant.getTime())) return formatKstInput(instant);
  }
  if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) return `${date} 09:00`;
  return "";
}

export function parseKstDateTime(value: string, now = new Date()): string {
  const input = value.trim();
  const current = kstParts(now);

  const full = /^(\d{4})-(\d{1,2})-(\d{1,2})\s+(\d{1,2}):(\d{2})$/.exec(input);
  if (full) {
    return formatKst(Number(full[1]), Number(full[2]), Number(full[3]), Number(full[4]), Number(full[5]));
  }

  const monthDay = /^(\d{1,2})\/(\d{1,2})\s+(\d{1,2}):(\d{2})$/.exec(input);
  if (monthDay) {
    return formatKst(current.year, Number(monthDay[1]), Number(monthDay[2]), Number(monthDay[3]), Number(monthDay[4]));
  }

  const relative = /^(오늘|내일)\s+(\d{1,2}):(\d{2})$/.exec(input);
  if (relative) {
    const baseUtc = Date.UTC(current.year, current.month - 1, current.day + (relative[1] === "내일" ? 1 : 0));
    const base = new Date(baseUtc);
    return formatKst(base.getUTCFullYear(), base.getUTCMonth() + 1, base.getUTCDate(), Number(relative[2]), Number(relative[3]));
  }

  throw new Error("날짜는 `내일 14:00`, `9/3 14:00`, `2026-09-03 14:00` 형식으로 입력해주세요.");
}

export function resolveCalendarRange(
  startText: string,
  endText: string,
  now = new Date(),
  defaultMinutes = DEFAULT_EVENT_MINUTES,
): { start: string; end: string } {
  const start = parseKstDateTime(startText, now);
  const endInput = endText.trim();
  let end: string;

  if (!endInput) {
    end = formatKstInstant(new Date(new Date(start).getTime() + defaultMinutes * 60 * 1000));
  } else if (/^\d{1,2}:\d{2}$/.test(endInput)) {
    const startDate = start.slice(0, 10);
    end = parseKstDateTime(`${startDate} ${endInput}`, now);
  } else {
    end = parseKstDateTime(endInput, now);
  }

  if (new Date(end).getTime() <= new Date(start).getTime()) {
    throw new Error("종료 시간은 시작 시간보다 뒤여야 합니다.");
  }

  return { start, end };
}

function eventStartDescription(event: CalendarEventOptionSource): string {
  if (event.start?.dateTime) {
    const instant = new Date(event.start.dateTime);
    if (!Number.isNaN(instant.getTime())) {
      const shifted = new Date(instant.getTime() + 9 * 60 * 60 * 1000);
      return `${shifted.getUTCMonth() + 1}/${shifted.getUTCDate()} ${pad2(shifted.getUTCHours())}:${pad2(shifted.getUTCMinutes())}`;
    }
  }

  const date = /^(\d{4})-(\d{2})-(\d{2})$/.exec(event.start?.date ?? "");
  if (date) return `${Number(date[2])}/${Number(date[3])} 하루 종일`;
  return "시간 없음";
}

function truncateDiscordText(value: string, maxLength: number): string {
  const normalized = value.trim() || "제목 없음";
  return normalized.length <= maxLength ? normalized : `${normalized.slice(0, maxLength - 1)}…`;
}

export function calendarEventSelectOptions(events: CalendarEventOptionSource[]): Array<{
  label: string;
  description: string;
  value: string;
}> {
  return events
    .filter((event): event is CalendarEventOptionSource & { id: string } => Boolean(event.id))
    .slice(0, 25)
    .map((event) => ({
      label: truncateDiscordText(event.summary ?? "제목 없음", 100),
      description: truncateDiscordText(eventStartDescription(event), 100),
      value: event.id,
    }));
}

export function calendarEventEditDefaults(event: CalendarEventOptionSource): {
  title: string;
  start: string;
  end: string;
} {
  const start = eventInputDateTime(event.start?.dateTime, event.start?.date);
  let end = eventInputDateTime(event.end?.dateTime, event.end?.date);
  if (!end && start) {
    const parsedStart = parseKstDateTime(start);
    end = formatKstInput(new Date(new Date(parsedStart).getTime() + 60 * 60 * 1000));
  }
  return {
    title: event.summary?.trim() || "제목 없음",
    start,
    end,
  };
}

function clearExpiredCalendarSelections(now = Date.now()): void {
  for (const [token, session] of calendarSelectionSessions) {
    if (session.expiresAt <= now) calendarSelectionSessions.delete(token);
  }
}

export function createCalendarSelectionSession(
  projectId: string,
  eventId: string,
  action: CalendarEventSelectAction,
  now = Date.now(),
): string {
  clearExpiredCalendarSelections(now);
  const token = randomUUID().replaceAll("-", "").slice(0, 24);
  calendarSelectionSessions.set(token, {
    projectId,
    eventId,
    action,
    expiresAt: now + CALENDAR_SELECTION_TTL_MS,
  });
  return token;
}

export function getCalendarSelectionSession(token: string, now = Date.now()): CalendarSelectionSession | null {
  clearExpiredCalendarSelections(now);
  const session = calendarSelectionSessions.get(token);
  if (!session || session.expiresAt <= now) {
    calendarSelectionSessions.delete(token);
    return null;
  }
  return { ...session };
}

function removeCalendarSelectionSession(token: string): void {
  calendarSelectionSessions.delete(token);
}

export function calendarPanelDescription(calendarUrl?: string): string {
  return [
    "프로젝트 일정을 이설에서 바로 관리합니다.",
    "`일정 추가` · `일정 보기` · `일정 수정` · `일정 삭제` · `GitHub Issue 생성`",
    calendarUrl ? `[Google Calendar 열기](${calendarUrl})` : "Google Calendar OAuth 설정이 필요합니다.",
  ].join("\n");
}

export function calendarPanel(projectId: string, calendarUrl?: string) {
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(`calendar:add:${projectId}`).setLabel("일정 추가").setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId(`calendar:view:${projectId}`).setLabel("일정 보기").setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`calendar:update:${projectId}`).setLabel("일정 수정").setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`calendar:delete:${projectId}`).setLabel("일정 삭제").setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId(`calendar:issue:${projectId}`).setLabel("GitHub Issue 생성").setStyle(ButtonStyle.Success),
  );
  return {
    embeds: [new EmbedBuilder().setTitle("📅 프로젝트 일정").setDescription(calendarPanelDescription(calendarUrl))],
    components: [row],
  };
}

/** Calendar operations the Discord flows use. `GoogleCalendarService` satisfies it; tests inject a stub. */
export type CalendarPort = {
  createEvent(calendarId: string, input: CalendarEventInput): Promise<CalendarEventRef>;
  updateEvent(calendarId: string, eventId: string, input: CalendarEventPatch): Promise<CalendarEventRef>;
  deleteEvent(calendarId: string, eventId: string): Promise<void>;
  getEvent(calendarId: string, eventId: string): Promise<CalendarEventOptionSource>;
  listEvents(calendarId: string): Promise<CalendarEventOptionSource[]>;
};

function defaultCalendarService(): CalendarPort {
  return new GoogleCalendarService(config.googleClientId, config.googleClientSecret, config.googleRefreshToken, config.googleRedirectUri);
}

let calendarFactory: () => CalendarPort = defaultCalendarService;

/** Test seam (no network in tests). Call without an argument to restore the Google client. */
export function setCalendarServiceFactoryForTests(factory?: () => CalendarPort): void {
  calendarFactory = factory ?? defaultCalendarService;
}

function calendarService(): CalendarPort {
  return calendarFactory();
}

// ---------------------------------------------------------------------------------------------
// X-10: short-lived sessions for "시간 수정" (fix after write) and "다시 입력" (retry after a parse error).
// In memory on purpose: they only bridge a few clicks. After a restart the buttons answer "만료".

const CALENDAR_UX_TTL_MS = 30 * 60 * 1000;

class TtlSessions<T extends object> {
  private readonly items = new Map<string, T & { expiresAt: number }>();

  constructor(private readonly ttlMs: number) {}

  create(value: T, now = Date.now()): string {
    this.sweep(now);
    const token = randomUUID().replaceAll("-", "").slice(0, 24);
    this.items.set(token, { ...value, expiresAt: now + this.ttlMs });
    return token;
  }

  get(token: string, now = Date.now()): T | null {
    this.sweep(now);
    const item = this.items.get(token);
    if (!item) return null;
    const { expiresAt: _expiresAt, ...value } = item;
    return value as unknown as T;
  }

  replace(token: string, value: T, now = Date.now()): void {
    this.items.set(token, { ...value, expiresAt: now + this.ttlMs });
  }

  private sweep(now: number): void {
    for (const [token, item] of this.items) {
      if (item.expiresAt <= now) this.items.delete(token);
    }
  }
}

type CalendarFixSession = {
  projectId: string;
  eventId: string;
  summary: string;
  start: string;
  end: string;
};

type CalendarRetryFlow = "add" | "issue" | "update" | "fix";

type CalendarRetrySession = {
  flow: CalendarRetryFlow;
  projectId: string;
  side?: "frontend" | "backend";
  /** Selection token (update) or fix token (fix). */
  refToken?: string;
  values: { title?: string; body?: string; start: string; end: string };
};

const calendarFixSessions = new TtlSessions<CalendarFixSession>(CALENDAR_UX_TTL_MS);
const calendarRetrySessions = new TtlSessions<CalendarRetrySession>(CALENDAR_UX_TTL_MS);

export function createCalendarFixSession(session: CalendarFixSession, now = Date.now()): string {
  return calendarFixSessions.create(session, now);
}

export function getCalendarFixSession(token: string, now = Date.now()): CalendarFixSession | null {
  return calendarFixSessions.get(token, now);
}

export function createCalendarRetrySession(session: CalendarRetrySession, now = Date.now()): string {
  return calendarRetrySessions.create(session, now);
}

export function getCalendarRetrySession(token: string, now = Date.now()): CalendarRetrySession | null {
  return calendarRetrySessions.get(token, now);
}

function setCalendarSelectionDefaults(token: string, defaults: { title: string; start: string; end: string }): void {
  const session = calendarSelectionSessions.get(token);
  if (session) session.defaults = defaults;
}

export type CalendarTimeFlow = "add" | "issue_frontend" | "issue_backend" | "update";

export function parseCalendarTimeSelectId(customId: string): { flow: CalendarTimeFlow; id: string } | null {
  const match = /^calendar_time:(add|issue_frontend|issue_backend|update):([A-Za-z0-9_-]+)$/.exec(customId);
  return match ? { flow: match[1] as CalendarTimeFlow, id: match[2]! } : null;
}

export function parseCalendarFixId(customId: string): string | null {
  return /^calendar_fix:([A-Za-z0-9]+)$/.exec(customId)?.[1] ?? null;
}

export function parseCalendarRetryId(customId: string): string | null {
  return /^calendar_retry:([A-Za-z0-9]+)$/.exec(customId)?.[1] ?? null;
}

type ResolvedRange = { ok: true; range: { start: string; end: string } } | { ok: false; reason: string };

function tryResolveRange(startText: string, endText: string, now: Date, defaultMinutes: number): ResolvedRange {
  try {
    return { ok: true, range: resolveCalendarRange(startText, endText, now, defaultMinutes) };
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : "알 수 없는 형식입니다." };
  }
}

async function rememberedEventPreference(guildId: string | null, userId: string) {
  const preference = await uxPreferences().get(guildId, userId);
  return {
    minutes: preference?.eventMinutes ?? DEFAULT_EVENT_MINUTES,
    timeKind: preference?.timeChoice?.event,
    issueSide: preference?.issueSide,
  };
}

/** Learn the default event length only from an end time the user actually typed. */
async function rememberTypedLength(guildId: string | null, userId: string, endText: string, range: { start: string; end: string }) {
  if (!endText.trim()) return;
  const minutes = rememberableEventMinutes(range.start, range.end);
  if (minutes !== null) await uxPreferences().remember(guildId, userId, { eventMinutes: minutes });
}



/** Success reply: what was written, how the time was read, and a one-click "시간 수정". */
export function calendarResultMessage(
  headline: string,
  range: { start: string; end: string },
  fixToken: string | null,
  now = new Date(),
) {
  const content = [
    headline,
    `📅 ${formatKstRange(range.start, range.end)}로 등록했어요.`,
    isPastStart(range.start, now) ? "⚠️ 이미 지난 시간이에요. 맞는지 확인해주세요." : "",
    fixToken ? "시간이 다르게 들어갔다면 **시간 수정**을 눌러 바로 고칠 수 있어요." : "",
  ].filter(Boolean).join("\n");
  const components = fixToken
    ? [new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId(`calendar_fix:${fixToken}`).setLabel("시간 수정").setEmoji("✏️").setStyle(ButtonStyle.Secondary),
    )]
    : [];
  return { content, components };
}

/** Parse-error reply: example-rich hint plus "다시 입력" that reopens the modal with what was typed. */
export function calendarRetryMessage(
  input: { start?: string; end?: string },
  reason: string,
  retryToken: string,
  defaultMinutes = DEFAULT_EVENT_MINUTES,
) {
  return {
    content: timeInputHint(input, reason, defaultMinutes),
    components: [new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId(`calendar_retry:${retryToken}`).setLabel("다시 입력").setEmoji("✏️").setStyle(ButtonStyle.Primary),
    )],
  };
}

export function calendarTimePickerPayload(
  flow: CalendarTimeFlow,
  id: string,
  now: Date,
  rememberedKind?: string | null,
  intro = "언제 시작하나요? 고르면 제목만 적으면 돼요. 다른 시간은 **직접 입력**을 골라주세요.",
) {
  const menu = timePickerMenu(`calendar_time:${flow}:${id}`, timeQuickChoices(now, rememberedKind), "시작 시간 선택");
  return {
    content: intro,
    components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu)],
  };
}

function endPlaceholder(defaultMinutes: number): string {
  return `비우면 시작 + ${formatDuration(defaultMinutes)} · 예: 16:30`;
}

function prefilledTextInput(
  id: string,
  label: string,
  placeholder: string,
  value: string,
  required = true,
  style = TextInputStyle.Short,
) {
  const input = new TextInputBuilder()
    .setCustomId(id)
    .setLabel(label)
    .setPlaceholder(placeholder)
    .setRequired(required)
    .setStyle(style);
  if (value) input.setValue(value.slice(0, 4000));
  return new ActionRowBuilder<TextInputBuilder>().addComponents(input);
}

export function calendarIssueRepositorySelect(
  projectId: string,
  rememberedSide?: "frontend" | "backend",
): ActionRowBuilder<StringSelectMenuBuilder> {
  const sides = [
    new StringSelectMenuOptionBuilder().setLabel("Frontend").setValue("frontend").setDescription("Frontend 저장소에 Issue 생성"),
    new StringSelectMenuOptionBuilder().setLabel("Backend").setValue("backend").setDescription("Backend 저장소에 Issue 생성"),
  ];
  if (rememberedSide === "backend") sides.reverse();
  if (rememberedSide) sides[0]!.setLabel(`⭐ ${rememberedSide === "frontend" ? "Frontend" : "Backend"}`);
  const menu = new StringSelectMenuBuilder()
    .setCustomId(`calendar_issue_repo:${projectId}`)
    .setPlaceholder(rememberedSide
      ? `Issue를 만들 저장소 선택 · 최근: ${rememberedSide === "frontend" ? "Frontend" : "Backend"}`
      : "Issue를 만들 저장소 선택")
    .setMinValues(1)
    .setMaxValues(1)
    .addOptions(...sides);
  return new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu);
}

export function calendarIssueModal(
  projectId: string,
  side: "frontend" | "backend",
  values: { title?: string; body?: string; start?: string; end?: string } = {},
  defaultMinutes = DEFAULT_EVENT_MINUTES,
): ModalBuilder {
  const modal = new ModalBuilder()
    .setCustomId(`calendar_issue_modal:${projectId}:${side}`)
    .setTitle(`${side === "frontend" ? "Frontend" : "Backend"} Issue + 일정`);
  modal.addComponents(
    prefilledTextInput("title", "Issue 제목", "예: 로그인 API 구현", values.title ?? ""),
    prefilledTextInput("body", "Issue 내용", "완료 조건/작업 내용", values.body ?? "", true, TextInputStyle.Paragraph),
    prefilledTextInput("start", "시작", "예: 내일 14:00 · 12/5 09:30", values.start ?? ""),
    prefilledTextInput("end", "종료 (선택)", endPlaceholder(defaultMinutes), values.end ?? "", false),
  );
  return modal;
}

export function calendarAddModal(
  projectId: string,
  values: { title?: string; start?: string; end?: string } = {},
  defaultMinutes = DEFAULT_EVENT_MINUTES,
): ModalBuilder {
  return new ModalBuilder()
    .setCustomId(`calendar_add_modal:${projectId}`)
    .setTitle("일정 추가")
    .addComponents(
      prefilledTextInput("title", "일정 제목", "예: 로그인 API 완료", values.title ?? ""),
      prefilledTextInput("start", "시작", "예: 내일 14:00 · 12/5 09:30", values.start ?? ""),
      prefilledTextInput("end", "종료 (선택)", endPlaceholder(defaultMinutes), values.end ?? "", false),
    );
}

export function calendarUpdateModal(
  selectionToken: string,
  values: { title: string; start: string; end: string },
  defaultMinutes = DEFAULT_EVENT_MINUTES,
): ModalBuilder {
  return new ModalBuilder()
    .setCustomId(`calendar_update_selected_modal:${selectionToken}`)
    .setTitle("일정 수정")
    .addComponents(
      prefilledTextInput("title", "일정 제목", "예: 로그인 API 완료", values.title),
      prefilledTextInput("start", "시작", "예: 내일 14:00 · 12/5 09:30", values.start),
      prefilledTextInput("end", "종료 (선택)", endPlaceholder(defaultMinutes), values.end, false),
    );
}

export function calendarFixModal(
  fixToken: string,
  values: { start: string; end: string },
  defaultMinutes = DEFAULT_EVENT_MINUTES,
): ModalBuilder {
  return new ModalBuilder()
    .setCustomId(`calendar_fix_modal:${fixToken}`)
    .setTitle("시간 수정")
    .addComponents(
      prefilledTextInput("start", "시작", "예: 내일 14:00 · 12/5 09:30", values.start),
      prefilledTextInput("end", "종료 (선택)", endPlaceholder(defaultMinutes), values.end, false),
    );
}

/** Start/end text for the update modal after a quick pick: new start, original length kept. */
export function quickPickUpdateValues(
  defaults: { title: string; start: string; end: string },
  pickedStart: string,
  defaultMinutes = DEFAULT_EVENT_MINUTES,
): { title: string; start: string; end: string } {
  let minutes = defaultMinutes;
  try {
    const previous = resolveCalendarRange(defaults.start, defaults.end);
    minutes = Math.round((new Date(previous.end).getTime() - new Date(previous.start).getTime()) / 60_000);
  } catch {
    // keep the default length
  }
  const start = parseKstDateTime(pickedStart);
  return {
    title: defaults.title,
    start: pickedStart,
    end: kstInputText(new Date(new Date(start).getTime() + minutes * 60_000).toISOString()),
  };
}

async function showEventSelect(interaction: ButtonInteraction, projectId: string, calendarId: string, action: CalendarEventSelectAction) {
  await interaction.deferReply({ ephemeral: true });
  const events = await calendarService().listEvents(calendarId);
  const eligible = events.filter((event): event is typeof event & { id: string } => Boolean(event.id)).slice(0, 25);
  const displayOptions = calendarEventSelectOptions(eligible);
  if (eligible.length === 0 || displayOptions.length === 0) {
    await interaction.editReply("선택할 예정 일정이 없습니다.");
    return;
  }

  const options = displayOptions.map((option, index) =>
    new StringSelectMenuOptionBuilder()
      .setLabel(option.label)
      .setDescription(option.description)
      .setValue(createCalendarSelectionSession(projectId, eligible[index]!.id, action)),
  );

  const menu = new StringSelectMenuBuilder()
    .setCustomId(`calendar_event:${action}:${projectId}`)
    .setPlaceholder(action === "update" ? "수정할 일정 선택" : "삭제할 일정 선택")
    .setMinValues(1)
    .setMaxValues(1)
    .addOptions(...options);

  await interaction.editReply({
    content: action === "update" ? "수정할 일정을 선택해주세요." : "삭제할 일정을 선택해주세요.",
    components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu)],
  });
}

async function handleDeleteDecision(interaction: ButtonInteraction, decision: "confirm" | "cancel", token: string): Promise<boolean> {
  const session = getCalendarSelectionSession(token);
  if (!session || session.action !== "delete") {
    await interaction.reply({ content: "선택 시간이 만료되었습니다. 다시 일정을 선택해주세요.", ephemeral: true });
    return true;
  }

  const project = await findProject(session.projectId);
  if (!project || project.guildId !== interaction.guildId || !project.calendarId) {
    await interaction.reply({ content: "프로젝트 Calendar 연결 정보를 찾을 수 없습니다.", ephemeral: true });
    return true;
  }

  if (decision === "cancel") {
    removeCalendarSelectionSession(token);
    await interaction.reply({ content: "일정 삭제를 취소했습니다.", ephemeral: true });
    return true;
  }

  await interaction.deferReply({ ephemeral: true });
  const service = calendarService();
  const event = await service.getEvent(project.calendarId, session.eventId);
  await service.deleteEvent(project.calendarId, session.eventId);
  removeCalendarSelectionSession(token);
  await interaction.editReply(`✅ **${event.summary ?? "일정"}** 삭제 완료`);
  return true;
}

const EXPIRED_FIX_TEXT = "수정할 수 있는 시간이 지났어요. 일정 패널의 **일정 수정**을 이용해주세요.";
const EXPIRED_RETRY_TEXT = "입력 시간이 지났어요. 일정 패널에서 다시 시작해주세요.";

async function handleFixButton(interaction: ButtonInteraction, token: string): Promise<boolean> {
  const session = getCalendarFixSession(token);
  const project = session ? await findProject(session.projectId) : null;
  if (!session || !project || project.guildId !== interaction.guildId || !project.calendarId) {
    await interaction.reply({ content: EXPIRED_FIX_TEXT, ephemeral: true });
    return true;
  }
  const preference = await rememberedEventPreference(interaction.guildId, interaction.user.id);
  await interaction.showModal(calendarFixModal(
    token,
    { start: kstInputText(session.start), end: kstInputText(session.end) },
    preference.minutes,
  ));
  return true;
}

async function handleRetryButton(interaction: ButtonInteraction, token: string): Promise<boolean> {
  const session = getCalendarRetrySession(token);
  const project = session ? await findProject(session.projectId) : null;
  if (!session || !project || project.guildId !== interaction.guildId || !project.calendarId) {
    await interaction.reply({ content: EXPIRED_RETRY_TEXT, ephemeral: true });
    return true;
  }
  const { minutes } = await rememberedEventPreference(interaction.guildId, interaction.user.id);
  const values = session.values;

  if (session.flow === "add") {
    await interaction.showModal(calendarAddModal(project.id, values, minutes));
    return true;
  }
  if (session.flow === "issue" && session.side) {
    await interaction.showModal(calendarIssueModal(project.id, session.side, values, minutes));
    return true;
  }
  if (session.flow === "update" && session.refToken && getCalendarSelectionSession(session.refToken)) {
    await interaction.showModal(calendarUpdateModal(
      session.refToken,
      { title: values.title ?? "", start: values.start, end: values.end },
      minutes,
    ));
    return true;
  }
  if (session.flow === "fix" && session.refToken && getCalendarFixSession(session.refToken)) {
    await interaction.showModal(calendarFixModal(session.refToken, { start: values.start, end: values.end }, minutes));
    return true;
  }
  await interaction.reply({ content: EXPIRED_RETRY_TEXT, ephemeral: true });
  return true;
}

export async function handleCalendarButton(interaction: ButtonInteraction): Promise<boolean> {
  const deleteDecision = parseCalendarDeleteDecisionId(interaction.customId);
  if (deleteDecision) return handleDeleteDecision(interaction, deleteDecision.decision, deleteDecision.token);

  const fixToken = parseCalendarFixId(interaction.customId);
  if (fixToken) return handleFixButton(interaction, fixToken);

  const retryToken = parseCalendarRetryId(interaction.customId);
  if (retryToken) return handleRetryButton(interaction, retryToken);

  const parsed = parseCalendarCustomId(interaction.customId);
  if (!parsed) return false;
  const project = await findProject(parsed.projectId);
  if (!project || project.guildId !== interaction.guildId) {
    await interaction.reply({ content: "프로젝트 정보를 찾을 수 없습니다.", ephemeral: true });
    return true;
  }
  if (!project.calendarId) {
    await interaction.reply({ content: "Google Calendar OAuth 설정이 필요합니다.", ephemeral: true });
    return true;
  }
  if (parsed.action === "add") {
    const preference = await rememberedEventPreference(interaction.guildId, interaction.user.id);
    await interaction.reply({
      ...calendarTimePickerPayload("add", project.id, new Date(), preference.timeKind),
      ephemeral: true,
    });
    return true;
  }
  if (parsed.action === "update" || parsed.action === "delete") {
    await showEventSelect(interaction, project.id, project.calendarId, parsed.action);
    return true;
  }
  if (parsed.action === "issue") {
    const preference = await rememberedEventPreference(interaction.guildId, interaction.user.id);
    await interaction.reply({
      content: "GitHub Issue를 생성할 저장소를 선택해주세요.",
      components: [calendarIssueRepositorySelect(project.id, preference.issueSide)],
      ephemeral: true,
    });
    return true;
  }
  await interaction.deferReply({ ephemeral: true });
  const events = await calendarService().listEvents(project.calendarId);
  const lines = events.slice(0, 10).map((event) => `• **${event.summary ?? "제목 없음"}**\n  ${eventStartDescription(event)}`);
  await interaction.editReply(lines.length ? lines.join("\n") : "예정된 일정이 없습니다.");
  return true;
}

async function handleTimeSelect(
  interaction: StringSelectMenuInteraction,
  flow: CalendarTimeFlow,
  id: string,
): Promise<boolean> {
  const choice = parseTimeChoiceValue(interaction.values[0] ?? "");
  if (!choice) {
    await interaction.reply({ content: "선택을 읽지 못했어요. 다시 골라주세요.", ephemeral: true });
    return true;
  }
  const preference = await rememberedEventPreference(interaction.guildId, interaction.user.id);
  const start = choice.kind === "custom" ? "" : choice.input;

  if (flow === "update") {
    const session = getCalendarSelectionSession(id);
    const project = session ? await findProject(session.projectId) : null;
    if (!session || session.action !== "update" || !session.defaults || !project || project.guildId !== interaction.guildId) {
      await interaction.reply({ content: "선택 시간이 만료되었습니다. 다시 일정을 선택해주세요.", ephemeral: true });
      return true;
    }
    const values = choice.kind === "custom"
      ? session.defaults
      : quickPickUpdateValues(session.defaults, start, preference.minutes);
    await interaction.showModal(calendarUpdateModal(id, values, preference.minutes));
  } else {
    const project = await findProject(id);
    if (!project || project.guildId !== interaction.guildId || !project.calendarId) {
      await interaction.reply({ content: "프로젝트 Calendar 연결 정보를 찾을 수 없습니다.", ephemeral: true });
      return true;
    }
    if (flow === "add") {
      await interaction.showModal(calendarAddModal(project.id, { start }, preference.minutes));
    } else {
      const side = flow === "issue_frontend" ? "frontend" : "backend";
      await interaction.showModal(calendarIssueModal(project.id, side, { start }, preference.minutes));
    }
  }

  await uxPreferences().remember(interaction.guildId, interaction.user.id, {
    timeChoice: { scope: "event", kind: choice.kind },
  });
  return true;
}

export async function handleCalendarSelect(interaction: StringSelectMenuInteraction): Promise<boolean> {
  const timeSelect = parseCalendarTimeSelectId(interaction.customId);
  if (timeSelect) return handleTimeSelect(interaction, timeSelect.flow, timeSelect.id);

  const issueProjectId = parseCalendarIssueRepositorySelectId(interaction.customId);
  if (issueProjectId) {
    const project = await findProject(issueProjectId);
    if (!project || project.guildId !== interaction.guildId || !project.calendarId) {
      await interaction.reply({ content: "프로젝트 Calendar 연결 정보를 찾을 수 없습니다.", ephemeral: true });
      return true;
    }
    const side = parseRepositorySide(interaction.values[0] ?? "");
    const preference = await rememberedEventPreference(interaction.guildId, interaction.user.id);
    await interaction.update(calendarTimePickerPayload(
      side === "frontend" ? "issue_frontend" : "issue_backend",
      project.id,
      new Date(),
      preference.timeKind,
      `**${side === "frontend" ? "Frontend" : "Backend"}** 저장소에 Issue를 만들어요. 일정 시작 시간을 골라주세요.`,
    ));
    await uxPreferences().remember(interaction.guildId, interaction.user.id, { issueSide: side });
    return true;
  }

  const parsed = parseCalendarEventSelectId(interaction.customId);
  if (!parsed) return false;
  const project = await findProject(parsed.projectId);
  if (!project || project.guildId !== interaction.guildId || !project.calendarId) {
    await interaction.reply({ content: "프로젝트 Calendar 연결 정보를 찾을 수 없습니다.", ephemeral: true });
    return true;
  }

  const token = interaction.values[0] ?? "";
  const session = getCalendarSelectionSession(token);
  if (!session || session.projectId !== project.id || session.action !== parsed.action) {
    await interaction.reply({ content: "선택 시간이 만료되었습니다. 다시 일정을 선택해주세요.", ephemeral: true });
    return true;
  }

  if (parsed.action === "update") {
    await interaction.deferReply({ ephemeral: true });
    const event = await calendarService().getEvent(project.calendarId, session.eventId);
    const defaults = calendarEventEditDefaults(event);
    setCalendarSelectionDefaults(token, defaults);
    const preference = await rememberedEventPreference(interaction.guildId, interaction.user.id);
    let current = "";
    try {
      const range = resolveCalendarRange(defaults.start, defaults.end);
      current = ` · 지금 ${formatKstRange(range.start, range.end)}`;
    } catch {
      // all-day or missing times: show the title only
    }
    await interaction.editReply(calendarTimePickerPayload(
      "update",
      token,
      new Date(),
      preference.timeKind,
      `**${defaults.title}**${current}\n새 시작 시간을 고르세요. 길이는 그대로 유지돼요. 제목·시간을 직접 고치려면 **직접 입력**.`,
    ));
    return true;
  }

  const event = await calendarService().getEvent(project.calendarId, session.eventId);
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`calendar_delete_confirm:${token}`)
      .setLabel("삭제")
      .setStyle(ButtonStyle.Danger),
    new ButtonBuilder()
      .setCustomId(`calendar_delete_cancel:${token}`)
      .setLabel("취소")
      .setStyle(ButtonStyle.Secondary),
  );
  await interaction.reply({
    content: `**${event.summary ?? "제목 없음"}** 일정을 삭제할까요?`,
    components: [row],
    ephemeral: true,
  });
  return true;
}

async function replyRetry(
  interaction: ModalSubmitInteraction,
  session: CalendarRetrySession,
  reason: string,
  defaultMinutes: number,
): Promise<true> {
  const token = createCalendarRetrySession(session);
  await interaction.reply({
    ...calendarRetryMessage({ start: session.values.start, end: session.values.end }, reason, token, defaultMinutes),
    ephemeral: true,
  });
  return true;
}

async function handleFixModal(interaction: ModalSubmitInteraction, token: string): Promise<boolean> {
  const session = getCalendarFixSession(token);
  const project = session ? await findProject(session.projectId) : null;
  if (!session || !project || project.guildId !== interaction.guildId || !project.calendarId) {
    await interaction.reply({ content: EXPIRED_FIX_TEXT, ephemeral: true });
    return true;
  }
  const now = new Date();
  const { minutes } = await rememberedEventPreference(interaction.guildId, interaction.user.id);
  const startText = interaction.fields.getTextInputValue("start");
  const endText = interaction.fields.getTextInputValue("end");
  const resolved = tryResolveRange(startText, endText, now, minutes);
  if (!resolved.ok) {
    return replyRetry(interaction, { flow: "fix", projectId: project.id, refToken: token, values: { start: startText, end: endText } }, resolved.reason, minutes);
  }

  await interaction.deferReply({ ephemeral: true });
  await calendarService().updateEvent(project.calendarId, session.eventId, {
    start: resolved.range.start,
    end: resolved.range.end,
  });
  calendarFixSessions.replace(token, { ...session, ...resolved.range });
  await interaction.editReply(calendarResultMessage(`✅ **${session.summary}** 시간 수정 완료`, resolved.range, token, now));
  return true;
}

export async function handleCalendarModal(interaction: ModalSubmitInteraction): Promise<boolean> {
  const fix = /^calendar_fix_modal:([A-Za-z0-9]+)$/.exec(interaction.customId);
  if (fix) return handleFixModal(interaction, fix[1]!);

  const now = new Date();
  const selectedUpdate = /^calendar_update_selected_modal:([A-Za-z0-9]+)$/.exec(interaction.customId);
  if (selectedUpdate) {
    const token = selectedUpdate[1]!;
    const session = getCalendarSelectionSession(token);
    if (!session || session.action !== "update") {
      await interaction.reply({ content: "선택 시간이 만료되었습니다. 다시 일정을 선택해주세요.", ephemeral: true });
      return true;
    }
    const project = await findProject(session.projectId);
    if (!project || project.guildId !== interaction.guildId || !project.calendarId) {
      await interaction.reply({ content: "프로젝트 Calendar 연결 정보를 찾을 수 없습니다.", ephemeral: true });
      return true;
    }

    const { minutes } = await rememberedEventPreference(interaction.guildId, interaction.user.id);
    const title = interaction.fields.getTextInputValue("title").trim();
    const startText = interaction.fields.getTextInputValue("start");
    const endText = interaction.fields.getTextInputValue("end");
    const resolved = tryResolveRange(startText, endText, now, minutes);
    if (!resolved.ok) {
      return replyRetry(interaction, {
        flow: "update",
        projectId: project.id,
        refToken: token,
        values: { title, start: startText, end: endText },
      }, resolved.reason, minutes);
    }

    await interaction.deferReply({ ephemeral: true });
    const metadata = { iseolProjectId: project.id, source: "discord" };
    await calendarService().updateEvent(project.calendarId, session.eventId, {
      summary: title,
      start: resolved.range.start,
      end: resolved.range.end,
      metadata,
    });
    removeCalendarSelectionSession(token);
    const fixToken = createCalendarFixSession({
      projectId: project.id,
      eventId: session.eventId,
      summary: title,
      ...resolved.range,
    });
    await interaction.editReply(calendarResultMessage(`✅ **${title}** 일정 수정 완료`, resolved.range, fixToken, now));
    return true;
  }

  const issue = /^calendar_issue_modal:([A-Za-z0-9_-]+):(frontend|backend)$/.exec(interaction.customId);
  if (issue) {
    const project = await findProject(issue[1]!);
    if (!project || project.guildId !== interaction.guildId || !project.calendarId) {
      await interaction.reply({ content: "프로젝트 Calendar 연결 정보를 찾을 수 없습니다.", ephemeral: true });
      return true;
    }

    const side = parseRepositorySide(issue[2]!);
    const repository = project[side];
    const { minutes } = await rememberedEventPreference(interaction.guildId, interaction.user.id);
    const title = interaction.fields.getTextInputValue("title").trim();
    const body = interaction.fields.getTextInputValue("body").trim();
    const startText = interaction.fields.getTextInputValue("start");
    const endText = interaction.fields.getTextInputValue("end");
    const resolved = tryResolveRange(startText, endText, now, minutes);
    if (!resolved.ok) {
      return replyRetry(interaction, {
        flow: "issue",
        projectId: project.id,
        side,
        values: { title, body, start: startText, end: endText },
      }, resolved.reason, minutes);
    }
    await interaction.deferReply({ ephemeral: true });
    const github = new GitHubWebhookService(config.githubToken);
    const repositoryName = `${repository.owner}/${repository.repo}`;
    const linked = await new GitHubScheduleSyncService(calendarService(), new CalendarStateStore()).createLinkedIssue(
      project.id,
      project.calendarId,
      repositoryName,
      { title, body, start: resolved.range.start, end: resolved.range.end },
      { createIssue: (_repository, issueTitle, issueBody) => github.createIssue(repository, issueTitle, issueBody) },
    );
    const fixToken = createCalendarFixSession({
      projectId: project.id,
      eventId: linked.eventId,
      summary: `[Issue #${linked.issueNumber}] ${title}`,
      ...resolved.range,
    });
    await rememberTypedLength(interaction.guildId, interaction.user.id, endText, resolved.range);
    await interaction.editReply(calendarResultMessage(
      `✅ GitHub Issue #${linked.issueNumber} + Google Calendar 일정 생성 완료\n${linked.issueUrl}`,
      resolved.range,
      fixToken,
      now,
    ));
    return true;
  }

  const add = /^calendar_add_modal:([A-Za-z0-9_-]+)$/.exec(interaction.customId);
  if (!add) return false;
  const project = await findProject(add[1]!);
  if (!project || project.guildId !== interaction.guildId || !project.calendarId) {
    await interaction.reply({ content: "프로젝트 Calendar 연결 정보를 찾을 수 없습니다.", ephemeral: true });
    return true;
  }

  const { minutes } = await rememberedEventPreference(interaction.guildId, interaction.user.id);
  const title = interaction.fields.getTextInputValue("title").trim();
  const startText = interaction.fields.getTextInputValue("start");
  const endText = interaction.fields.getTextInputValue("end");
  const resolved = tryResolveRange(startText, endText, now, minutes);
  if (!resolved.ok) {
    return replyRetry(interaction, {
      flow: "add",
      projectId: project.id,
      values: { title, start: startText, end: endText },
    }, resolved.reason, minutes);
  }
  await interaction.deferReply({ ephemeral: true });
  const metadata = { iseolProjectId: project.id, source: "discord" };
  const created = await calendarService().createEvent(project.calendarId, {
    summary: title,
    start: resolved.range.start,
    end: resolved.range.end,
    metadata,
  });
  const fixToken = createCalendarFixSession({
    projectId: project.id,
    eventId: created.id,
    summary: title,
    ...resolved.range,
  });
  await rememberTypedLength(interaction.guildId, interaction.user.id, endText, resolved.range);
  await interaction.editReply(calendarResultMessage(`✅ **${title}** 일정 추가 완료`, resolved.range, fixToken, now));
  return true;
}
