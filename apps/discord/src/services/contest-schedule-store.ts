import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { isIP } from "node:net";
import { z } from "zod";

export interface ContestApplicationSchedule {
  guildId: string;
  contestId: string;
  ownerId: string;
  title: string;
  url: string;
  host?: string;
  deadlineDate?: string;
  deadlineAt?: string;
  appliedAt: number;
  outcome?: ContestOutcome;
  submission?: ContestSubmission;
}

export interface ContestSubmission {
  status: "owner_reported" | "receipt_linked";
  receiptUrl?: string;
  recordedAt: number;
}

export type ContestOutcomeStatus = "waiting" | "awarded" | "not_selected";

export interface ContestOutcome {
  status: ContestOutcomeStatus;
  evidenceUrl?: string;
  recordedAt: number;
}

const inputSchema = z.object({
  guildId: z.string().trim().min(1).max(120),
  contestId: z.string().trim().min(1).max(120),
  ownerId: z.string().trim().min(1).max(120),
  title: z.string().trim().min(2).max(300),
  url: z.string().url().max(2048),
  host: z.string().trim().max(300).optional(),
  deadlineDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/u).optional(),
  deadlineAt: z.string().trim().max(120).optional(),
  appliedAt: z.number().int().positive().optional(),
}).strict();

const outcomeInputSchema = z.object({
  guildId: z.string().trim().min(1).max(120),
  contestId: z.string().trim().min(1).max(120),
  ownerId: z.string().trim().min(1).max(120),
  status: z.enum(["waiting", "awarded", "not_selected"]),
  evidenceUrl: z.string().url().max(2048).optional(),
}).strict();

const receiptInputSchema = z.object({
  guildId: z.string().trim().min(1).max(120),
  contestId: z.string().trim().min(1).max(120),
  ownerId: z.string().trim().min(1).max(120),
  receiptUrl: z.string().url().max(2048),
}).strict();

/** Durable list of contests the founder has marked as applied; it contains no Discord message bodies. */
export class SQLiteContestScheduleStore {
  private readonly db: DatabaseSync;

  constructor(path = "data/contest-schedule.sqlite") {
    const absolutePath = resolve(path);
    mkdirSync(dirname(absolutePath), { recursive: true });
    this.db = new DatabaseSync(absolutePath);
    this.db.exec(`
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS contest_applications (
        guild_id TEXT NOT NULL,
        contest_id TEXT NOT NULL,
        owner_id TEXT NOT NULL,
        title TEXT NOT NULL,
        url TEXT NOT NULL,
        host TEXT,
        deadline_date TEXT,
        deadline_at TEXT,
        applied_at INTEGER NOT NULL,
        PRIMARY KEY (guild_id, contest_id, owner_id)
      );
      CREATE INDEX IF NOT EXISTS idx_contest_applications_calendar
        ON contest_applications(guild_id, deadline_date, title);
      CREATE TABLE IF NOT EXISTS contest_outcomes (
        guild_id TEXT NOT NULL,
        contest_id TEXT NOT NULL,
        owner_id TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('waiting', 'awarded', 'not_selected')),
        evidence_url TEXT,
        recorded_at INTEGER NOT NULL,
        PRIMARY KEY (guild_id, contest_id, owner_id),
        FOREIGN KEY (guild_id, contest_id, owner_id)
          REFERENCES contest_applications(guild_id, contest_id, owner_id) ON DELETE CASCADE
      );
      CREATE TABLE IF NOT EXISTS contest_submission_receipts (
        guild_id TEXT NOT NULL,
        contest_id TEXT NOT NULL,
        owner_id TEXT NOT NULL,
        receipt_url TEXT NOT NULL,
        recorded_at INTEGER NOT NULL,
        PRIMARY KEY (guild_id, contest_id, owner_id),
        FOREIGN KEY (guild_id, contest_id, owner_id)
          REFERENCES contest_applications(guild_id, contest_id, owner_id) ON DELETE CASCADE
      );
    `);
  }

  register(input: Omit<ContestApplicationSchedule, "appliedAt"> & { appliedAt?: number }): ContestApplicationSchedule {
    const value = inputSchema.parse(input);
    this.db.prepare(`INSERT INTO contest_applications
      (guild_id, contest_id, owner_id, title, url, host, deadline_date, deadline_at, applied_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(guild_id, contest_id, owner_id) DO NOTHING`)
      .run(value.guildId, value.contestId, value.ownerId, value.title, value.url, value.host ?? null,
        value.deadlineDate ?? null, value.deadlineAt ?? null, value.appliedAt ?? Date.now());
    return this.get(value.guildId, value.contestId, value.ownerId)!;
  }

  get(guildId: string, contestId: string, ownerId: string): ContestApplicationSchedule | null {
    const row = this.db.prepare(`SELECT guild_id, contest_id, owner_id, title, url, host,
      deadline_date, deadline_at, applied_at FROM contest_applications
      WHERE guild_id = ? AND contest_id = ? AND owner_id = ?`).get(guildId, contestId, ownerId) as ScheduleRow | undefined;
    if (!row) return null;
    const outcome = this.db.prepare(`SELECT status, evidence_url, recorded_at FROM contest_outcomes
      WHERE guild_id = ? AND contest_id = ? AND owner_id = ?`).get(guildId, contestId, ownerId) as OutcomeRow | undefined;
    const receipt = this.db.prepare(`SELECT receipt_url, recorded_at FROM contest_submission_receipts
      WHERE guild_id = ? AND contest_id = ? AND owner_id = ?`).get(guildId, contestId, ownerId) as ReceiptRow | undefined;
    return fromRow(row, outcome, receipt);
  }

  list(guildId: string, ownerId?: string): ContestApplicationSchedule[] {
    const rows = (ownerId
      ? this.db.prepare(`SELECT guild_id, contest_id, owner_id, title, url, host, deadline_date, deadline_at, applied_at
          FROM contest_applications WHERE guild_id = ? AND owner_id = ? ORDER BY deadline_date IS NULL, deadline_date, title`)
        .all(guildId, ownerId)
      : this.db.prepare(`SELECT guild_id, contest_id, owner_id, title, url, host, deadline_date, deadline_at, applied_at
          FROM contest_applications WHERE guild_id = ? ORDER BY deadline_date IS NULL, deadline_date, title`)
        .all(guildId)) as unknown as ScheduleRow[];
    const outcomes = this.db.prepare(`SELECT contest_id, owner_id, status, evidence_url, recorded_at
      FROM contest_outcomes WHERE guild_id = ?`).all(guildId) as unknown as (OutcomeRow & { contest_id: string; owner_id: string })[];
    const byApplication = new Map(outcomes.map((outcome) => [`${outcome.contest_id}\u0000${outcome.owner_id}`, outcome]));
    const receipts = this.db.prepare(`SELECT contest_id, owner_id, receipt_url, recorded_at
      FROM contest_submission_receipts WHERE guild_id = ?`).all(guildId) as unknown as (ReceiptRow & { contest_id: string; owner_id: string })[];
    const byReceipt = new Map(receipts.map((receipt) => [`${receipt.contest_id}\u0000${receipt.owner_id}`, receipt]));
    return rows.map((row) => fromRow(row, byApplication.get(`${row.contest_id}\u0000${row.owner_id}`), byReceipt.get(`${row.contest_id}\u0000${row.owner_id}`)));
  }

  setOutcome(input: z.input<typeof outcomeInputSchema>, recordedAt = Date.now()): ContestApplicationSchedule {
    const value = outcomeInputSchema.parse(input);
    if ((value.status === "awarded" || value.status === "not_selected") && !value.evidenceUrl) throw new Error("evidence_required");
    if (value.evidenceUrl && !isSafePublicUrl(value.evidenceUrl)) throw new Error("invalid_evidence_url");
    if (!this.get(value.guildId, value.contestId, value.ownerId)) throw new Error("application_not_found");
    this.db.prepare(`INSERT INTO contest_outcomes (guild_id, contest_id, owner_id, status, evidence_url, recorded_at)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(guild_id, contest_id, owner_id) DO UPDATE SET
        status = excluded.status, evidence_url = excluded.evidence_url, recorded_at = excluded.recorded_at`)
      .run(value.guildId, value.contestId, value.ownerId, value.status, value.evidenceUrl ?? null, recordedAt);
    return this.get(value.guildId, value.contestId, value.ownerId)!;
  }

  setSubmissionReceipt(input: z.input<typeof receiptInputSchema>, recordedAt = Date.now()): ContestApplicationSchedule {
    const value = receiptInputSchema.parse(input);
    if (!isSafePublicUrl(value.receiptUrl)) throw new Error("invalid_receipt_url");
    if (!this.get(value.guildId, value.contestId, value.ownerId)) throw new Error("application_not_found");
    this.db.prepare(`INSERT INTO contest_submission_receipts (guild_id, contest_id, owner_id, receipt_url, recorded_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(guild_id, contest_id, owner_id) DO UPDATE SET
        receipt_url = excluded.receipt_url, recorded_at = excluded.recorded_at`)
      .run(value.guildId, value.contestId, value.ownerId, value.receiptUrl, recordedAt);
    return this.get(value.guildId, value.contestId, value.ownerId)!;
  }

  close(): void { this.db.close(); }
}

interface ScheduleRow {
  guild_id: string; contest_id: string; owner_id: string; title: string; url: string; host: string | null;
  deadline_date: string | null; deadline_at: string | null; applied_at: number;
}

interface OutcomeRow { status: ContestOutcomeStatus; evidence_url: string | null; recorded_at: number; }
interface ReceiptRow { receipt_url: string; recorded_at: number; }

function fromRow(row: ScheduleRow, outcome?: OutcomeRow, receipt?: ReceiptRow): ContestApplicationSchedule {
  return {
    guildId: row.guild_id, contestId: row.contest_id, ownerId: row.owner_id, title: row.title, url: row.url,
    ...(row.host ? { host: row.host } : {}), ...(row.deadline_date ? { deadlineDate: row.deadline_date } : {}),
    ...(row.deadline_at ? { deadlineAt: row.deadline_at } : {}), appliedAt: row.applied_at,
    ...(outcome ? { outcome: { status: outcome.status, ...(outcome.evidence_url ? { evidenceUrl: outcome.evidence_url } : {}), recordedAt: outcome.recorded_at } } : {}),
    submission: receipt
      ? { status: "receipt_linked", receiptUrl: receipt.receipt_url, recordedAt: receipt.recorded_at }
      : { status: "owner_reported", recordedAt: row.applied_at },
  };
}

function isSafePublicUrl(value: string): boolean {
  const url = new URL(value);
  const host = url.hostname.replace(/^\[|\]$/gu, "");
  const labels = host.toLocaleLowerCase("en-US").split(".");
  const publicDnsName = labels.length >= 2 && labels.every((label) => label.length > 0 && label.length <= 63
    && /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/u.test(label))
    && /^(?:[a-z]{2,63}|xn--[a-z0-9-]{2,59})$/u.test(labels.at(-1) ?? "")
    && !/(?:^|\.)(?:localhost|local|internal|lan|test|example|invalid|onion)(?:\.|$)/u.test(host);
  let path: string;
  try { path = decodeURIComponent(url.pathname).toLocaleLowerCase("en-US"); }
  catch { return false; }
  const personalData = [path, ...[...url.searchParams, ...new URLSearchParams(url.hash.slice(1))].flatMap(([key, parameterValue]) => [key, parameterValue])]
    .some(containsPersonalData);
  const sensitivePath = /(?:^|[/._-])(?:access[_-]?token|refresh[_-]?token|api[_-]?key|client[_-]?secret|password|passwd|credential|authorization|session[_-]?id|jwt|bearer)(?:$|[/._-])/iu.test(path)
    || path.split("/").some((segment) => looksLikeCredential(segment));
  const parameters = [...url.searchParams, ...new URLSearchParams(url.hash.slice(1))];
  const sensitiveParameters = parameters.some(([key, parameterValue]) => {
    const normalizedKey = key.replace(/([a-z0-9])([A-Z])/gu, "$1_$2").toLocaleLowerCase("en-US");
    return /(?:token|secret|password|passwd|credential|authorization|signature|jwt|bearer|cookie|api[_-]?key|email|phone|mobile|tel(?:ephone)?|birth|resident|ssn|address|personal|(?:^|[_-])(?:full|first|last|given|family)?[_-]?name(?:$|[_-])|(?:^|[_-])auth(?:$|[_-])|(?:^|[_-])session(?:$|[_-])|(?:^|[_-])state(?:$|[_-])|(?:^|[_-])key(?:$|[_-])|^code$)/u.test(normalizedKey)
      || looksLikeCredential(parameterValue);
  });
  return url.protocol === "https:" && !url.username && !url.password && publicDnsName
    && isIP(host) === 0 && !sensitivePath && !sensitiveParameters && !personalData;
}

function containsPersonalData(value: string): boolean {
  let decoded = value;
  for (let index = 0; index < 3; index += 1) {
    if (/(?:^|[^\w.+-])[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9](?:[A-Z0-9-]*[A-Z0-9])?(?:\.[A-Z0-9](?:[A-Z0-9-]*[A-Z0-9])?)+(?:$|[^\w.-])/iu.test(decoded)
      || /(?:^|\D)(?:\+?82[- .]?)?0?1[016789][ -.]?\d{3,4}[ -.]?\d{4}(?:$|\D)/u.test(decoded)
      || /(?:^|\D)(?:\+?82[- .]?)?(?:02|0[3-6][1-5]|0[7-9][0-9])[- .]?\d{3,4}[- .]?\d{4}(?:$|\D)/u.test(decoded)
      || /(?:^|\D)\d{6}[- ]?[1-8]\d{6}(?:$|\D)/u.test(decoded)
      || /(?:^|\D)\d(?:[ -.]?\d){10,14}(?:$|\D)/u.test(decoded)) return true;
    try {
      const next = decodeURIComponent(decoded);
      if (next === decoded) break;
      decoded = next;
    } catch { break; }
  }
  return false;
}

function looksLikeCredential(value: string): boolean {
  if (/^eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}$/u.test(value)) return true;
  if (/^(?:gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9_-]{20,}|xox[baprs]-[A-Za-z0-9_-]{20,}|ya29\.[A-Za-z0-9._-]{20,})$/iu.test(value)) return true;
  if (/^[a-f0-9]{32,}$/iu.test(value)) return true;
  if (!/^[A-Za-z0-9._~-]{32,}$/u.test(value)) return false;
  return new Set(value).size > 20;
}
