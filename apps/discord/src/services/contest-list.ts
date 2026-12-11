import type { ContestVote } from "./contest-votes.js";
import { resolveContestDeadline, seoulDateKey } from "./contest-time.js";

type ContestListEntry = {
  title: string;
  deadline?: string;
  remainingDays?: number;
};

export function formatContestList(votes: readonly ContestVote[], now = new Date()): string[] {
  const today = seoulDateKey(now);
  const entries: ContestListEntry[] = votes.map((vote) => {
    const resolved = resolveContestDeadline(vote);
    const deadline = isDateKey(resolved.deadlineDate) ? resolved.deadlineDate : undefined;
    return {
      title: vote.title.trim(),
      ...(deadline ? { deadline, remainingDays: daysBetween(today, deadline) } : {}),
    };
  }).filter((entry) => entry.title.length > 0)
    .filter((entry) => entry.remainingDays === undefined || entry.remainingDays >= 0)
    .sort((left, right) => {
      if (left.remainingDays === undefined) return right.remainingDays === undefined ? left.title.localeCompare(right.title, "ko") : 1;
      if (right.remainingDays === undefined) return -1;
      return left.remainingDays - right.remainingDays || left.title.localeCompare(right.title, "ko");
    });

  const seen = new Set<string>();
  return entries.flatMap((entry) => {
    const key = normalizeTitle(entry.title);
    if (!key || seen.has(key)) return [];
    seen.add(key);
    const title = entry.title.replace(/@/gu, "@\u200b");
    if (!entry.deadline || entry.remainingDays === undefined) return [`• ${title} — 마감일 확인 필요`];
    const date = entry.deadline.replace(/-/gu, ".");
    const remaining = entry.remainingDays === 0 ? "D-day" : `D-${entry.remainingDays}`;
    return [`• ${title} — ${date} (${remaining})`];
  });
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

function normalizeTitle(value: string): string {
  return value.normalize("NFKC").toLowerCase()
    .replace(/제\s*\d+\s*회/gu, "")
    .replace(/[\[\](){}<>「」『』【】'"“”‘’·•,:.!?~_\-–—/\\|]/gu, "")
    .replace(/\s+/gu, "").trim();
}
