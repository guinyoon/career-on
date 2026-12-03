import { resolve } from "node:path";
import { readJsonFile, updateJsonFile } from "../storage/atomic-file.js";
import {
  EVENT_MINUTES_MAX,
  EVENT_MINUTES_MIN,
  isTimeChoiceKind,
  type TimeChoiceKind,
} from "./time-picker.js";

/**
 * X-10: small per guild+user defaults so the bot can pre-select what the user picked last time.
 * Stored in `data/ux-preferences.json` with the atomic JSON helpers (P1-K). Best effort:
 * a broken or missing file never blocks a Discord flow, it just means "no remembered value".
 */

export type TimePickerScope = "event" | "task";

export type UxPreference = {
  /** Last quick-pick kind per flow (calendar events vs. task deadlines). */
  timeChoice?: Partial<Record<TimePickerScope, TimeChoiceKind>>;
  /** Default calendar event length in minutes (learned from an explicitly typed end time). */
  eventMinutes?: number;
  /** Last repository side chosen for "GitHub Issue 생성". */
  issueSide?: "frontend" | "backend";
  updatedAt: string;
};

type PreferenceFile = { version: 1; entries: Record<string, UxPreference> };

export type UxPreferenceUpdate = {
  timeChoice?: { scope: TimePickerScope; kind: TimeChoiceKind };
  eventMinutes?: number;
  issueSide?: "frontend" | "backend";
};

/** Upper bound of stored users; the least recently updated entries are dropped first. */
export const MAX_PREFERENCE_ENTRIES = 500;

const ID_PATTERN = /^[0-9A-Za-z_-]{1,40}$/;

function emptyFile(): PreferenceFile {
  return { version: 1, entries: {} };
}

export function preferenceKey(guildId: string, userId: string): string | null {
  if (!ID_PATTERN.test(guildId) || !ID_PATTERN.test(userId)) return null;
  return `${guildId}:${userId}`;
}

function sanitizeEntry(raw: unknown): UxPreference | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  const entry: UxPreference = {
    updatedAt: typeof value.updatedAt === "string" ? value.updatedAt : new Date(0).toISOString(),
  };
  if (value.timeChoice && typeof value.timeChoice === "object") {
    const choices: Partial<Record<TimePickerScope, TimeChoiceKind>> = {};
    for (const scope of ["event", "task"] as const) {
      const kind = (value.timeChoice as Record<string, unknown>)[scope];
      if (isTimeChoiceKind(kind)) choices[scope] = kind;
    }
    if (Object.keys(choices).length) entry.timeChoice = choices;
  }
  if (
    typeof value.eventMinutes === "number"
    && Number.isInteger(value.eventMinutes)
    && value.eventMinutes >= EVENT_MINUTES_MIN
    && value.eventMinutes <= EVENT_MINUTES_MAX
  ) {
    entry.eventMinutes = value.eventMinutes;
  }
  if (value.issueSide === "frontend" || value.issueSide === "backend") entry.issueSide = value.issueSide;
  return entry;
}

function sanitizeFile(raw: unknown): PreferenceFile {
  const file = emptyFile();
  if (!raw || typeof raw !== "object") return file;
  const entries = (raw as { entries?: unknown }).entries;
  if (!entries || typeof entries !== "object") return file;
  for (const [key, value] of Object.entries(entries as Record<string, unknown>)) {
    const [guildId = "", userId = "", extra] = key.split(":");
    if (extra !== undefined || preferenceKey(guildId, userId) !== key) continue;
    const entry = sanitizeEntry(value);
    if (entry) file.entries[key] = entry;
  }
  return file;
}

/** Pure merge used by the store (exported for tests). Keeps at most `limit` entries. */
export function applyPreferenceUpdate(
  file: PreferenceFile,
  key: string,
  update: UxPreferenceUpdate,
  now: Date,
  limit = MAX_PREFERENCE_ENTRIES,
): PreferenceFile {
  const current = file.entries[key] ?? { updatedAt: now.toISOString() };
  const next: UxPreference = { ...current, updatedAt: now.toISOString() };
  if (update.timeChoice) {
    next.timeChoice = { ...(current.timeChoice ?? {}), [update.timeChoice.scope]: update.timeChoice.kind };
  }
  if (
    update.eventMinutes !== undefined
    && Number.isInteger(update.eventMinutes)
    && update.eventMinutes >= EVENT_MINUTES_MIN
    && update.eventMinutes <= EVENT_MINUTES_MAX
  ) {
    next.eventMinutes = update.eventMinutes;
  }
  if (update.issueSide) next.issueSide = update.issueSide;

  const entries: Record<string, UxPreference> = { ...file.entries, [key]: next };
  const keys = Object.keys(entries);
  if (keys.length > limit) {
    keys
      .filter((candidate) => candidate !== key)
      .sort((a, b) => entries[a]!.updatedAt.localeCompare(entries[b]!.updatedAt))
      .slice(0, keys.length - limit)
      .forEach((candidate) => delete entries[candidate]);
  }
  return { version: 1, entries };
}

export class UxPreferenceStore {
  constructor(
    private readonly path = resolve(process.cwd(), "data", "ux-preferences.json"),
    private readonly clock: () => Date = () => new Date(),
  ) {}

  async get(guildId: string | null | undefined, userId: string): Promise<UxPreference | null> {
    const key = guildId ? preferenceKey(guildId, userId) : null;
    if (!key) return null;
    try {
      const file = sanitizeFile(await readJsonFile<unknown>(this.path, emptyFile()));
      return file.entries[key] ?? null;
    } catch {
      return null;
    }
  }

  /** Never throws: a failed write only loses the remembered value. */
  async remember(guildId: string | null | undefined, userId: string, update: UxPreferenceUpdate): Promise<boolean> {
    const key = guildId ? preferenceKey(guildId, userId) : null;
    if (!key) return false;
    try {
      await updateJsonFile<unknown, void>(this.path, emptyFile(), (raw) => ({
        next: applyPreferenceUpdate(sanitizeFile(raw), key, update, this.clock()),
        result: undefined,
      }));
      return true;
    } catch (error) {
      console.warn("UX 기본값 저장 실패", error);
      return false;
    }
  }
}

let defaultStore: UxPreferenceStore | null = null;

/** Store for `data/ux-preferences.json` under the current working directory. */
export function uxPreferences(): UxPreferenceStore {
  defaultStore ??= new UxPreferenceStore();
  return defaultStore;
}
