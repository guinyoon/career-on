import { z } from "zod";
import { ChannelType, type Guild, type GuildBasedChannel, type TextChannel } from "discord.js";
import { SQLiteProjectWorkflowStore, type ProjectWorkflow } from "./project-workflow.js";

export const PROJECT_WORKFLOW_CHANNELS = {
  overview: "📌・프로젝트",
  specification: "📄・기획안",
  research: "🔎・자료",
  discussion: "💬・토론",
  backend: "🛠・개발",
  security: "🛡️・검수",
} as const;

export type ProjectWorkflowChannelKey = keyof typeof PROJECT_WORKFLOW_CHANNELS;

export function validateWorkflowSpaceForReset(input: {
  workflowId: string;
  guildId: string;
  categoryId: string;
  category: { id: string; type: number; guildId: string; name: string } | null;
  expectedCategoryName: string;
  children: Array<{ id: string; type: number; parentId: string | null; topic: string | null }>;
}): Array<{ id: string; type: number; parentId: string | null; topic: string | null }> {
  if (!input.category) return [];
  if (input.category.id !== input.categoryId || input.category.type !== ChannelType.GuildCategory
    || input.category.guildId !== input.guildId || input.category.name !== input.expectedCategoryName) {
    throw new Error("workflow_category_binding_conflict");
  }
  const children = input.children.filter((channel) => channel.parentId === input.categoryId);
  if (children.some((channel) => channel.type !== ChannelType.GuildText
    || !channel.topic?.startsWith(`career-project-workflow:${input.workflowId}:`))) {
    throw new Error("workflow_space_contains_unmanaged_channel");
  }
  return children;
}

export interface ProjectWorkflowDiscordPort {
  ensureCategory(input: { workflowId: string; name: string; existingId?: string }): Promise<string>;
  ensureTextChannel(input: {
    workflowId: string;
    categoryId: string;
    key: ProjectWorkflowChannelKey;
    name: string;
    existingId?: string;
    marker: string;
  }): Promise<string>;
  pruneUnusedWorkflowChannels?(input: { workflowId: string; categoryId: string; keepChannelIds: ReadonlySet<string> }): Promise<number>;
  deleteWorkflowSpace(input: { workflowId: string; categoryId: string; categoryName: string }): Promise<number>;
}

/** Discord adapter that reuses only channels bearing this workflow's exact marker. */
export class DiscordGuildProjectWorkflowPort implements ProjectWorkflowDiscordPort {
  private readonly channels = new Map<string, GuildBasedChannel>();
  private loaded = false;
  private readonly permissionOverwrites?: Array<{ id: string; type: number; allow: bigint; deny: bigint }>;

  constructor(private readonly guild: Guild, sourceChannel?: TextChannel) {
    this.permissionOverwrites = sourceChannel?.permissionOverwrites.cache.map((overwrite) => ({
      id: overwrite.id,
      type: overwrite.type,
      allow: overwrite.allow.bitfield,
      deny: overwrite.deny.bitfield,
    }));
  }

  async ensureCategory(input: { workflowId: string; name: string; existingId?: string }): Promise<string> {
    await this.loadChannels();
    const byId = input.existingId ? this.channels.get(input.existingId) : undefined;
    const current = byId ?? [...this.channels.values()].find((channel) =>
      channel.type === ChannelType.GuildCategory && channel.name === input.name);
    if (current) {
      if (current.type !== ChannelType.GuildCategory || current.name !== input.name || current.guildId !== this.guild.id) {
        throw new Error("workflow_category_binding_conflict");
      }
      if (input.existingId && !byId) {
        const children = [...this.channels.values()].filter((channel) => channel.parentId === current.id);
        if (children.some((channel) => channel.type !== ChannelType.GuildText
          || !channel.topic?.startsWith(`career-project-workflow:${input.workflowId}:`))) {
          throw new Error("workflow_space_contains_unmanaged_channel");
        }
      }
      return current.id;
    }
    const created = await this.guild.channels.create({
      name: input.name,
      type: ChannelType.GuildCategory,
      reason: `project workflow ${input.workflowId}`,
      ...(this.permissionOverwrites ? { permissionOverwrites: this.permissionOverwrites } : {}),
    });
    this.channels.set(created.id, created);
    return created.id;
  }

  async ensureTextChannel(input: {
    workflowId: string;
    categoryId: string;
    key: ProjectWorkflowChannelKey;
    name: string;
    existingId?: string;
    marker: string;
  }): Promise<string> {
    await this.loadChannels();
    const byId = input.existingId ? this.channels.get(input.existingId) : undefined;
    const matches = byId ? [byId] : [...this.channels.values()].filter((channel) => channel.parentId === input.categoryId && channel.name === input.name);
    if (matches.length > 1) throw new Error("workflow_channel_ambiguous");
    const current = matches[0];
    if (current) {
      if (current.type !== ChannelType.GuildText || current.parentId !== input.categoryId
        || current.topic !== input.marker || current.guildId !== this.guild.id) {
        throw new Error("workflow_channel_binding_conflict");
      }
      if (current.name !== input.name) await current.setName(input.name, `project workflow ${input.workflowId} channel ${input.key} rename`);
      return current.id;
    }
    const created = await this.guild.channels.create({
      name: input.name,
      type: ChannelType.GuildText,
      parent: input.categoryId,
      topic: input.marker,
      reason: `project workflow ${input.workflowId} channel ${input.key}`,
      ...(this.permissionOverwrites ? { permissionOverwrites: this.permissionOverwrites } : {}),
    });
    this.channels.set(created.id, created);
    return created.id;
  }

  async pruneUnusedWorkflowChannels(input: { workflowId: string; categoryId: string; keepChannelIds: ReadonlySet<string> }): Promise<number> {
    await this.loadChannels();
    let deleted = 0;
    for (const channel of this.channels.values()) {
      if (channel.type !== ChannelType.GuildText || channel.parentId !== input.categoryId || input.keepChannelIds.has(channel.id)
        || !channel.topic?.startsWith(`career-project-workflow:${input.workflowId}:`)) continue;
      const messages = await channel.messages.fetch({ limit: 1 }).catch(() => null);
      if (messages?.size !== 0) continue;
      await channel.delete(`project workflow ${input.workflowId}: remove unused empty channel`);
      this.channels.delete(channel.id);
      deleted += 1;
    }
    return deleted;
  }

  async deleteWorkflowSpace(input: { workflowId: string; categoryId: string; categoryName: string }): Promise<number> {
    await this.loadChannels();
    const category = this.channels.get(input.categoryId);
    if (!category) return 0;
    const children = validateWorkflowSpaceForReset({ workflowId: input.workflowId, guildId: this.guild.id,
      categoryId: input.categoryId,
      category: category ? { id: category.id, type: category.type, guildId: category.guildId, name: category.name } : null,
      expectedCategoryName: input.categoryName,
      children: [...this.channels.values()].map((channel) => ({ id: channel.id, type: channel.type,
        parentId: channel.parentId, topic: "topic" in channel ? channel.topic ?? null : null })) });
    // Preflight the entire category before deleting anything so unmanaged history is never consumed.
    for (const child of children) {
      const channel = this.channels.get(child.id);
      if (!channel) throw new Error("workflow_channel_binding_conflict");
      await channel.delete(`project workflow ${input.workflowId}: owner-requested room reset`);
      this.channels.delete(channel.id);
    }
    await category.delete(`project workflow ${input.workflowId}: owner-requested room reset`);
    this.channels.delete(category.id);
    return children.length + 1;
  }

  private async loadChannels(): Promise<void> {
    if (this.loaded) return;
    const channels = await this.guild.channels.fetch();
    for (const channel of channels.values()) if (channel) this.channels.set(channel.id, channel);
    this.loaded = true;
  }
}

export interface ProjectWorkflowSpace {
  workflowId: string;
  categoryId: string;
  categoryName: string;
  channels: Record<ProjectWorkflowChannelKey, string>;
  workflow: ProjectWorkflow;
}

export async function provisionProjectWorkflowSpace(input: {
  store: SQLiteProjectWorkflowStore;
  port: ProjectWorkflowDiscordPort;
  workflowId: string;
  guildId: string;
  actorId: string;
  resetExistingBinding?: boolean;
  now?: number;
}): Promise<ProjectWorkflowSpace> {
  const workflow = input.store.get(input.workflowId);
  if (!workflow) throw new Error("workflow_not_found");
  if (workflow.ownerId !== input.actorId) throw new Error("owner_only");
  if (workflow.guildId !== input.guildId) throw new Error("workflow_guild_mismatch");

  const categoryName = projectWorkflowCategoryName(workflow.title, workflow.id);
  const categoryId = await input.port.ensureCategory({
    workflowId: workflow.id,
    name: categoryName,
    ...(workflow.categoryId ? { existingId: workflow.categoryId } : {}),
  });
  const channels = {} as Record<ProjectWorkflowChannelKey, string>;
  for (const [key, name] of Object.entries(PROJECT_WORKFLOW_CHANNELS) as Array<[ProjectWorkflowChannelKey, string]>) {
    const existingId = workflow.channels?.[key];
    channels[key] = await input.port.ensureTextChannel({
      workflowId: workflow.id,
      categoryId,
      key,
      name,
      ...(existingId ? { existingId } : {}),
      marker: `career-project-workflow:${workflow.id}:${key}`,
    });
  }

  await input.port.pruneUnusedWorkflowChannels?.({ workflowId: workflow.id, categoryId, keepChannelIds: new Set(Object.values(channels)) });

  const sameBinding = workflow.categoryId === categoryId
    && (Object.keys(channels) as ProjectWorkflowChannelKey[]).every((key) => workflow.channels?.[key] === channels[key]);
  const saved = sameBinding ? workflow : input.resetExistingBinding
    ? input.store.resetDiscordProject(workflow.id, input.actorId, workflow.version, categoryId, channels, input.now)
    : input.store.setDiscordProject(workflow.id, input.actorId, workflow.version, categoryId, channels, input.now);
  return { workflowId: workflow.id, categoryId, categoryName, channels, workflow: saved };
}

export function projectWorkflowCategoryName(title: string, workflowId: string): string {
  const safeTitle = z.string().trim().min(2).max(160).parse(title)
    .replace(/[\r\n\t]/gu, " ")
    .replace(/\s+/gu, " ")
    .replace(/[\/:*?"<>|]/gu, "-")
    .trim()
    .slice(0, 68);
  const shortId = z.string().regex(/^[A-Za-z0-9_-]{6,120}$/u).parse(workflowId).slice(-6);
  return `📁 ${safeTitle} · ${shortId}`;
}
