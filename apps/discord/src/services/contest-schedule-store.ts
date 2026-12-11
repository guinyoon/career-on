import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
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
    return row ? fromRow(row) : null;
  }

  list(guildId: string, ownerId?: string): ContestApplicationSchedule[] {
    const rows = (ownerId
      ? this.db.prepare(`SELECT guild_id, contest_id, owner_id, title, url, host, deadline_date, deadline_at, applied_at
          FROM contest_applications WHERE guild_id = ? AND owner_id = ? ORDER BY deadline_date IS NULL, deadline_date, title`)
        .all(guildId, ownerId)
      : this.db.prepare(`SELECT guild_id, contest_id, owner_id, title, url, host, deadline_date, deadline_at, applied_at
          FROM contest_applications WHERE guild_id = ? ORDER BY deadline_date IS NULL, deadline_date, title`)
        .all(guildId)) as unknown as ScheduleRow[];
    return rows.map(fromRow);
  }

  close(): void { this.db.close(); }
}

interface ScheduleRow {
  guild_id: string; contest_id: string; owner_id: string; title: string; url: string; host: string | null;
  deadline_date: string | null; deadline_at: string | null; applied_at: number;
}

function fromRow(row: ScheduleRow): ContestApplicationSchedule {
  return {
    guildId: row.guild_id, contestId: row.contest_id, ownerId: row.owner_id, title: row.title, url: row.url,
    ...(row.host ? { host: row.host } : {}), ...(row.deadline_date ? { deadlineDate: row.deadline_date } : {}),
    ...(row.deadline_at ? { deadlineAt: row.deadline_at } : {}), appliedAt: row.applied_at,
  };
}
