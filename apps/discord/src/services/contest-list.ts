import type { ContestVote } from "./contest-votes.js";
import { resolveContestDeadline, seoulDateKey } from "./contest-time.js";

type ContestListEntry = {
  title: string;
  url: string;
  deadline?: string;
  deadlineAt?: string;
  sortAt?: number;
  remainingDays?: number;
};

export function formatContestList(votes: readonly ContestVote[], now = new Date()): string[] {
  const today = seoulDateKey(now);
  const entries: ContestListEntry[] = votes.map((vote) => {
    const resolved = resolveContestDeadline(vote);
    const deadline = isDateKey(resolved.deadlineDate) ? resolved.deadlineDate : undefined;
    const deadlineAt = typeof vote.deadlineAt === "string" && Number.isFinite(Date.parse(vote.deadlineAt))
      ? vote.deadlineAt
      : undefined;
    const exactTime = deadlineAt ? Date.parse(deadlineAt) : undefined;
    const dateEnd = deadline ? Date.parse(`${deadline}T23:59:59+09:00`) : undefined;
    return {
      title: vote.title.trim(),
      url: vote.url,
      ...(deadline ? { deadline, remainingDays: daysBetween(today, deadline) } : {}),
      ...(deadlineAt ? { deadlineAt } : {}),
      ...(exactTime !== undefined ? { sortAt: exactTime } : dateEnd !== undefined ? { sortAt: dateEnd } : {}),
    };
  }).filter((entry) => entry.title.length > 0)
    .filter((entry) => entry.sortAt !== undefined ? entry.sortAt >= now.getTime() : entry.remainingDays === undefined || entry.remainingDays >= 0)
    .sort((left, right) => {
      if (left.sortAt === undefined) return right.sortAt === undefined ? left.title.localeCompare(right.title, "ko") : 1;
      if (right.sortAt === undefined) return -1;
      return left.sortAt - right.sortAt || left.title.localeCompare(right.title, "ko");
    });

  const seen = new Set<string>();
  return entries.flatMap((entry) => {
    const key = normalizeUrl(entry.url);
    if (!key || seen.has(key)) return [];
    seen.add(key);
    const title = entry.title.replace(/@/gu, "@\u200b");
    if (!entry.deadline || entry.remainingDays === undefined) return [`• ${title} — 마감일 확인 필요`];
    const date = entry.deadline.replace(/-/gu, ".");
    const time = entry.deadlineAt ? ` ${formatKstTime(Date.parse(entry.deadlineAt))} KST` : "";
    const remaining = entry.remainingDays === 0 ? "D-day" : `D-${entry.remainingDays}`;
    return [`• ${title} — ${date}${time} (${remaining})`];
  });
}

function formatKstTime(timestamp: number): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Seoul", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).format(timestamp);
}

function isDateKey(value?: string): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/u.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function daysBetween(from: string, to: string): number {
  const parse = (value: string) => {
    const [year, month, day] = value.split("-").map(Number);
    return Date.UTC(year!, month! - 1, day!);
  };
  return Math.round((parse(to) - parse(from)) / 86_400_000);
}

function normalizeUrl(value: string): string {
  try {
    const url = new URL(value);
    url.hash = "";
    for (const key of [...url.searchParams.keys()]) {
      if (/^(utm_[a-z]+|fbclid|gclid)$/iu.test(key)) url.searchParams.delete(key);
    }
    return url.href;
  } catch {
    return value.trim();
  }
}
