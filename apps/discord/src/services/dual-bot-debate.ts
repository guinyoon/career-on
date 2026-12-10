import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";

/**
 * Offline-first orchestration contract for the Iseol ↔ GUINYOON debate.
 * Provider calls and Discord sends deliberately live behind adapters; this
 * module owns identity, turn order, stale-message rejection and termination.
 */
export const debateTurnSchema = z.object({
  eventId: z.string().min(1).max(120),
  taskId: z.string().min(1).max(120),
  guildId: z.string().min(1).max(120),
  channelId: z.string().min(1).max(120),
  sourceRevision: z.string().min(1).max(120),
  messageId: z.string().min(1).max(120),
  replyToMessageId: z.string().min(1).max(120),
  actor: z.enum(["iseol", "guinyoon"]),
  actorUserId: z.string().min(1).max(120),
  body: z.string().trim().min(1).max(6000),
  kind: z.enum(["proposal", "challenge", "revision", "review"]),
  evidence: z.array(z.string().trim().min(1).max(500)).max(12).default([]),
});

export type DebateRole = "iseol" | "guinyoon";
export type DebateStatus = "active" | "owner_decision" | "cancelled";
export type DebateKind = z.infer<typeof debateTurnSchema>["kind"];
export type DebateTurn = z.infer<typeof debateTurnSchema> & { sequence: number };

export function expectedDebateKind(session: Pick<DebateSession, "turns" | "nextActor">): DebateKind {
  const previous = session.turns.at(-1);
  return !previous ? "proposal"
    : previous.kind === "challenge" ? "revision"
      : previous.kind === "revision" ? "review"
        : session.nextActor === "guinyoon" ? "challenge" : "proposal";
}

export interface DebateSession {
  id: string;
  subject: string;
  taskId: string;
  ownerId: string;
  botUserIds: Record<DebateRole, string>;
  guildId: string;
  channelId: string;
  sourceMessageId: string;
  sourceRevision: string;
  firstActor?: DebateRole;
  pendingEventId: string;
  status: DebateStatus;
  nextActor: DebateRole;
  round: number;
  maxRounds: number;
  lastProgressKeyByActor: Partial<Record<DebateRole, string>>;
  turns: DebateTurn[];
  report?: {
    conclusion: string;
    resolvedChallenges: string[];
    unresolvedRisks: string[];
    ownerDecisionRequired: true;
  };
  decision?: { ownerId: string; value: "accept" | "revise" | "reject"; note?: string };
  stopReason?: "owner_stop";
}

export interface DebateStore {
  get(id: string): DebateSession | undefined;
  listActive(): DebateSession[];
  findByRoot(guildId: string, channelId: string, rootMessageId: string): DebateSession[];
  findActiveByRoot(guildId: string, channelId: string, rootMessageId: string): DebateSession[];
  put(session: DebateSession): void;
  runExclusive<T>(id: string, operation: () => T): T;
}

export class InMemoryDebateStore implements DebateStore {
  private readonly sessions = new Map<string, DebateSession>();
  get(id: string): DebateSession | undefined {
    const value = this.sessions.get(id);
    return value ? structuredClone(value) : undefined;
  }
  listActive(): DebateSession[] { return [...this.sessions.values()].filter((session) => session.status === "active").map((session) => structuredClone(session)); }
  findByRoot(guildId: string, channelId: string, rootMessageId: string): DebateSession[] {
    return [...this.sessions.values()].filter((session) => session.guildId === guildId && session.channelId === channelId && session.sourceMessageId === rootMessageId)
      .map((session) => structuredClone(session));
  }
  findActiveByRoot(guildId: string, channelId: string, rootMessageId: string): DebateSession[] {
    return [...this.sessions.values()]
      .filter((session) => session.status === "active" && session.guildId === guildId
        && session.channelId === channelId && session.sourceMessageId === rootMessageId)
      .map((session) => structuredClone(session));
  }
  put(session: DebateSession): void {
    this.sessions.set(session.id, structuredClone(session));
  }
  runExclusive<T>(_id: string, operation: () => T): T {
    return operation();
  }
}

/** Local durable store for the prototype. It contains debate content and Discord IDs. */
export class SQLiteDebateStore implements DebateStore {
  private readonly db: DatabaseSync;

  constructor(path: string) {
    const absolutePath = resolve(path);
    mkdirSync(dirname(absolutePath), { recursive: true });
    this.db = new DatabaseSync(absolutePath);
    this.db.exec(`
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS dual_bot_debates (
        session_id TEXT PRIMARY KEY,
        payload TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
    `);
  }

  get(id: string): DebateSession | undefined {
    const row = this.db.prepare("SELECT payload FROM dual_bot_debates WHERE session_id = ?").get(id) as { payload?: string } | undefined;
    return row?.payload ? JSON.parse(row.payload) as DebateSession : undefined;
  }

  listActive(): DebateSession[] {
    const rows = this.db.prepare("SELECT payload FROM dual_bot_debates WHERE json_extract(payload, '$.status') = 'active' ORDER BY updated_at, session_id")
      .all() as Array<{ payload: string }>;
    return rows.map(({ payload }) => JSON.parse(payload) as DebateSession);
  }

  findByRoot(guildId: string, channelId: string, rootMessageId: string): DebateSession[] {
    const rows = this.db.prepare(`SELECT payload FROM dual_bot_debates
      WHERE json_extract(payload, '$.guildId') = ? AND json_extract(payload, '$.channelId') = ?
        AND json_extract(payload, '$.sourceMessageId') = ? ORDER BY updated_at, session_id`)
      .all(guildId, channelId, rootMessageId) as Array<{ payload: string }>;
    return rows.map(({ payload }) => JSON.parse(payload) as DebateSession);
  }

  findActiveByRoot(guildId: string, channelId: string, rootMessageId: string): DebateSession[] {
    const rows = this.db.prepare(`SELECT payload FROM dual_bot_debates
      WHERE json_extract(payload, '$.status') = 'active'
        AND json_extract(payload, '$.guildId') = ?
        AND json_extract(payload, '$.channelId') = ?
        AND json_extract(payload, '$.sourceMessageId') = ?`)
      .all(guildId, channelId, rootMessageId) as Array<{ payload: string }>;
    return rows.map(({ payload }) => JSON.parse(payload) as DebateSession);
  }

  put(session: DebateSession): void {
    this.db.prepare(`
      INSERT INTO dual_bot_debates (session_id, payload, updated_at) VALUES (?, ?, ?)
      ON CONFLICT(session_id) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at
    `).run(session.id, JSON.stringify(session), Date.now());
  }

  runExclusive<T>(_id: string, operation: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = operation();
      this.db.exec("COMMIT");
      return result;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  close(): void {
    this.db.close();
  }
}

export interface StartDebateInput {
  subject: string;
  taskId: string;
  ownerId: string;
  botUserIds: Record<DebateRole, string>;
  guildId: string;
  channelId: string;
  sourceMessageId: string;
  sourceRevision: string;
  firstActor?: DebateRole;
  maxRounds?: number;
}

export class DualBotDebate {
  constructor(private readonly store: DebateStore, private readonly id: () => string = randomUUID) {}

  start(input: StartDebateInput): DebateSession {
    const parsed = z.object({
      subject: z.string().trim().min(1).max(240),
      taskId: z.string().min(1).max(120), ownerId: z.string().min(1).max(120),
      botUserIds: z.object({ iseol: z.string().min(1).max(120), guinyoon: z.string().min(1).max(120) })
        .refine((ids) => ids.iseol !== ids.guinyoon, "two_distinct_bot_accounts_required")
        .refine((ids) => ids.iseol !== input.ownerId && ids.guinyoon !== input.ownerId, "owner_must_be_human_account"),
      guildId: z.string().min(1).max(120), channelId: z.string().min(1).max(120),
      sourceMessageId: z.string().min(1).max(120), sourceRevision: z.string().min(1).max(120),
      firstActor: z.enum(["iseol", "guinyoon"]).default("iseol"),
      maxRounds: z.number().int().min(1).max(8).default(4),
    }).parse(input);
    const session: DebateSession = {
      id: this.id(), ...parsed, pendingEventId: this.id(), status: "active", nextActor: parsed.firstActor,
      round: 0, maxRounds: parsed.maxRounds, turns: [], lastProgressKeyByActor: {},
    };
    this.store.put(session);
    return session;
  }

  /** Accepts only the expected bot identity and an exact in-thread reply. */
  append(sessionId: string, rawTurn: unknown): { accepted: boolean; duplicate: boolean; session: DebateSession; reason?: string } {
    return this.store.runExclusive(sessionId, () => this.appendLocked(sessionId, rawTurn));
  }

  private appendLocked(sessionId: string, rawTurn: unknown): { accepted: boolean; duplicate: boolean; session: DebateSession; reason?: string } {
    const session = this.store.get(sessionId);
    if (!session) throw new Error("debate_not_found");
    const parsed = debateTurnSchema.safeParse(rawTurn);
    if (!parsed.success) return { accepted: false, duplicate: false, session, reason: "invalid_turn" };
    const turn = parsed.data;
    const existingTurn = session.turns.find((item) => item.eventId === turn.eventId);
    if (existingTurn) {
      const { sequence: _sequence, ...storedPayload } = existingTurn;
      return isDeepStrictEqual(storedPayload, turn)
        ? { accepted: true, duplicate: true, session }
        : { accepted: false, duplicate: false, session, reason: "event_id_reused" };
    }
    if (turn.eventId !== session.pendingEventId) return { accepted: false, duplicate: false, session, reason: "unissued_event" };
    const expectedBotUserId = session.botUserIds[turn.actor];
    if (turn.actorUserId !== expectedBotUserId) {
      return { accepted: false, duplicate: false, session, reason: "bot_identity_mismatch" };
    }
    const mismatch = turn.taskId !== session.taskId || turn.guildId !== session.guildId
      || turn.channelId !== session.channelId || turn.replyToMessageId !== session.sourceMessageId;
    if (mismatch || turn.sourceRevision !== session.sourceRevision) return { accepted: false, duplicate: false, session, reason: "context_mismatch" };
    if (session.status !== "active") return { accepted: false, duplicate: false, session, reason: "session_closed" };
    if (turn.actor !== session.nextActor) return { accepted: false, duplicate: false, session, reason: "unexpected_actor" };

    const next = structuredClone(session);
    next.turns.push({ ...turn, sequence: next.turns.length + 1 });
    const challengeCount = next.turns.filter((item) => item.kind === "challenge").length;
    const hasSubstantiveResponse = next.turns.some((item) => item.kind === "revision" || item.kind === "review");
    const progressKey = `${turn.kind}:${turn.body.toLocaleLowerCase("ko-KR").replace(/\s+/g, " ").slice(0, 120)}`;
    const stalled = next.lastProgressKeyByActor[turn.actor] === progressKey;
    next.lastProgressKeyByActor[turn.actor] = progressKey;
    next.round += turn.actor === "guinyoon" ? 1 : 0;
    next.nextActor = turn.actor === "iseol" ? "guinyoon" : "iseol";
    next.pendingEventId = this.id();

    if ((challengeCount > 0 && hasSubstantiveResponse && turn.kind === "review")
      || next.round >= next.maxRounds || stalled) {
      next.status = "owner_decision";
      next.report = {
        conclusion: stalled ? "같은 논점이 반복되어 토론을 멈췄습니다." : "양쪽 의견과 근거를 정리했습니다.",
        resolvedChallenges: next.turns.flatMap((item, index) => item.kind === "challenge"
          && next.turns.slice(index + 1).some((reply) => reply.actor !== item.actor && (reply.kind === "revision" || reply.kind === "review"))
          ? [item.body] : []),
        unresolvedRisks: next.turns.flatMap((item, index) => item.kind === "challenge"
          && !next.turns.slice(index + 1).some((reply) => reply.actor !== item.actor && (reply.kind === "revision" || reply.kind === "review"))
          ? [item.body] : []),
        ownerDecisionRequired: true,
      };
    }
    this.store.put(next);
    return { accepted: true, duplicate: false, session: next };
  }

  decide(sessionId: string, ownerId: string, value: "accept" | "revise" | "reject", note?: string, expectedPendingEventId?: string): DebateSession {
    return this.store.runExclusive(sessionId, () => this.decideLocked(sessionId, ownerId, value, note, expectedPendingEventId));
  }

  stop(sessionId: string, ownerId: string, expectedPendingEventId: string): DebateSession {
    return this.store.runExclusive(sessionId, () => {
      const session = this.store.get(sessionId);
      if (!session) throw new Error("debate_not_found");
      if (session.ownerId !== ownerId) throw new Error("owner_only");
      if (!expectedPendingEventId || session.pendingEventId !== expectedPendingEventId) throw new Error("stale_debate_stop");
      if (session.status !== "active") throw new Error("debate_not_active");
      const stopped = structuredClone(session);
      stopped.status = "cancelled";
      stopped.stopReason = "owner_stop";
      stopped.pendingEventId = randomUUID();
      this.store.put(stopped);
      return stopped;
    });
  }

  private decideLocked(sessionId: string, ownerId: string, value: "accept" | "revise" | "reject", note?: string, expectedPendingEventId?: string): DebateSession {
    const session = this.store.get(sessionId);
    if (!session) throw new Error("debate_not_found");
    if (session.ownerId !== ownerId) throw new Error("owner_only");
    if (expectedPendingEventId && session.pendingEventId !== expectedPendingEventId) throw new Error("stale_debate_decision");
    if (session.status !== "owner_decision") throw new Error("decision_not_ready");
    const next = structuredClone(session);
    next.decision = { ownerId, value, ...(note ? { note: note.slice(0, 1000) } : {}) };
    if (value !== "revise") next.status = "cancelled";
    else {
      next.status = "active";
      next.round = 0;
      next.lastProgressKeyByActor = {};
      next.report = undefined;
      next.pendingEventId = this.id();
    }
    this.store.put(next);
    return next;
  }
}

const agentDraftSchema = z.object({
  kind: z.enum(["proposal", "challenge", "revision", "review"]),
  body: z.string().trim().min(1).max(6000),
  evidence: z.array(z.string().trim().min(1).max(500)).max(12).default([]),
}).strict();

export interface DebateAgentContext {
  subject: string;
  taskId: string;
  sourceRevision: string;
  /** Stable idempotency identity for this actor's response to the pending event. */
  requestId: string;
  turns: DebateTurn[];
  expectedKind: DebateKind;
  /** Fresh owner mention text for this run; provider adapters decide how to consume it. */
  ownerPrompt?: string;
}

export interface DebateAgent {
  role: DebateRole;
  discordUserId: string;
  route: { provider: string; model: string; accountRef: string };
  generate(context: DebateAgentContext, signal?: AbortSignal): Promise<unknown>;
}

export interface DebateRunOptions {
  ownerPrompt?: string;
  signal?: AbortSignal;
  /** Must durably and idempotently queue the turn by eventId; publication happens separately. */
  onTurn?: (session: DebateSession, turn: DebateTurn) => Promise<void> | void;
}

/** Runs two independently configured agents. Provider integrations implement generate(). */
export class DualBotDebateRunner {
  constructor(
    private readonly store: DebateStore,
    private readonly debate: DualBotDebate,
    private readonly agents: Record<DebateRole, DebateAgent>,
  ) {
    const iseol = agents.iseol;
    const guinyoon = agents.guinyoon;
    if (iseol.role !== "iseol" || guinyoon.role !== "guinyoon"
      || iseol.discordUserId === guinyoon.discordUserId
      || !iseol.route.accountRef || !guinyoon.route.accountRef
      || iseol.route.accountRef === guinyoon.route.accountRef) {
      throw new Error("two_distinct_debate_agents_required");
    }
  }

  async runUntilOwnerDecision(sessionId: string, options: DebateRunOptions = {}): Promise<DebateSession> {
    let session = this.store.get(sessionId);
    if (!session) throw new Error("debate_not_found");
    if (options.onTurn) {
      for (const turn of session.turns) await options.onTurn(structuredClone(session), turn);
    }
    for (let call = 0; session.status === "active"; call += 1) {
      if (call >= session.maxRounds * 2 + 2) throw new Error("debate_call_limit_exceeded");
      const actor = session.nextActor;
      const agent = this.agents[actor];
      if (agent.discordUserId !== session.botUserIds[actor]) throw new Error("debate_agent_identity_mismatch");
      const expectedEventId = session.pendingEventId;
      if (options.signal?.aborted) return session;
      const expectedKind = expectedDebateKind(session);
      const rawDraft = await agent.generate({
        subject: session.subject, taskId: session.taskId, sourceRevision: session.sourceRevision,
        requestId: expectedEventId,
        turns: structuredClone(session.turns), expectedKind,
        ...(options.ownerPrompt?.trim() ? { ownerPrompt: options.ownerPrompt.trim().slice(0, 6000) } : {}),
      }, options.signal);
      const draft = agentDraftSchema.parse(rawDraft);
      if (draft.kind !== expectedKind) throw new Error("unexpected_agent_turn_kind");
      const current = this.store.get(sessionId);
      if (!current) throw new Error("debate_not_found");
      if (current.status !== "active") { session = current; break; }
      if (current.pendingEventId !== expectedEventId) {
        session = current;
        continue;
      }
      const result = this.debate.append(sessionId, {
        eventId: expectedEventId, taskId: session.taskId, guildId: session.guildId,
        channelId: session.channelId, sourceRevision: session.sourceRevision,
        messageId: randomUUID(), replyToMessageId: session.sourceMessageId,
        actor, actorUserId: agent.discordUserId, ...draft,
      });
      if (!result.accepted) throw new Error(`debate_turn_rejected:${result.reason ?? "unknown"}`);
      session = result.session;
      const acceptedTurn = session.turns.at(-1);
      if (acceptedTurn && options.onTurn) await options.onTurn(structuredClone(session), acceptedTurn);
    }
    return session;
  }
}
