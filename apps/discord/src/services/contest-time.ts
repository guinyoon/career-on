const DAY_MS = 86_400_000;
export const CONTEST_MINIMUM_REMAINING_TIME_MS = DAY_MS;

export type ContestDeadlineSource = {
  period?: string;
  deadlineDate?: string;
  deadlineAt?: string;
  status?: string;
  initialDeadlineDays?: number;
  createdAt?: string;
};

/** Publication requires an explicit, parseable deadline; missing dates remain collected for review, not posted. */
export function hasKnownContestDeadline(contest: ContestDeadlineSource): boolean {
  return deadlineInstant(contest) !== null;
}

/** A known contest deadline is inclusive: a date-only deadline stays open through Seoul midnight. */
export function isContestDeadlinePassed(contest: ContestDeadlineSource, now = new Date()): boolean {
  if (contest.status && /(?:마감|종료|접수\s*완료|접수\s*종료|D\s*\+\s*\d+)/iu.test(contest.status)
      && !/마감\s*임박/iu.test(contest.status)) return true;
  const deadlineAt = deadlineInstant(contest);
  return deadlineAt !== null && now.getTime() >= deadlineAt;
}

/** Skip notices that are technically open but leave less than one full day to act. */
export function isContestDeadlineTooClose(
  contest: ContestDeadlineSource,
  now = new Date(),
  minimumRemainingMs = CONTEST_MINIMUM_REMAINING_TIME_MS,
): boolean {
  const deadlineAt = deadlineInstant(contest);
  return deadlineAt !== null && deadlineAt >= now.getTime() && deadlineAt - now.getTime() < minimumRemainingMs;
}

/** Server-side guard for buttons; UI-disabled components are never an authorization boundary. */
export function contestActionHoldReason(contest: ContestDeadlineSource, now = new Date()): "deadline_passed" | "deadline_unverified" | "deadline_too_close" | null {
  if (isContestDeadlinePassed(contest, now)) return "deadline_passed";
  if (!hasKnownContestDeadline(contest)) return "deadline_unverified";
  if (isContestDeadlineTooClose(contest, now, CONTEST_MINIMUM_REMAINING_TIME_MS)) return "deadline_too_close";
  return null;
}

function parseDateTime(raw: string): number | null {
  const dateOnly = raw.match(/^(\d{4}-\d{2}-\d{2})$/u);
  if (dateOnly) return dateKeyToUtc(dateOnly[1]!) === null ? null : Date.parse(`${dateOnly[1]}T23:59:59.999+09:00`);
  const local = raw.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/u);
  if (local) {
    if (dateKeyToUtc(local[1]!) === null || Number(local[2]) > 23 || Number(local[3]) > 59 || Number(local[4] ?? 0) > 59) return null;
    return Date.parse(`${local[1]}T${local[2]}:${local[3]}:${local[4] ?? "00"}+09:00`);
  }
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

function deadlineInstant(contest: ContestDeadlineSource): number | null {
  const rawAt = contest.deadlineAt?.trim();
  if (rawAt) {
    const parsed = parseDateTime(rawAt);
    if (parsed !== null) return parsed;
  }
  const dateKey = resolveContestDeadline(contest).deadlineDate;
  if (!dateKey || dateKeyToUtc(dateKey) === null) return null;

  const period = contest.period ?? "";
  const lastDate = periodDateMatches(period).at(-1);
  if (lastDate) {
    const afterDate = period.slice(lastDate.index + lastDate.length);
    const time = afterDate.match(/(오전|오후)?\s*(\d{1,2})(?::(\d{2})(?::(\d{2}))?|시(?:\s*(\d{1,2})분?)?)/u);
    if (time) {
      let hour = Number(time[2]);
      const minute = Number(time[3] ?? time[5] ?? 0);
      const second = Number(time[4] ?? 0);
      if (time[1] && (hour < 1 || hour > 12)) return null;
      if (time[1] === "오전" && hour === 12) hour = 0;
      if (time[1] === "오후" && hour < 12) hour += 12;
      if (hour > 23 || minute > 59 || second > 59) return null;
      return Date.parse(`${dateKey}T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:${String(second).padStart(2, "0")}+09:00`);
    }
  }
  return Date.parse(`${dateKey}T23:59:59.999+09:00`);
}

export function seoulDateKey(date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function dateKeyToUtc(dateKey: string): number | null {
  const match = dateKey.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!year || !month || !day) return null;
  const value = Date.UTC(year, month - 1, day);
  const check = new Date(value);
  return check.getUTCFullYear() === year && check.getUTCMonth() === month - 1 && check.getUTCDate() === day
    ? value : null;
}

function addDays(dateKey: string, days: number): string | undefined {
  const base = dateKeyToUtc(dateKey);
  if (base === null) return undefined;
  return new Date(base + days * DAY_MS).toISOString().slice(0, 10);
}

function explicitDeadline(period?: string): string | undefined {
  if (!period) return undefined;
  return periodDateMatches(period).at(-1)?.dateKey;
}

function periodDateMatches(period: string): Array<{ index: number; length: number; dateKey: string }> {
  const matches: Array<{ index: number; length: number; dateKey: string }> = [];
  for (const match of period.matchAll(/(?:(20)?(\d{2})[.\-/](\d{1,2})[.\-/](\d{1,2}))/gu)) {
    const year = Number(match[1] ? `${match[1]}${match[2]}` : `20${match[2]}`);
    const month = Number(match[3]);
    const day = Number(match[4]);
    const dateKey = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    if (dateKeyToUtc(dateKey) !== null) matches.push({ index: match.index ?? 0, length: match[0].length, dateKey });
  }
  for (const match of period.matchAll(/(20\d{2})\s*년\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일?/gu)) {
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const dateKey = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    if (dateKeyToUtc(dateKey) !== null) matches.push({ index: match.index ?? 0, length: match[0].length, dateKey });
  }
  return matches.sort((a, b) => a.index - b.index);
}

export function resolveContestDeadline<T extends ContestDeadlineSource>(contest: T): T & { deadlineDate?: string } {
  if (contest.deadlineDate) return contest;

  const explicit = explicitDeadline(contest.period);
  if (explicit) return { ...contest, deadlineDate: explicit };

  if (!contest.createdAt) return contest;
  const createdDate = new Date(contest.createdAt);
  if (Number.isNaN(createdDate.getTime())) return contest;
  const createdDateKey = seoulDateKey(createdDate);

  if (contest.initialDeadlineDays !== undefined) {
    const deadlineDate = addDays(createdDateKey, contest.initialDeadlineDays);
    return deadlineDate ? { ...contest, deadlineDate } : contest;
  }

  if (/D-DAY/i.test(contest.period ?? "")) {
    return { ...contest, deadlineDate: createdDateKey };
  }

  const dDayText = contest.period?.match(/\bD-(\d+)\b/i)?.[1];
  if (!dDayText) return contest;

  const deadlineDate = addDays(createdDateKey, Number(dDayText));
  return deadlineDate ? { ...contest, deadlineDate } : contest;
}
