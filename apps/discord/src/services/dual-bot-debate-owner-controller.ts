import type {
  DebateRole,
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
