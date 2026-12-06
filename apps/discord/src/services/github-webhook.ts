import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { DatabaseSync } from "node:sqlite";

const DAY_MS = 24 * 60 * 60 * 1000;

// GitHub only lets a delivery be redelivered for a few days, so a 30-day window
// covers every redelivery while keeping the table (and memory) bounded.
export const DEFAULT_DELIVERY_RETENTION_DAYS = 30;
export const DELIVERY_RETENTION_MS = DEFAULT_DELIVERY_RETENTION_DAYS * DAY_MS;
// Shorter windows would forget a delivery GitHub may still redeliver, which would then run twice.
export const MIN_DELIVERY_RETENTION_DAYS = 7;
export const MAX_DELIVERY_RETENTION_DAYS = 365;
// A pending row younger than this may still be running inside the bot process.
export const PENDING_STALE_MS = 30 * 60 * 1000;

export type DeliveryOutcome = "pending" | "completed" | "unknown";

export type DeliveryRecord = {
  id: string;
  event: string | null;
  seenAt: number;
  outcome: DeliveryOutcome;
  hasPayload: boolean;
  reprocessStartedAt: number | null;
  reprocessedBy: string | null;
  resolvedAt: number | null;
  resolvedBy: string | null;
};

export type ReprocessRefusal =
  | "not-found"
  | "completed"
  | "no-payload"
  | "already-reprocessed"
  | "pending-in-flight";

export type PurgeReport = {
  cutoff: number;
  dryRun: boolean;
  total: number;
  byOutcome: Record<DeliveryOutcome, number>;
};

// Columns added by P1-L. Older databases created by P1-C get them through ALTER TABLE.
const ADDED_COLUMNS: ReadonlyArray<readonly [string, string]> = [
  ["event", "TEXT"],
  ["payload", "BLOB"],
  ["reprocess_started_at", "INTEGER"],
  ["reprocessed_by", "TEXT"],
  ["resolved_at", "INTEGER"],
  ["resolved_by", "TEXT"],
];

const RECORD_COLUMNS = `id, event, seen_at, outcome, payload IS NOT NULL AS has_payload,
  reprocess_started_at, reprocessed_by, resolved_at, resolved_by`;

export function deliveryRetentionMs(days: number): number {
  if (!Number.isInteger(days) || days < MIN_DELIVERY_RETENTION_DAYS || days > MAX_DELIVERY_RETENTION_DAYS) {
    throw new Error(`보존 기간은 ${MIN_DELIVERY_RETENTION_DAYS}~${MAX_DELIVERY_RETENTION_DAYS}일 정수여야 합니다: ${days}`);
  }
  return days * DAY_MS;
}

function toRecord(row: Record<string, unknown>): DeliveryRecord {
  const num = (value: unknown) => (value === null || value === undefined ? null : Number(value));
  const text = (value: unknown) => (value === null || value === undefined ? null : String(value));
  return {
    id: String(row.id),
    event: text(row.event),
    seenAt: Number(row.seen_at),
    outcome: row.outcome as DeliveryOutcome,
    hasPayload: Number(row.has_payload) === 1,
    reprocessStartedAt: num(row.reprocess_started_at),
    reprocessedBy: text(row.reprocessed_by),
    resolvedAt: num(row.resolved_at),
    resolvedBy: text(row.resolved_by),
  };
}

export class GitHubDeliveryStore {
  private readonly db: DatabaseSync;
  readonly retentionMs: number;

  constructor(path: string, options: { retentionMs?: number } = {}) {
    this.retentionMs = options.retentionMs ?? DELIVERY_RETENTION_MS;
    this.db = new DatabaseSync(path);
    this.db.exec(`
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS github_delivery (
        id TEXT PRIMARY KEY, digest TEXT NOT NULL, seen_at INTEGER NOT NULL,
        outcome TEXT NOT NULL DEFAULT 'pending' CHECK(outcome IN ('pending', 'completed', 'unknown'))
      );
      CREATE INDEX IF NOT EXISTS github_delivery_seen_at ON github_delivery(seen_at);
    `);
    const existing = new Set(
      this.db.prepare("PRAGMA table_info(github_delivery)").all().map((column) => String(column.name)),
    );
    for (const [name, type] of ADDED_COLUMNS) {
      if (!existing.has(name)) this.db.exec(`ALTER TABLE github_delivery ADD COLUMN ${name} ${type}`);
    }
  }

  claim(id: string, event: string, body: Buffer, now = Date.now()): "new" | "duplicate" | "conflict" {
    const digest = createHash("sha256").update(event).update("\0").update(body).digest("hex");
    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.db.prepare("DELETE FROM github_delivery WHERE seen_at <= ?")
        .run(now - this.retentionMs);
      // The raw body is kept so an operator can reprocess an unknown delivery locally (P1-L).
      const result = this.db.prepare(
        "INSERT INTO github_delivery(id, digest, seen_at, event, payload) VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING",
      ).run(id, digest, now, event, body);
      const existing = this.db.prepare("SELECT digest FROM github_delivery WHERE id = ?").get(id);
      this.db.exec("COMMIT");
      if (result.changes === 1) return "new";
      return existing?.digest === digest ? "duplicate" : "conflict";
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  close(): void {
    this.db.close();
  }

  finish(id: string, outcome: "completed" | "unknown"): void {
    this.db.prepare("UPDATE github_delivery SET outcome = ? WHERE id = ? AND outcome = 'pending'").run(outcome, id);
  }

  get(id: string): DeliveryRecord | null {
    const row = this.db.prepare(`SELECT ${RECORD_COLUMNS} FROM github_delivery WHERE id = ?`).get(id);
    return row ? toRecord(row) : null;
  }

  // Deliveries whose external effect is not known to have happened: unknown and pending.
  listOpen(): DeliveryRecord[] {
    return this.db.prepare(
      `SELECT ${RECORD_COLUMNS} FROM github_delivery WHERE outcome IN ('pending', 'unknown') ORDER BY seen_at, id`,
    ).all().map(toRecord);
  }

  payload(id: string): { event: string; body: Buffer } | null {
    const row = this.db.prepare("SELECT event, payload FROM github_delivery WHERE id = ?").get(id);
    if (!row || row.event === null || row.payload === null) return null;
    return { event: String(row.event), body: Buffer.from(row.payload as Uint8Array) };
  }

  reprocessRefusal(id: string, now = Date.now(), staleMs = PENDING_STALE_MS): ReprocessRefusal | null {
    const record = this.get(id);
    if (!record) return "not-found";
    if (record.outcome === "completed") return "completed";
    if (!record.hasPayload || !record.event) return "no-payload";
    if (record.reprocessStartedAt !== null) return "already-reprocessed";
    if (record.outcome === "pending" && record.seenAt > now - staleMs) return "pending-in-flight";
    return null;
  }

  // Atomically takes the single reprocess attempt for a delivery. Only one caller ever gets true,
  // so the same delivery id is never applied twice by reprocessing.
  beginReprocess(id: string, operator: string, now = Date.now(), staleMs = PENDING_STALE_MS): boolean {
    const result = this.db.prepare(`
      UPDATE github_delivery SET reprocess_started_at = ?, reprocessed_by = ?
      WHERE id = ? AND reprocess_started_at IS NULL AND payload IS NOT NULL AND event IS NOT NULL
        AND (outcome = 'unknown' OR (outcome = 'pending' AND seen_at <= ?))
    `).run(now, operator, id, now - staleMs);
    return result.changes === 1;
  }

  finishReprocess(id: string, outcome: "completed" | "unknown"): void {
    this.db.prepare(
      "UPDATE github_delivery SET outcome = ? WHERE id = ? AND outcome IN ('pending', 'unknown') AND reprocess_started_at IS NOT NULL",
    ).run(outcome, id);
  }

  // Operator confirms the external effect was reconciled by hand (e.g. after checking GitHub/Discord).
  resolve(id: string, operator: string, now = Date.now()): boolean {
    const result = this.db.prepare(`
      UPDATE github_delivery SET outcome = 'completed', resolved_at = ?, resolved_by = ?
      WHERE id = ? AND outcome IN ('pending', 'unknown')
    `).run(now, operator, id);
    return result.changes === 1;
  }

  purge(now = Date.now(), options: { retentionMs?: number; dryRun?: boolean } = {}): PurgeReport {
    const cutoff = now - (options.retentionMs ?? this.retentionMs);
    const dryRun = options.dryRun ?? true;
    const byOutcome: Record<DeliveryOutcome, number> = { pending: 0, completed: 0, unknown: 0 };
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const rows = this.db.prepare(
        "SELECT outcome, COUNT(*) AS n FROM github_delivery WHERE seen_at <= ? GROUP BY outcome",
      ).all(cutoff);
      for (const row of rows) byOutcome[row.outcome as DeliveryOutcome] = Number(row.n);
      if (!dryRun) this.db.prepare("DELETE FROM github_delivery WHERE seen_at <= ?").run(cutoff);
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
    const total = byOutcome.pending + byOutcome.completed + byOutcome.unknown;
    return { cutoff, dryRun, total, byOutcome };
  }
}

export function verifyGitHubSignature(secret: string, body: Buffer, signature?: string | null): boolean {
  if (!secret || !signature?.startsWith("sha256=")) return false;
  const expected = Buffer.from(`sha256=${createHmac("sha256", secret).update(body).digest("hex")}`);
  const actual = Buffer.from(signature);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export function shouldReviewPullRequestAction(action: string): boolean {
  return action === "opened" || action === "reopened" || action === "synchronize";
}
