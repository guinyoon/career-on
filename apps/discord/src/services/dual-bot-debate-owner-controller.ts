import { expectedDebateKind } from "./dual-bot-debate.js";
import type {
  DebateRole,
  DebateKind,
  DebateSession,
  DebateStore,
  DualBotDebate,
  StartDebateInput,
} from "./dual-bot-debate.js";
import type { DebatePublication, SQLiteDebatePublicationOutbox } from "./dual-bot-debate-publication-outbox.js";

export type OwnerDebateDecision = "accept" | "revise" | "reject";

/** Owner-only session boundary for slash commands and version-bound Discord buttons. */
export class DualBotDebateOwnerController {
  private readonly ownerIds: ReadonlySet<string>;

  constructor(
    private readonly debate: DualBotDebate,
    private readonly store: DebateStore,
    private readonly botUserIds: Record<DebateRole, string>,
    ownerIds: Iterable<string>,
    private readonly publicationOutbox?: SQLiteDebatePublicationOutbox,
  ) {
    if (!botUserIds.iseol || !botUserIds.guinyoon || botUserIds.iseol === botUserIds.guinyoon) {
      throw new Error("two_distinct_debate_accounts_required");
    }
    this.ownerIds = new Set([...ownerIds].filter((id) => id && id !== botUserIds.iseol && id !== botUserIds.guinyoon));
  }

  start(ownerId: string, input: Omit<StartDebateInput, "ownerId" | "botUserIds">): DebateSession {
    this.assertOwner(ownerId);
    return this.debate.start({ ...input, ownerId, botUserIds: this.botUserIds });
  }

  get(ownerId: string, sessionId: string): DebateSession {
    this.assertOwner(ownerId);
    const session = this.store.get(sessionId);
    if (!session || session.ownerId !== ownerId) throw new Error("debate_not_found");
    return session;
  }

  decide(
    ownerId: string,
    sessionId: string,
    expectedPendingEventId: string,
    value: OwnerDebateDecision,
    note?: string,
  ): DebateSession {
    this.get(ownerId, sessionId);
    if (!expectedPendingEventId) throw new Error("stale_debate_decision");
    return this.debate.decide(sessionId, ownerId, value, note, expectedPendingEventId);
  }

  stop(ownerId: string, sessionId: string, expectedPendingEventId: string): DebateSession {
    this.get(ownerId, sessionId);
    return this.debate.stop(sessionId, ownerId, expectedPendingEventId);
  }

  recordManualTurn(
    ownerId: string,
    sessionId: string,
    expectedPendingEventId: string,
    input: { kind: DebateKind; body: string; evidence: string[]; messageId: string },
  ): { session: DebateSession; eventId: string } {
    const session = this.get(ownerId, sessionId);
    if (session.status !== "active" || session.pendingEventId !== expectedPendingEventId) throw new Error("stale_debate_turn");
    const actor = session.nextActor;
    if (input.kind !== expectedDebateKind(session)) throw new Error("unexpected_debate_turn_kind");
    const result = this.debate.append(sessionId, {
      eventId: expectedPendingEventId, taskId: session.taskId, guildId: session.guildId, channelId: session.channelId,
      sourceRevision: session.sourceRevision, messageId: input.messageId, replyToMessageId: session.sourceMessageId,
      actor, actorUserId: this.botUserIds[actor], body: input.body, kind: input.kind, evidence: input.evidence,
    });
    if (!result.accepted) throw new Error(result.reason ?? "manual_debate_turn_rejected");
    const turn = result.session.turns.at(-1);
    if (!turn) throw new Error("manual_debate_turn_missing");
    this.publicationOutbox?.enqueue(result.session, turn);
    return { session: result.session, eventId: turn.eventId };
  }

  publications(ownerId: string, sessionId: string): DebatePublication[] {
    this.get(ownerId, sessionId);
    return this.publicationOutbox?.listForSession(sessionId) ?? [];
  }

  requeuePublication(ownerId: string, sessionId: string, eventId: string): void {
    this.get(ownerId, sessionId);
    if (!this.publicationOutbox?.requeueUncertain(sessionId, eventId)) {
      throw new Error("publication_not_uncertain");
    }
  }

  private assertOwner(ownerId: string): void {
    if (!this.ownerIds.has(ownerId)) throw new Error("owner_only");
  }
}
