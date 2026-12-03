import { StringSelectMenuBuilder, StringSelectMenuOptionBuilder } from "discord.js";

/**
 * X-10: date/time quick pick for Discord flows (calendar add/update, Issue + 일정, 작업 마감).
 *
 * Pure and clock-injected: every function takes `now` and computes in Asia/Seoul (UTC+9, no DST).
 * A choice value carries the absolute start minute, so a menu rendered before midnight still means
 * the same time when it is picked after midnight.
 */

export type TimeChoiceKind =
  | "today09"
  | "today18"
  | "tomorrow09"
  | "tomorrow18"
  | "friday18"
  | "nextmon09"
  | "custom";

export const TIME_CHOICE_KINDS: readonly TimeChoiceKind[] = [
  "today09",
  "today18",
  "tomorrow09",
  "tomorrow18",
  "friday18",
  "nextmon09",
  "custom",
];

export type TimeChoice = {
  kind: TimeChoiceKind;
  /** Short menu label, e.g. "내일 09:00". */
  label: string;
  /** Concrete date shown under the label, e.g. "2026-12-03(목) 09:00". Empty for custom. */
  description: string;
  /** Select-menu value: `q:<kind>:<YYYYMMDDHHmm>` or `custom`. */
  value: string;
  /** Modal-friendly text accepted by the existing parser, e.g. "2026-12-03 09:00". Empty for custom. */
  input: string;
  /** Whether this choice is the user's remembered last choice. */
  recent: boolean;
};

export type ParsedTimeChoice =
  | { kind: "custom" }
  | { kind: Exclude<TimeChoiceKind, "custom">; input: string };

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"] as const;

type KstMinute = { year: number; month: number; day: number; hour: number; minute: number; weekday: number };

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

export function kstParts(now: Date): KstMinute {
  const shifted = new Date(now.getTime() + KST_OFFSET_MS);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
    weekday: shifted.getUTCDay(),
  };
}

/** KST wall-clock date `days` after `now`'s KST date, at `hour:00`. Handles month/year rollover. */
function kstDayAt(now: Date, days: number, hour: number): KstMinute {
  const today = kstParts(now);
  const base = new Date(Date.UTC(today.year, today.month - 1, today.day + days, hour, 0));
  return {
    year: base.getUTCFullYear(),
    month: base.getUTCMonth() + 1,
    day: base.getUTCDate(),
    hour,
    minute: 0,
    weekday: base.getUTCDay(),
  };
}

function minuteKey(value: KstMinute): string {
  return `${value.year}${pad2(value.month)}${pad2(value.day)}${pad2(value.hour)}${pad2(value.minute)}`;
}

function inputText(value: KstMinute): string {
  return `${value.year}-${pad2(value.month)}-${pad2(value.day)} ${pad2(value.hour)}:${pad2(value.minute)}`;
}

function displayText(value: KstMinute): string {
  return `${value.year}-${pad2(value.month)}-${pad2(value.day)}(${WEEKDAYS[value.weekday]}) ${pad2(value.hour)}:${pad2(value.minute)}`;
}

function epoch(value: KstMinute): number {
  return Date.UTC(value.year, value.month - 1, value.day, value.hour, value.minute) - KST_OFFSET_MS;
}

/**
 * Common start/deadline choices for the current KST moment.
 *
 * - 오늘 09:00 only between 00:00 and 08:59 (late night / early morning still has "this morning").
 * - 오늘 18:00 only before 18:00.
 * - 금요일 18:00: the coming Friday (Mon-start week, so Fri/Sat/Sun show "다음 주 금요일").
 *   On Friday itself today's 18:00 is already covered by 오늘 18:00, so it points to next week.
 * - 다음 주 월요일 09:00: the first Monday after today.
 * - Duplicates of the same minute are dropped (e.g. Thursday: 내일 18:00 == 금요일 18:00).
 * - The remembered kind (if still offered) moves to the top and is marked "최근". 직접 입력 is always last.
 */
export function timeQuickChoices(now: Date, rememberedKind?: string | null): TimeChoice[] {
  const current = kstParts(now);
  const nowMs = now.getTime();
  const candidates: Array<{ kind: Exclude<TimeChoiceKind, "custom">; label: string; at: KstMinute }> = [];

  if (current.hour < 9) candidates.push({ kind: "today09", label: "오늘 09:00", at: kstDayAt(now, 0, 9) });
  if (current.hour < 18) candidates.push({ kind: "today18", label: "오늘 18:00", at: kstDayAt(now, 0, 18) });
  candidates.push({ kind: "tomorrow09", label: "내일 09:00", at: kstDayAt(now, 1, 9) });
  candidates.push({ kind: "tomorrow18", label: "내일 18:00", at: kstDayAt(now, 1, 18) });

  const daysToFriday = (5 - current.weekday + 7) % 7 || 7;
  const fridayThisWeek = current.weekday >= 1 && current.weekday <= 4;
  candidates.push({
    kind: "friday18",
    label: `${fridayThisWeek ? "이번 주" : "다음 주"} 금요일 18:00`,
    at: kstDayAt(now, daysToFriday, 18),
  });

  const daysToMonday = (1 - current.weekday + 7) % 7 || 7;
  candidates.push({ kind: "nextmon09", label: "다음 주 월요일 09:00", at: kstDayAt(now, daysToMonday, 9) });

  const seen = new Set<string>();
  const choices: TimeChoice[] = [];
  for (const candidate of candidates) {
    if (epoch(candidate.at) <= nowMs) continue;
    const key = minuteKey(candidate.at);
    if (seen.has(key)) continue;
    seen.add(key);
    choices.push({
      kind: candidate.kind,
      label: candidate.label,
      description: displayText(candidate.at),
      value: `q:${candidate.kind}:${key}`,
      input: inputText(candidate.at),
      recent: false,
    });
  }

  choices.sort((a, b) => a.value.slice(-12).localeCompare(b.value.slice(-12)));
  const recentIndex = choices.findIndex((choice) => choice.kind === rememberedKind);
  if (recentIndex > 0) {
    const [recent] = choices.splice(recentIndex, 1);
    choices.unshift(recent!);
  }
  if (recentIndex >= 0) choices[0] = { ...choices[0]!, recent: true };

  choices.push({
    kind: "custom",
    label: "직접 입력",
    description: "예: 내일 14:00 · 12/5 09:30 · 2026-12-05 14:00",
    value: "custom",
    input: "",
    recent: rememberedKind === "custom",
  });
  return choices;
}

/** Parses a select value produced by `timeQuickChoices`. Returns null for anything else. */
export function parseTimeChoiceValue(value: string): ParsedTimeChoice | null {
  if (value === "custom") return { kind: "custom" };
  const match = /^q:(today09|today18|tomorrow09|tomorrow18|friday18|nextmon09):(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(value);
  if (!match) return null;
  const [, kind, year, month, day, hour, minute] = match;
  return {
    kind: kind as Exclude<TimeChoiceKind, "custom">,
    input: `${year}-${month}-${day} ${hour}:${minute}`,
  };
}

export function isTimeChoiceKind(value: unknown): value is TimeChoiceKind {
  return typeof value === "string" && (TIME_CHOICE_KINDS as readonly string[]).includes(value);
}

/** "2026-12-03(목) 14:00" for an ISO instant. */
export function formatKstDateTime(iso: string): string {
  const instant = new Date(iso);
  if (Number.isNaN(instant.getTime())) return "시간 없음";
  return displayText(kstParts(instant));
}

/** "2026-12-03(목) 14:00 ~ 15:00", or both full dates when the range crosses midnight. */
export function formatKstRange(startIso: string, endIso: string): string {
  const start = new Date(startIso);
  const end = new Date(endIso);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return "시간 없음";
  const startParts = kstParts(start);
  const endParts = kstParts(end);
  const sameDay = startParts.year === endParts.year && startParts.month === endParts.month && startParts.day === endParts.day;
  return sameDay
    ? `${displayText(startParts)} ~ ${pad2(endParts.hour)}:${pad2(endParts.minute)}`
    : `${displayText(startParts)} ~ ${displayText(endParts)}`;
}

/** Modal-friendly "YYYY-MM-DD HH:mm" for an ISO instant ("" when invalid). */
export function kstInputText(iso: string): string {
  const instant = new Date(iso);
  if (Number.isNaN(instant.getTime())) return "";
  return inputText(kstParts(instant));
}

/** "1시간", "1시간 30분", "30분". */
export function formatDuration(minutes: number): string {
  const safe = Math.max(0, Math.round(minutes));
  const hours = Math.floor(safe / 60);
  const rest = safe % 60;
  if (hours && rest) return `${hours}시간 ${rest}분`;
  if (hours) return `${hours}시간`;
  return `${rest}분`;
}

export const EVENT_MINUTES_MIN = 15;
export const EVENT_MINUTES_MAX = 12 * 60;
export const DEFAULT_EVENT_MINUTES = 60;

/** Event length in minutes when it is a sensible default to remember (15분 ~ 12시간), otherwise null. */
export function rememberableEventMinutes(startIso: string, endIso: string): number | null {
  const minutes = Math.round((new Date(endIso).getTime() - new Date(startIso).getTime()) / 60_000);
  if (!Number.isFinite(minutes) || minutes < EVENT_MINUTES_MIN || minutes > EVENT_MINUTES_MAX) return null;
  return minutes;
}

/** True when the start is more than 5 minutes in the past (shown as a warning, never blocked). */
export function isPastStart(startIso: string, now: Date): boolean {
  return new Date(startIso).getTime() < now.getTime() - 5 * 60_000;
}

/**
 * Example-rich hint for input the parser could not read. `reason` is the parser's message
 * (e.g. "종료 시간은 시작 시간보다 뒤여야 합니다.").
 */
export function timeInputHint(
  input: { start?: string; end?: string },
  reason: string,
  defaultMinutes = DEFAULT_EVENT_MINUTES,
  includeEndHint = true,
): string {
  const quote = (value: string) => `\`${value.trim().replaceAll("`", "'").slice(0, 60)}\``;
  const typed = [
    input.start?.trim() ? `시작 ${quote(input.start)}` : "",
    input.end?.trim() ? `종료 ${quote(input.end)}` : "",
  ].filter(Boolean).join(" · ");
  const lines = [
    `🤔 날짜·시간을 읽지 못했어요${typed ? ` (${typed})` : ""}.`,
    ...(reason ? [`이유: ${reason}`] : []),
    "",
    "이렇게 입력하면 돼요:",
    "• `내일 14:00` · `오늘 18:30`",
    "• `12/5 09:30` (올해 12월 5일)",
    "• `2026-12-05 14:00`",
    ...(includeEndHint
      ? [`종료는 비우면 시작 + ${formatDuration(defaultMinutes)}, \`16:30\`처럼 시간만 써도 같은 날로 읽어요.`]
      : []),
    "아래 **다시 입력**을 누르면 적은 내용이 그대로 남아 있어요.",
  ];
  return lines.join("\n");
}

/** Select menu for the choices. The remembered option is first and labelled, not pre-selected. */
export function timePickerMenu(customId: string, choices: TimeChoice[], placeholder: string): StringSelectMenuBuilder {
  const recent = choices.find((choice) => choice.recent);
  return new StringSelectMenuBuilder()
    .setCustomId(customId)
    .setPlaceholder((recent ? `${placeholder} · 최근: ${recent.label}` : placeholder).slice(0, 150))
    .setMinValues(1)
    .setMaxValues(1)
    .addOptions(choices.slice(0, 25).map((choice) => {
      const option = new StringSelectMenuOptionBuilder()
        .setLabel(`${choice.recent ? "⭐ " : ""}${choice.label}`.slice(0, 100))
        .setValue(choice.value);
      if (choice.description) option.setDescription(choice.description.slice(0, 100));
      return option;
    }));
}
