import { Events, type Client, type Interaction } from "discord.js";
import { DebateDiscordAdapter } from "../commands/debate.js";
import {
  DualBotDebate,
  DualBotDebateRunner,
  SQLiteDebateStore,
  type DebateAgent,
  type DebateRole,
} from "./dual-bot-debate.js";
import {
  DualBotDebateOwnerController,
} from "./dual-bot-debate-owner-controller.js";
import {
  DualBotDebatePublicationDispatcher,
  SQLiteDebatePublicationOutbox,
} from "./dual-bot-debate-publication-outbox.js";
import { SQLiteMentionInboxStore } from "./dual-bot-debate-mention-inbox.js";
import { createDebateRunnerMentionProcessor, createDualBotDebateRuntime } from "./dual-bot-debate-runtime.js";

export interface DualBotDebateApplicationOptions {
  clients: Record<DebateRole, Client>;
  botUserIds: Record<DebateRole, string>;
  ownerIds: Iterable<string>;
  resolveOwner: (discordUserId: string) => boolean;
  agents: Record<DebateRole, DebateAgent>;
  databasePaths: { debate: string; inbox: string; publication: string };
}

/**
 * Dormant composition for the full dual-bot debate flow. It creates no Discord
 * login and attaches no listeners until start() is explicitly called.
 */
export class DualBotDebateApplication {
  private readonly clients: Readonly<Record<DebateRole, Client>>;
  private readonly botUserIds: Readonly<Record<DebateRole, string>>;
  private readonly debateStore: SQLiteDebateStore;
  private readonly inboxStore: SQLiteMentionInboxStore;
  private readonly publicationOutbox: SQLiteDebatePublicationOutbox;
  private readonly commandAdapter: DebateDiscordAdapter;
  private readonly mentionRuntime: ReturnType<typeof createDualBotDebateRuntime>;
  private readonly publisher: DualBotDebatePublicationDispatcher;
  private started = false;
  private disposed = false;

  private readonly onInteraction = (interaction: Interaction): void => {
    void this.handleInteraction(interaction).catch(() => undefined);
  };

  constructor(options: DualBotDebateApplicationOptions) {
    this.clients = Object.freeze({ ...options.clients });
    this.botUserIds = Object.freeze({ ...options.botUserIds });
    if (this.clients.iseol === this.clients.guinyoon) throw new Error("two_distinct_debate_clients_required");
    if (options.agents.iseol.discordUserId !== this.botUserIds.iseol
      || options.agents.guinyoon.discordUserId !== this.botUserIds.guinyoon) {
      throw new Error("debate_agent_account_mismatch");
    }

    this.debateStore = new SQLiteDebateStore(options.databasePaths.debate);
    this.inboxStore = new SQLiteMentionInboxStore(options.databasePaths.inbox);
    this.publicationOutbox = new SQLiteDebatePublicationOutbox(options.databasePaths.publication);
    const debate = new DualBotDebate(this.debateStore);
    const runner = new DualBotDebateRunner(this.debateStore, debate, options.agents);
    const ownerController = new DualBotDebateOwnerController(
      debate, this.debateStore, this.botUserIds, options.ownerIds, this.publicationOutbox,
    );
    this.publisher = new DualBotDebatePublicationDispatcher(
      this.publicationOutbox, this.debateStore, this.clients,
    );
    this.commandAdapter = new DebateDiscordAdapter({
      controller: ownerController,
      botUserIds: this.botUserIds,
      modelRoutes: {
        iseol: { accountRef: options.agents.iseol.route.accountRef, modelId: options.agents.iseol.route.model },
        guinyoon: { accountRef: options.agents.guinyoon.route.accountRef, modelId: options.agents.guinyoon.route.model },
      },
      resolveOwner: options.resolveOwner,
      publishManualTurn: async () => {
        this.assertClientIdentities();
        for (let attempt = 0; attempt < 40; attempt += 1) {
          this.assertClientIdentities();
          const result = await this.publisher.deliverNext("manual-gpt-handoff");
          if (result.status === "empty") break;
        }
      },
    });
    const processMention = createDebateRunnerMentionProcessor(runner, {
      onTurn: (session, turn) => { this.publicationOutbox.enqueue(session, turn); },
    });
    this.mentionRuntime = createDualBotDebateRuntime({
      clients: this.clients,
      botUserIds: this.botUserIds,
      debateStore: this.debateStore,
      inboxStore: this.inboxStore,
      process: async (session, event) => {
        this.assertClientIdentities();
        const summary = await processMention(session, event);
        // Each role posts through its own client; a failure is persisted as uncertain,
        // and the summary still gives the owner a route to inspect/recover it.
        for (let attempt = 0; attempt < 40; attempt += 1) {
          this.assertClientIdentities();
          const result = await this.publisher.deliverNext("dual-bot-debate-runtime");
          if (result.status === "empty") break;
        }
        return summary;
      },
    });
  }

  get isStarted(): boolean { return this.started; }

  /** Starts listeners on already-authenticated clients; it never calls Client.login(). */
  start(): void {
    if (this.disposed) throw new Error("debate_application_disposed");
    if (this.started) return;
    this.assertClientIdentities();
    this.mentionRuntime.start();
    this.clients.iseol.on(Events.InteractionCreate, this.onInteraction);
    this.clients.guinyoon.on(Events.InteractionCreate, this.onInteraction);
    this.started = true;
  }

  stop(): void {
    if (!this.started) return;
    this.mentionRuntime.stop();
    this.clients.iseol.off(Events.InteractionCreate, this.onInteraction);
    this.clients.guinyoon.off(Events.InteractionCreate, this.onInteraction);
    this.started = false;
  }

  async publishNext(workerId: string): Promise<Awaited<ReturnType<DualBotDebatePublicationDispatcher["deliverNext"]>>> {
    if (this.disposed) throw new Error("debate_application_disposed");
    this.assertClientIdentities();
    return this.publisher.deliverNext(workerId);
  }

  close(): void {
    if (this.disposed) return;
    this.stop();
    this.inboxStore.close();
    this.publicationOutbox.close();
    this.debateStore.close();
    this.disposed = true;
  }

  private async handleInteraction(interaction: Interaction): Promise<void> {
    this.assertClientIdentities();
    if (interaction.isChatInputCommand() && interaction.commandName === "debate") {
      await this.commandAdapter.handleCommand(interaction);
    } else if (interaction.isButton() && (interaction.customId.startsWith("debate:")
      || interaction.customId.startsWith("d:prompt:") || interaction.customId.startsWith("d:answer:"))) {
      await this.commandAdapter.handleButton(interaction);
    } else if (interaction.isModalSubmit() && interaction.customId.startsWith("d:submit:")) {
      await this.commandAdapter.handleModal(interaction);
    }
  }

  private assertClientIdentities(): void {
    for (const role of ["iseol", "guinyoon"] as const) {
      if (this.clients[role].user?.id !== this.botUserIds[role]) {
        this.stop();
        throw new Error(`debate_client_identity_mismatch:${role}`);
      }
    }
  }
}
