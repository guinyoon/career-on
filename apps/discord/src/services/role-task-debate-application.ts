import { createHash } from "node:crypto";
import { Events, type Client, type Interaction, type Message } from "discord.js";
import { DebateDiscordAdapter } from "../commands/debate.js";
import { DualBotDebate, DualBotDebateRunner, SQLiteDebateStore, type DebateRole, type DebateSession } from "./dual-bot-debate.js";
import { DualBotDebateOwnerController } from "./dual-bot-debate-owner-controller.js";
import { SQLiteDebatePublicationOutbox } from "./dual-bot-debate-publication-outbox.js";
import { DualBotDebateMentionInbox, SQLiteMentionInboxStore } from "./dual-bot-debate-mention-inbox.js";
import { createDebateRunnerMentionProcessor, resolveActiveDebateBinding } from "./dual-bot-debate-runtime.js";
import type { BotMentionEvent } from "./dual-bot-discord-bridge.js";
import type { RoleTask, RoleTaskRole } from "./role-task-ledger.js";
import type { AuthenticatedRemoteDebateCommand } from "./role-task-api.js";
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
  private readonly controller: DualBotDebateOwnerController;
  private readonly mentionInbox: DualBotDebateMentionInbox;
  private readonly commandAdapter: DebateDiscordAdapter;
  private started = false;
  private disposed = false;
  private readonly automaticRuns = new Map<string, AbortController>();

  private readonly onInteraction = (interaction: Interaction): void => { void this.handleInteraction(interaction).catch(() => undefined); };
  private readonly onMessage = (message: Message): void => { void this.handleMessage(message).catch(() => undefined); };

  constructor(private readonly options: RoleTaskDebateApplicationOptions) {
    this.debateStore = new SQLiteDebateStore(options.databasePaths.debate);
    this.inboxStore = new SQLiteMentionInboxStore(options.databasePaths.inbox);
    this.publicationOutbox = new SQLiteDebatePublicationOutbox(options.databasePaths.publication);
    const debate = new DualBotDebate(this.debateStore);
    this.runner = new DualBotDebateRunner(this.debateStore, debate, createRoleTaskDebateAgents(options.roleTasks, options.botUserIds));
    this.controller = new DualBotDebateOwnerController(debate, this.debateStore, options.botUserIds, options.ownerIds, this.publicationOutbox);
    this.commandAdapter = new DebateDiscordAdapter({
      controller: this.controller, botUserIds: options.botUserIds,
      modelRoutes: { iseol: { accountRef: "profile:iseol", modelId: "default" }, guinyoon: { accountRef: "profile:guinyoon", modelId: "default" } },
      resolveOwner: options.resolveOwner,
      publishManualTurn: () => this.dispatchPendingPublications(),
      onStarted: (session) => this.runAutomatic(session.id),
      onStopped: (session) => this.automaticRuns.get(session.id)?.abort(new Error("owner_stopped_debate")),
      onDecision: (session) => this.runAutomatic(session.id),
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
    for (const session of this.debateStore.listActive()) void this.runAutomatic(session.id);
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

  async handleRemoteCommand(workerRole: RoleTaskRole, command: AuthenticatedRemoteDebateCommand): Promise<Record<string, unknown>> {
    if (workerRole !== "guinyoon") throw new Error("remote_debate_role_forbidden");
    if (!this.started || this.disposed) throw new Error("debate_runtime_not_ready");
    if (command.action === "start") {
      const prior = this.debateStore.findByRoot(command.guildId, command.channelId, command.rootMessageId);
      if (prior.length > 1) throw new Error("debate_root_binding_ambiguous");
      const existing = prior[0];
      if (existing) {
        if (existing.ownerId !== command.actorId || existing.subject !== command.subject || existing.taskId !== command.taskId
          || existing.sourceRevision !== command.revision || (existing.firstActor ?? (existing.turns.length ? command.firstBot : existing.nextActor)) !== command.firstBot) {
          throw new Error("debate_root_idempotency_conflict");
        }
        if (existing.status === "active" && !this.automaticRuns.has(existing.id)) void this.runAutomatic(existing.id);
        return sessionSummary(existing);
      }
      const session = this.controller.start(command.actorId, { subject: command.subject, taskId: command.taskId, sourceRevision: command.revision,
        guildId: command.guildId, channelId: command.channelId, sourceMessageId: command.rootMessageId, firstActor: command.firstBot });
      void this.runAutomatic(session.id);
      return sessionSummary(session);
    }
    if (command.action === "result") return sessionSummary(this.controller.get(command.actorId, command.sessionId));
    if (command.action === "stop") {
      const session = this.controller.stop(command.actorId, command.sessionId, command.eventId);
      this.automaticRuns.get(session.id)?.abort(new Error("owner_stopped_debate"));
      return sessionSummary(session);
    }
    if (command.action === "decide") {
      const session = this.controller.decide(command.actorId, command.sessionId, command.eventId, command.value, command.note);
      if (session.status === "active") void this.runAutomatic(session.id);
      return sessionSummary(session);
    }
    throw new Error("invalid_remote_debate_command");
  }

  close(): void {
    if (this.disposed) return;
    this.stop();
    for (const controller of this.automaticRuns.values()) controller.abort(new Error("debate_runtime_closed"));
    this.automaticRuns.clear();
    this.inboxStore.close(); this.publicationOutbox.close(); this.debateStore.close(); this.disposed = true;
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
    const controller = new AbortController();
    this.automaticRuns.get(sessionId)?.abort(new Error("debate_run_replaced"));
    this.automaticRuns.set(sessionId, controller);
    try {
      const session = await this.runner.runUntilOwnerDecision(sessionId, {
        signal: controller.signal,
        onTurn: async (current, turn) => { this.publicationOutbox.enqueue(current, turn); await this.dispatchPendingPublications(); },
      });
      if (session.report) await this.enqueueReply({ eventId: session.pendingEventId, fromRole: "owner", toRole: "guinyoon",
        authorId: session.ownerId, guildId: session.guildId, channelId: session.channelId, messageId: session.sourceMessageId,
        replyToMessageId: session.sourceMessageId, content: session.subject },
      `공동 검토 완료\n${session.report.conclusion}\n남은 위험: ${session.report.unresolvedRisks.slice(0, 3).join(" / ") || "없음"}\n최종 오너 결정 대기.`);
    } catch { /* failures remain in the durable session; the owner can inspect /debate result */ }
    finally { if (this.automaticRuns.get(sessionId) === controller) this.automaticRuns.delete(sessionId); }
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
function sessionSummary(session: DebateSession): Record<string, unknown> {
  return { id: session.id, subject: session.subject, taskId: session.taskId, sourceRevision: session.sourceRevision,
    status: session.status, nextActor: session.nextActor, pendingEventId: session.pendingEventId, stopReason: session.stopReason,
    turns: session.turns.slice(-4).map(({ actor, kind, body, evidence }) => ({ actor, kind, body: body.slice(0, 1_800), evidence: evidence.slice(0, 4) })),
    ...(session.report ? { report: { conclusion: session.report.conclusion.slice(0, 1_000), unresolvedRisks: session.report.unresolvedRisks.slice(0, 4).map((risk) => risk.slice(0, 500)) } } : {}),
    ...(session.decision ? { decision: session.decision } : {}) };
}
