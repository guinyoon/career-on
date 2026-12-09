import { createHash, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { BotMentionEvent } from "./dual-bot-discord-bridge.js";
import type { DebateRole, DebateSession } from "./dual-bot-debate.js";
import type { DebateStore } from "./dual-bot-debate.js";

export interface MentionInboxStore {
  read(eventId: string): { fingerprint: string; reply: string | null } | undefined;
  claim(eventId: string, fingerprint: string, claimToken?: string): boolean;
  complete(eventId: string, claimToken: string, reply: string | null): boolean;
  release(eventId: string, claimToken: string): boolean;
}

/** Durable at-most-once receipt store. It keeps only bounded event metadata and the reply text. */
export class SQLiteMentionInboxStore implements MentionInboxStore {
  private readonly db: DatabaseSync;
  constructor(path: string) {
    if (path === ":memory:") this.db = new DatabaseSync(path);
    else {
      const absolute = resolve(path);
      mkdirSync(dirname(absolute), { recursive: true });
      this.db = new DatabaseSync(absolute);
    }
    this.db.exec(`PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS dual_bot_mention_inbox (
        event_id TEXT PRIMARY KEY, fingerprint TEXT NOT NULL, reply TEXT, state TEXT NOT NULL, created_at INTEGER NOT NULL,
        claim_token TEXT
      );`);
    const columns = this.db.prepare("PRAGMA table_info(dual_bot_mention_inbox)").all() as Array<{ name: string }>;
    if (!columns.some((column) => column.name === "claim_token")) {
      try {
        this.db.exec("ALTER TABLE dual_bot_mention_inbox ADD COLUMN claim_token TEXT");
      } catch (error) {
        const migrated = this.db.prepare("PRAGMA table_info(dual_bot_mention_inbox)").all() as Array<{ name: string }>;
        if (!migrated.some((column) => column.name === "claim_token")) throw error;
      }
    }
  }
  read(eventId: string): { fingerprint: string; reply: string | null } | undefined {
    const row = this.db.prepare("SELECT fingerprint, reply FROM dual_bot_mention_inbox WHERE event_id = ? AND state = 'complete'").get(eventId) as { fingerprint: string; reply: string | null } | undefined;
    return row;
  }
  claim(eventId: string, fingerprint: string, claimToken = randomUUID()): boolean {
    if (!/^[A-Za-z0-9_-]{8,120}$/u.test(claimToken)) return false;
    const now = Date.now();
    const result = this.db.prepare(`INSERT INTO dual_bot_mention_inbox(event_id, fingerprint, reply, state, created_at, claim_token)
      VALUES (?, ?, NULL, 'processing', ?, ?)
      ON CONFLICT(event_id) DO UPDATE SET state = 'processing', reply = NULL, created_at = excluded.created_at, claim_token = excluded.claim_token
      WHERE dual_bot_mention_inbox.state = 'processing'
        AND dual_bot_mention_inbox.fingerprint = excluded.fingerprint
        AND dual_bot_mention_inbox.created_at < ?`).run(eventId, fingerprint, now, claimToken, now - 120_000);
    return result.changes === 1;
  }
  complete(eventId: string, claimToken: string, reply: string | null): boolean {
    return this.db.prepare("UPDATE dual_bot_mention_inbox SET reply = ?, state = 'complete', claim_token = NULL WHERE event_id = ? AND state = 'processing' AND claim_token = ?")
      .run(reply, eventId, claimToken).changes === 1;
  }
  release(eventId: string, claimToken: string): boolean {
    return this.db.prepare("DELETE FROM dual_bot_mention_inbox WHERE event_id = ? AND state = 'processing' AND claim_token = ?")
      .run(eventId, claimToken).changes === 1;
  }
  close(): void { this.db.close(); }
}

export interface DebateMentionContext {
  session: DebateSession;
  event: BotMentionEvent;
  /** The inbox selects no provider; injected processing owns execution and must use event.eventId as its idempotency key. */
  process: (session: DebateSession, event: BotMentionEvent) => Promise<string | void> | string | void;
}

export interface DebateMentionBinding {
  sessionId: string;
  taskId: string;
  sourceRevision: string;
  rootMessageId: string;
}

export interface DebateMentionInboxOptions {
  debateStore: DebateStore;
  inboxStore: MentionInboxStore;
  botUserIds: Record<DebateRole, string>;
  resolveBinding: (event: BotMentionEvent) => DebateMentionBinding | undefined;
  process: DebateMentionContext["process"];
}

/** Joins explicit Discord mentions to an already-open debate, with durable replay protection. */
export class DualBotDebateMentionInbox {
  constructor(private readonly options: DebateMentionInboxOptions) {
    if (!options.botUserIds.iseol || !options.botUserIds.guinyoon || options.botUserIds.iseol === options.botUserIds.guinyoon) {
      throw new Error("two_distinct_debate_accounts_required");
    }
  }

  async handle(event: BotMentionEvent): Promise<string | void> {
    const binding = this.options.resolveBinding(event);
    const session = binding ? this.options.debateStore.get(binding.sessionId) : undefined;
    if (!session || !binding || !this.matchesContext(session, binding, event)) return;
    if (!this.matchesActor(session, event)) return;
    const fingerprint = fingerprintOf(event);
    const prior = this.options.inboxStore.read(event.eventId);
    if (prior) {
      if (prior.fingerprint !== fingerprint) return;
      // Do not send the stored text again: bridge delivery is at-most-once across restarts.
      return;
    }

    // The processor is expected to append with eventId as its idempotency key. A thrown
    // callback is deliberately not recorded, so Discord redelivery can safely retry it.
    const claimToken = randomUUID();
    if (!this.options.inboxStore.claim(event.eventId, fingerprint, claimToken)) return;
    try {
      const reply = await this.options.process(session, event);
      const safeReply = typeof reply === "string" && reply.trim() ? reply.trim().slice(0, 1900) : null;
      return this.options.inboxStore.complete(event.eventId, claimToken, safeReply) ? safeReply ?? undefined : undefined;
    } catch (error) {
      this.options.inboxStore.release(event.eventId, claimToken);
      throw error;
    }
  }

  private matchesContext(session: DebateSession, binding: DebateMentionBinding, event: BotMentionEvent): boolean {
    return session.status === "active"
      && event.guildId === session.guildId
      && event.channelId === session.channelId
      && binding.taskId === session.taskId
      && binding.sourceRevision === session.sourceRevision
      && binding.rootMessageId === session.sourceMessageId
      && (event.replyToMessageId ?? event.messageId) === binding.rootMessageId
      && Boolean(event.messageId && event.messageId.length <= 120)
      && Boolean(event.content.trim() && event.content.length <= 6000);
  }

  private matchesActor(session: DebateSession, event: BotMentionEvent): boolean {
    if (event.toRole !== session.nextActor || this.options.botUserIds[event.toRole] !== session.botUserIds[event.toRole]) return false;
    if (event.fromRole === "owner") return event.authorId === session.ownerId;
    return event.authorId === session.botUserIds[event.fromRole] && event.fromRole !== event.toRole;
  }
}

function fingerprintOf(event: BotMentionEvent): string {
  return createHash("sha256").update(JSON.stringify([
    event.fromRole, event.toRole, event.authorId, event.guildId, event.channelId,
    event.messageId, event.replyToMessageId ?? null, event.content,
  ])).digest("hex");
}
