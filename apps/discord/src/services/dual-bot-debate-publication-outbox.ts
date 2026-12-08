import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Client } from "discord.js";
import type { DebateRole, DebateSession, DebateStore, DebateTurn } from "./dual-bot-debate.js";

export type DebatePublicationState = "pending" | "claimed" | "delivered" | "uncertain";

export interface DebatePublication {
  eventId: string;
  sessionId: string;
  state: DebatePublicationState;
  createdAt: number;
  workerId?: string;
  leaseUntil?: number;
  discordMessageId?: string;
  failureCode?: string;
}

/** Durable publication receipts; debate text remains in DebateStore and is not copied here. */
export class SQLiteDebatePublicationOutbox {
  private readonly db: DatabaseSync;

  constructor(path: string) {
    if (path === ":memory:") this.db = new DatabaseSync(path);
    else {
      const absolute = resolve(path);
      mkdirSync(dirname(absolute), { recursive: true });
      this.db = new DatabaseSync(absolute);
    }
    this.db.exec(`PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS dual_bot_debate_publications (
        event_id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL,
        state TEXT NOT NULL CHECK(state IN ('pending','claimed','delivered','uncertain')),
        created_at INTEGER NOT NULL,
        worker_id TEXT,
        lease_until INTEGER,
        discord_message_id TEXT,
        failure_code TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_debate_publication_pending
        ON dual_bot_debate_publications(state, created_at, event_id);`);
  }

  enqueue(session: DebateSession, turn: DebateTurn): boolean {
    const result = this.db.prepare(`INSERT INTO dual_bot_debate_publications
      (event_id, session_id, state, created_at) VALUES (?, ?, 'pending', ?)
      ON CONFLICT(event_id) DO NOTHING`).run(turn.eventId, session.id, Date.now());
    if (result.changes === 1) return true;
    const prior = this.db.prepare("SELECT session_id FROM dual_bot_debate_publications WHERE event_id = ?")
      .get(turn.eventId) as { session_id: string } | undefined;
    if (prior?.session_id !== session.id) throw new Error("debate_publication_event_conflict");
    return false;
  }

  claimNext(workerId: string, now = Date.now(), leaseMs = 30_000): DebatePublication | undefined {
    if (!workerId.trim() || workerId.length > 120 || !Number.isFinite(now) || !Number.isInteger(leaseMs) || leaseMs < 1000 || leaseMs > 120_000) {
      throw new Error("invalid_debate_publication_claim");
    }
    this.db.exec("BEGIN IMMEDIATE");
    try {
      // A process may have sent the message before crashing. Never replay an expired claim automatically.
      this.db.prepare(`UPDATE dual_bot_debate_publications
        SET state = 'uncertain', worker_id = NULL, lease_until = NULL, failure_code = 'claim_expired'
        WHERE state = 'claimed' AND lease_until <= ?`).run(now);
      const row = this.db.prepare(`SELECT event_id, session_id, created_at FROM dual_bot_debate_publications
        WHERE state = 'pending' ORDER BY created_at, event_id LIMIT 1`).get() as
        { event_id: string; session_id: string; created_at: number } | undefined;
      if (!row) { this.db.exec("COMMIT"); return undefined; }
      const leaseUntil = now + leaseMs;
      this.db.prepare(`UPDATE dual_bot_debate_publications SET state = 'claimed', worker_id = ?, lease_until = ?
        WHERE event_id = ? AND state = 'pending'`).run(workerId, leaseUntil, row.event_id);
      this.db.exec("COMMIT");
      return { eventId: row.event_id, sessionId: row.session_id, state: "claimed", createdAt: row.created_at, workerId, leaseUntil };
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  markDelivered(eventId: string, workerId: string, discordMessageId: string): boolean {
    return this.db.prepare(`UPDATE dual_bot_debate_publications
      SET state = 'delivered', worker_id = NULL, lease_until = NULL, discord_message_id = ?, failure_code = NULL
      WHERE event_id = ? AND state = 'claimed' AND worker_id = ?`).run(discordMessageId, eventId, workerId).changes === 1;
  }

  markUncertain(eventId: string, workerId: string, failureCode: string): boolean {
    const safeCode = /^[a-z0-9_]{1,80}$/u.test(failureCode) ? failureCode : "publication_unknown";
    return this.db.prepare(`UPDATE dual_bot_debate_publications
      SET state = 'uncertain', worker_id = NULL, lease_until = NULL, failure_code = ?
      WHERE event_id = ? AND state = 'claimed' AND worker_id = ?`).run(safeCode, eventId, workerId).changes === 1;
  }

  requeueUncertain(sessionId: string, eventId: string): boolean {
    return this.db.prepare(`UPDATE dual_bot_debate_publications
      SET state = 'pending', worker_id = NULL, lease_until = NULL, failure_code = NULL
      WHERE event_id = ? AND session_id = ? AND state = 'uncertain'`).run(eventId, sessionId).changes === 1;
  }

  listForSession(sessionId: string, limit = 100): DebatePublication[] {
    const bounded = Math.max(1, Math.min(500, Math.floor(limit)));
    const rows = this.db.prepare(`SELECT * FROM dual_bot_debate_publications
      WHERE session_id = ? ORDER BY created_at, event_id LIMIT ?`).all(sessionId, bounded);
    return (rows as Array<Record<string, unknown>>).map(mapPublication);
  }

  list(state?: DebatePublicationState, limit = 100): DebatePublication[] {
    const bounded = Math.max(1, Math.min(500, Math.floor(limit)));
    const rows = state
      ? this.db.prepare(`SELECT * FROM dual_bot_debate_publications WHERE state = ? ORDER BY created_at, event_id LIMIT ?`).all(state, bounded)
      : this.db.prepare(`SELECT * FROM dual_bot_debate_publications ORDER BY created_at, event_id LIMIT ?`).all(bounded);
    return (rows as Array<Record<string, unknown>>).map(mapPublication);
  }

  close(): void { this.db.close(); }
}

export type DebatePublicationResult =
  | { status: "empty" }
  | { status: "delivered"; eventId: string; discordMessageId: string }
  | { status: "uncertain"; eventId: string; reason: string };

/** Single-publication dispatcher. It never retries an uncertain Discord send automatically. */
export class DualBotDebatePublicationDispatcher {
  constructor(
    private readonly outbox: SQLiteDebatePublicationOutbox,
    private readonly debateStore: DebateStore,
    private readonly clients: Record<DebateRole, Client>,
  ) {}

  async deliverNext(workerId: string, now = Date.now()): Promise<DebatePublicationResult> {
    const publication = this.outbox.claimNext(workerId, now);
    if (!publication) return { status: "empty" };
    const session = this.debateStore.get(publication.sessionId);
    const turn = session?.turns.find((candidate) => candidate.eventId === publication.eventId);
    if (!session || !turn) {
      this.outbox.markUncertain(publication.eventId, workerId, "debate_turn_missing");
      return { status: "uncertain", eventId: publication.eventId, reason: "debate_turn_missing" };
    }
    const channel = await this.clients[turn.actor].channels.fetch(session.channelId).catch(() => null);
    if (!channel?.isTextBased() || !("send" in channel)) {
      this.outbox.markUncertain(publication.eventId, workerId, "channel_unavailable");
      return { status: "uncertain", eventId: publication.eventId, reason: "channel_unavailable" };
    }
    try {
      const message = await channel.send({
        content: turn.body.slice(0, 1900),
        allowedMentions: { parse: [] },
        reply: { messageReference: session.sourceMessageId, failIfNotExists: false },
      });
      if (!this.outbox.markDelivered(publication.eventId, workerId, message.id)) {
        return { status: "uncertain", eventId: publication.eventId, reason: "delivery_receipt_conflict" };
      }
      return { status: "delivered", eventId: publication.eventId, discordMessageId: message.id };
    } catch {
      this.outbox.markUncertain(publication.eventId, workerId, "discord_send_unknown");
      return { status: "uncertain", eventId: publication.eventId, reason: "discord_send_unknown" };
    }
  }
}

function mapPublication(row: Record<string, unknown>): DebatePublication {
  const publication: DebatePublication = {
    eventId: String(row.event_id), sessionId: String(row.session_id),
    state: row.state as DebatePublicationState, createdAt: Number(row.created_at),
  };
  if (typeof row.worker_id === "string") publication.workerId = row.worker_id;
  if (typeof row.lease_until === "number") publication.leaseUntil = row.lease_until;
  if (typeof row.discord_message_id === "string") publication.discordMessageId = row.discord_message_id;
  if (typeof row.failure_code === "string") publication.failureCode = row.failure_code;
  return publication;
}
