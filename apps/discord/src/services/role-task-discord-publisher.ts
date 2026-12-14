import { z } from "zod";
import { ChannelType, type Client } from "discord.js";
import type { RoleTaskHandler } from "./role-task-worker.js";

const payloadSchema = z.object({
  channelId: z.string().regex(/^\d{17,20}$/u), eventMarker: z.string().min(8).max(160),
  content: z.string().trim().min(1).max(1_900), replyToMessageId: z.string().regex(/^\d{17,20}$/u).optional(),
  attachmentName: z.string().regex(/^[a-z0-9._-]{1,120}$/iu).optional(),
  attachmentText: z.string().min(1).max(100_000).optional(),
}).strict().superRefine((value, context) => {
  if (Boolean(value.attachmentName) !== Boolean(value.attachmentText)) {
    context.addIssue({ code: "custom", path: ["attachmentText"], message: "discord_publish_attachment_incomplete" });
  }
});

/** Publishes only bounded project-workflow output through this role's own Discord client. */
export function createRoleTaskDiscordPublisher(client: Client): RoleTaskHandler {
  return async (task) => {
    const payload = payloadSchema.safeParse(task.payload);
    if (!payload.success) throw new Error("invalid_discord_publish_task");
    const channel = await client.channels.fetch(payload.data.channelId).catch(() => null);
    if (!channel || channel.type !== ChannelType.GuildText || !("send" in channel)) throw new Error("discord_publish_channel_unavailable");
    const marker = `||${payload.data.eventMarker}||`;
    const recent = await channel.messages.fetch({ limit: 100 }).catch(() => null);
    const prior = [...(recent?.values() ?? [])].find((message) => message.author.id === client.user?.id && message.content.startsWith(marker));
    if (prior) return { messageId: prior.id, duplicate: true };
    try {
      const message = await channel.send({ content: `${marker}\n${payload.data.content}`.slice(0, 1_990), allowedMentions: { parse: [] },
        ...(payload.data.attachmentName && payload.data.attachmentText ? { files: [{ attachment: Buffer.from(payload.data.attachmentText, "utf8"), name: payload.data.attachmentName }] } : {}),
        ...(payload.data.replyToMessageId ? { reply: { messageReference: payload.data.replyToMessageId, failIfNotExists: false } } : {}) });
      return { messageId: message.id, duplicate: false };
    } catch {
      // The send may have succeeded remotely. Coordinator leaves this task uncertain; never retry it automatically.
      throw new Error("discord_publish_result_unknown");
    }
  };
}
