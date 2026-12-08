import { Events, type Client, type Message } from "discord.js";
import type { DebateRole } from "./dual-bot-debate.js";

export interface BotMentionEvent {
  eventId: string;
  fromRole: DebateRole | "owner";
  toRole: DebateRole;
  authorId: string;
  guildId: string | null;
  channelId: string;
  messageId: string;
  replyToMessageId?: string;
  content: string;
}

export type BotMentionHandler = (event: BotMentionEvent) => string | void | Promise<string | void>;

export interface DualBotDiscordBridgeOptions {
  clients: Record<DebateRole, Client>;
  botUserIds: Record<DebateRole, string>;
  onMention: BotMentionHandler;
}

/** Routes explicit mentions between exactly two configured bot accounts; it never invokes an AI provider itself. */
export class DualBotDiscordBridge {
  private readonly seen = new Set<string>();
  private readonly onIseolMessage = (message: Message) => { void this.receive(message); };
  private readonly onGuinyoonMessage = (message: Message) => { void this.receive(message); };

  constructor(private readonly options: DualBotDiscordBridgeOptions) {
    if (!options.botUserIds.iseol || !options.botUserIds.guinyoon || options.botUserIds.iseol === options.botUserIds.guinyoon) {
      throw new Error("two_distinct_debate_accounts_required");
    }
  }

  start(): void {
    this.options.clients.iseol.on(Events.MessageCreate, this.onIseolMessage);
    this.options.clients.guinyoon.on(Events.MessageCreate, this.onGuinyoonMessage);
  }

  stop(): void {
    this.options.clients.iseol.off(Events.MessageCreate, this.onIseolMessage);
    this.options.clients.guinyoon.off(Events.MessageCreate, this.onGuinyoonMessage);
    this.seen.clear();
  }

  private async receive(message: Message): Promise<void> {
    if (this.seen.has(message.id)) return;
    const mentioned = (Object.keys(this.options.botUserIds) as DebateRole[])
      .filter((role) => message.mentions.users.has(this.options.botUserIds[role]));
    if (mentioned.length !== 1) return;
    const toRole = mentioned[0]!;
    if (message.author.id === this.options.botUserIds[toRole]) return;
    const fromRole = message.author.id === this.options.botUserIds.iseol ? "iseol"
      : message.author.id === this.options.botUserIds.guinyoon ? "guinyoon" : "owner";
    if (message.author.bot && fromRole === "owner") return;
    const content = message.content
      .replace(new RegExp(`<@!?${escapeRegExp(this.options.botUserIds.iseol)}>`, "gu"), " ")
      .replace(new RegExp(`<@!?${escapeRegExp(this.options.botUserIds.guinyoon)}>`, "gu"), " ")
      .trim();
    if (!content || content.length > 6000) return;
    this.seen.add(message.id);
    if (this.seen.size > 10_000) this.seen.delete(this.seen.values().next().value as string);
    const event: BotMentionEvent = {
      eventId: message.id, fromRole, toRole, authorId: message.author.id,
      guildId: message.guildId, channelId: message.channelId, messageId: message.id,
      ...(message.reference?.messageId ? { replyToMessageId: message.reference.messageId } : {}), content,
    };
    let reply: string | void;
    try { reply = await this.options.onMention(event); }
    catch {
      // A failed durable inbox callback drops its processing claim; allow the next
      // Discord delivery to retry instead of leaving an unhandled rejection.
      this.seen.delete(message.id);
      return;
    }
    if (typeof reply !== "string" || !reply.trim()) return;
    const targetClient = this.options.clients[toRole];
    const channel = await targetClient.channels.fetch(message.channelId).catch(() => null);
    if (!channel?.isTextBased() || !("send" in channel)) return;
    try {
      await channel.send({
        content: reply.trim().slice(0, 1900),
        allowedMentions: { parse: [] },
        reply: { messageReference: message.id, failIfNotExists: false },
      });
    } catch { /* at-most-once: an uncertain send is not automatically replayed */ }
  }
}

function escapeRegExp(value: string): string { return value.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&"); }
