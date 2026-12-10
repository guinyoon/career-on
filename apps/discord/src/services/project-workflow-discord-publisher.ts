import { ChannelType, type Client, type TextChannel } from "discord.js";
import { projectWorkflowCard } from "./project-workflow-discord-controls.js";
import type { ProjectWorkflow, ProjectWorkflowStage, SQLiteProjectWorkflowStore } from "./project-workflow.js";

const outputChannelByStage: Partial<Record<ProjectWorkflowStage, string>> = {
  research: "research",
  debate: "discussion",
  development: "backend",
  troubleshooting: "backend",
  security_review: "security",
  code_review: "contracts",
};

/** Best-effort Discord projection of the durable workflow ledger. */
export function createProjectWorkflowDiscordPublisher(client: Client, store: SQLiteProjectWorkflowStore) {
  return async (workflow: ProjectWorkflow): Promise<void> => {
    if (!workflow.guildId || !workflow.channels || !workflow.categoryId) return;
    const guild = await client.guilds.fetch(workflow.guildId).catch(() => null);
    if (!guild) return;
    const transition = workflow.transitions.at(-1);
    const artifact = transition ? workflow.artifacts?.find((item) => item.ref === transition.outputRef && item.digest === transition.digest) : undefined;
    const targetKey = artifact ? outputChannelByStage[artifact.stage] : undefined;
    if (targetKey) {
      const channel = await guild.channels.fetch(workflow.channels[targetKey]!).catch(() => null);
      if (channel?.type === ChannelType.GuildText) await publishOnce(channel, transition!.eventId, artifact!.text);
    }
    if (workflow.controlMessageId) {
      const overviewId = workflow.channels.overview;
      const channel = overviewId ? await guild.channels.fetch(overviewId).catch(() => null) : null;
      if (channel?.type === ChannelType.GuildText) {
        const message = await channel.messages.fetch(workflow.controlMessageId).catch(() => null);
        if (message) await message.edit(projectWorkflowCard(workflow)).catch(() => undefined);
      }
    }
  };
}

async function publishOnce(channel: TextChannel, eventId: string, text: string): Promise<void> {
  const chunks = split(text, 1_800);
  const markerPrefix = `||workflow-event:${eventId}:`;
  const recent = await channel.messages.fetch({ limit: 100 }).catch(() => null);
  const published = new Set<number>();
  for (const message of recent?.values() ?? []) {
    const escapedId = eventId.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
    const match = new RegExp(`\\|\\|workflow-event:${escapedId}:(\\d+)/(\\d+)\\|\\|`, "u").exec(message.content);
    if (match && Number(match[2]) === chunks.length) published.add(Number(match[1]));
  }
  for (const [index, chunk] of chunks.entries()) {
    if (published.has(index + 1)) continue;
    const marker = `${markerPrefix}${index + 1}/${chunks.length}||`;
    await channel.send({
      content: `${marker}\n${chunk}`,
      allowedMentions: { parse: [] },
    });
  }
}

function split(text: string, limit: number): string[] {
  const value = text.trim();
  if (!value) return ["(빈 결과)"];
  const chunks: string[] = [];
  for (let offset = 0; offset < value.length; offset += limit) chunks.push(value.slice(offset, offset + limit));
  return chunks;
}
