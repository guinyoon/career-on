import { createHash } from "node:crypto";
import { Events, type Client, type Interaction, type Message } from "discord.js";
import { DebateDiscordAdapter } from "../commands/debate.js";
import { DualBotDebate, DualBotDebateRunner, SQLiteDebateStore, type DebateRole, type DebateSession } from "./dual-bot-debate.js";
import { DualBotDebateOwnerController } from "./dual-bot-debate-owner-controller.js";
import { SQLiteDebatePublicationOutbox } from "./dual-bot-debate-publication-outbox.js";
import { DualBotDebateMentionInbox, SQLiteMentionInboxStore } from "./dual-bot-debate-mention-inbox.js";
import { createDebateRunnerMentionProcessor, resolveActiveDebateBinding } from "./dual-bot-debate-runtime.js";
import type { BotMentionEvent } from "./dual-bot-discord-bridge.js";
import type { RoleTask } from "./role-task-ledger.js";
import { RoleTaskError, SQLiteRoleTaskLedger } from "./role-task-ledger.js";
import { createRoleTaskDebateAgents } from "./role-task-debate-agents.js";

const PUBLICATION_WORKER = "role-task-debate-outbox";

export interface RoleTaskDebateApplicationOptions {
  client: Client;
  botUserIds: Record<DebateRole, string>;
  ownerIds: Iterable<string>;
  resolveOwner: (discordUserId: string) => boolean;
  roleTasks: SQLiteRoleTaskLedger;
  databasePaths: { debate: string; inbox: string; publication: string };
}

/** Single coordinator bot runtime; role GPT and Discord sends run on their dedicated workers. */
export class RoleTaskDebateApplication {
  private readonly debateStore: SQLiteDebateStore;
  private readonly inboxStore: SQLiteMentionInboxStore;
  private readonly publicationOutbox: SQLiteDebatePublicationOutbox;
  private readonly runner: DualBotDebateRunner;
  private readonly mentionInbox: DualBotDebateMentionInbox;
  private readonly commandAdapter: DebateDiscordAdapter;
  private started = false;
  private disposed = false;

  private readonly onInteraction = (interaction: Interaction): void => { void this.handleInteraction(interaction).catch(() => undefined); };
  private readonly onMessage = (message: Message): void => { void this.handleMessage(message).catch(() => undefined); };

  constructor(private readonly options: RoleTaskDebateApplicationOptions) {
    this.debateStore = new SQLiteDebateStore(options.databasePaths.debate);
    this.inboxStore = new SQLiteMentionInboxStore(options.databasePaths.inbox);
    this.publicationOutbox = new SQLiteDebatePublicationOutbox(options.databasePaths.publication);
    const debate = new DualBotDebate(this.debateStore);
    this.runner = new DualBotDebateRunner(this.debateStore, debate, createRoleTaskDebateAgents(options.roleTasks, options.botUserIds));
    const controller = new DualBotDebateOwnerController(debate, this.debateStore, options.botUserIds, options.ownerIds, this.publicationOutbox);
    this.commandAdapter = new DebateDiscordAdapter({
      controller, botUserIds: options.botUserIds,
      modelRoutes: { iseol: { accountRef: "profile:iseol", modelId: "default" }, guinyoon: { accountRef: "profile:guinyoon", modelId: "default" } },
      resolveOwner: options.resolveOwner,
      publishManualTurn: () => this.dispatchPendingPublications(),
      onStarted: (session) => this.runAutomatic(session.id),
    });
    const processMention = createDebateRunnerMentionProcessor(this.runner, {
      onTurn: async (session, turn) => { this.publicationOutbox.enqueue(session, turn); await this.dispatchPendingPublications(); },
    });
    this.mentionInbox = new DualBotDebateMentionInbox({
      debateStore: this.debateStore, inboxStore: this.inboxStore, botUserIds: options.botUserIds,
      resolveBinding: (event) => resolveActiveDebateBinding(this.debateStore, event),
      process: processMention,
    });
  }

  start(): void {
    if (this.disposed) throw new Error("role_task_debate_application_disposed");
    if (this.started) return;
    if (this.options.client.user?.id !== this.options.botUserIds.iseol) throw new Error("debate_coordinator_identity_mismatch");
    this.options.client.on(Events.InteractionCreate, this.onInteraction);
    this.options.client.on(Events.MessageCreate, this.onMessage);
    this.started = true;
  }

  stop(): void {
    if (!this.started) return;
    this.options.client.off(Events.InteractionCreate, this.onInteraction);
    this.options.client.off(Events.MessageCreate, this.onMessage);
    this.started = false;
  }

  async onRoleTaskSettled(task: RoleTask): Promise<void> {
    const eventId = task.payload.debateEventId;
    const workerId = task.payload.publicationWorkerId;
    const sessionId = task.payload.debateSessionId;
    if (task.kind !== "discord.publish" || typeof eventId !== "string" || typeof workerId !== "string" || typeof sessionId !== "string") return;
    if (task.state === "completed" && typeof task.result?.messageId === "string") {
      this.publicationOutbox.markDelivered(eventId, workerId, task.result.messageId);
    } else if (task.state === "failed") {
      this.publicationOutbox.markUncertain(eventId, workerId, task.errorCode ?? "publication_failed");
    }
  }

  close(): void {
    if (this.disposed) return;
    this.stop(); this.inboxStore.close(); this.publicationOutbox.close(); this.debateStore.close(); this.disposed = true;
  }

  private async handleInteraction(interaction: Interaction): Promise<void> {
    if (interaction.isChatInputCommand() && interaction.commandName === "debate") await this.commandAdapter.handleCommand(interaction);
    else if (interaction.isButton() && (interaction.customId.startsWith("debate:") || interaction.customId.startsWith("d:prompt:") || interaction.customId.startsWith("d:answer:"))) await this.commandAdapter.handleButton(interaction);
    else if (interaction.isModalSubmit() && interaction.customId.startsWith("d:submit:")) await this.commandAdapter.handleModal(interaction);
  }

  private async handleMessage(message: Message): Promise<void> {
    if (!message.inGuild()) return;
    const ids = this.options.botUserIds;
    const targets = (["iseol", "guinyoon"] as const).filter((role) => message.mentions.users.has(ids[role]));
    if (targets.length !== 1) return;
    const toRole = targets[0]!;
    if (message.author.id === ids[toRole]) return;
    const fromRole = message.author.id === ids.iseol ? "iseol" : message.author.id === ids.guinyoon ? "guinyoon" : "owner";
    if (message.author.bot && fromRole === "owner") return;
    const content = message.content.replace(new RegExp(`<@!?${escapeRegExp(ids.iseol)}>`, "gu"), " ")
      .replace(new RegExp(`<@!?${escapeRegExp(ids.guinyoon)}>`, "gu"), " ").trim();
    if (!content || content.length > 6_000) return;
    const event: BotMentionEvent = { eventId: message.id, fromRole, toRole, authorId: message.author.id,
      guildId: message.guildId, channelId: message.channelId, messageId: message.id,
      ...(message.reference?.messageId ? { replyToMessageId: message.reference.messageId } : {}), content };
    const reply = await this.mentionInbox.handle(event);
    if (reply) await this.enqueueReply(event, reply);
  }

  private async runAutomatic(sessionId: string): Promise<void> {
    try {
      const session = await this.runner.runUntilOwnerDecision(sessionId, {
        onTurn: async (current, turn) => { this.publicationOutbox.enqueue(current, turn); await this.dispatchPendingPublications(); },
      });
      if (session.report) await this.enqueueReply({ eventId: session.pendingEventId, fromRole: "owner", toRole: "guinyoon",
        authorId: session.ownerId, guildId: session.guildId, channelId: session.channelId, messageId: session.sourceMessageId,
        replyToMessageId: session.sourceMessageId, content: session.subject },
      `공동 검토 완료\n${session.report.conclusion}\n남은 위험: ${session.report.unresolvedRisks.slice(0, 3).join(" / ") || "없음"}\n최종 오너 결정 대기.`);
    } catch { /* failures remain in the durable session; the owner can inspect /debate result */ }
  }

  private async enqueueReply(event: BotMentionEvent, text: string): Promise<void> {
    const now = Date.now();
    const workflowId = `debate-${createHash("sha256").update(event.eventId).digest("hex").slice(0, 24)}`;
    const key = createHash("sha256").update(`reply\0${event.eventId}\0${event.toRole}`).digest("hex");
    this.options.roleTasks.enqueue({ role: event.toRole, kind: "discord.publish", workflowId, workflowVersion: 1, idempotencyKey: key,
      payload: { channelId: event.channelId, eventMarker: `debate-reply:${workflowId}`, content: text.slice(0, 1_850), replyToMessageId: event.messageId },
      expiresAt: now + 2 * 60_000, now });
  }

  private async dispatchPendingPublications(): Promise<void> {
    for (let attempts = 0; attempts < 40; attempts += 1) {
      const publication = this.publicationOutbox.claimNext(PUBLICATION_WORKER, Date.now(), 120_000);
      if (!publication) return;
      const session = this.debateStore.get(publication.sessionId);
      const turn = session?.turns.find((candidate) => candidate.eventId === publication.eventId);
      if (!session || !turn) { this.publicationOutbox.markUncertain(publication.eventId, PUBLICATION_WORKER, "debate_turn_missing"); continue; }
      const now = Date.now();
      const digest = createHash("sha256").update(publication.eventId).digest("hex").slice(0, 24);
      let taskId: string;
      try {
        const task = this.options.roleTasks.enqueue({ role: turn.actor, kind: "discord.publish", workflowId: `debate-${session.id}`,
          workflowVersion: Math.max(1, turn.sequence), idempotencyKey: createHash("sha256").update(`publication\0${publication.eventId}`).digest("hex"),
          payload: { channelId: session.channelId, eventMarker: `debate-turn:${digest}`, content: `${turn.actor === "iseol" ? "이설" : "구인윤"} · ${turn.kind}\n${turn.body.slice(0, 1_600)}`,
            replyToMessageId: session.sourceMessageId, debateEventId: publication.eventId, debateSessionId: session.id, publicationWorkerId: PUBLICATION_WORKER },
          expiresAt: publication.leaseUntil ?? now + 120_000, now });
        taskId = task.id;
      } catch {
        this.publicationOutbox.markUncertain(publication.eventId, PUBLICATION_WORKER, "publication_enqueue_failed"); continue;
      }
      const deadline = publication.leaseUntil ?? now + 120_000;
      while (Date.now() < deadline) {
        const state = this.publicationOutbox.listForSession(session.id).find((item) => item.eventId === publication.eventId)?.state;
        if (state === "delivered" || state === "uncertain") break;
        const task = this.options.roleTasks.get(taskId);
        if (task?.state === "completed" && typeof task.result?.messageId === "string") {
          this.publicationOutbox.markDelivered(publication.eventId, PUBLICATION_WORKER, task.result.messageId); break;
        }
        if (!task || ["expired", "uncertain", "cancelled", "failed"].includes(task.state)) {
          this.publicationOutbox.markUncertain(publication.eventId, PUBLICATION_WORKER, task?.errorCode ?? "publication_unknown"); break;
        }
        await delay(300);
      }
      const state = this.publicationOutbox.listForSession(session.id).find((item) => item.eventId === publication.eventId)?.state;
      if (state === "claimed") this.publicationOutbox.markUncertain(publication.eventId, PUBLICATION_WORKER, "publication_timeout");
    }
  }
}

function delay(ms: number): Promise<void> { return new Promise((resolve) => { const timer = setTimeout(resolve, ms); timer.unref?.(); }); }
function escapeRegExp(value: string): string { return value.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&"); }
