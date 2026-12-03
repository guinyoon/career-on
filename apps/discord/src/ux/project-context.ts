import { listProjects, type StoredProject } from "../services/projects.js";

/**
 * Channel context for project-scoped commands (X-9).
 *
 * Resolves the project an interaction belongs to from where it was run:
 * channel → parent category (→ category of a thread's parent) → project record.
 * Commands can then make their `project` option optional and fall back to
 * autocomplete only when the command runs outside a project's channels.
 */

/** The minimum a channel needs to expose for the lookup. discord.js channels satisfy it. */
export type ChannelNode = { id: string; parentId?: string | null };

export type ProjectContextSource = {
  guildId: string | null;
  channelId: string | null;
  channel?: ChannelNode | null;
};

export type ProjectContextDeps = {
  listProjects?: () => Promise<StoredProject[]>;
  /** Looks up a channel by id; used to climb from a thread to its category. */
  fetchChannel?: (id: string) => Promise<ChannelNode | null>;
};

const MAX_DEPTH = 3;

/** Channel ids a project created and stored, so moved channels still resolve. */
export function projectChannelIds(project: StoredProject): string[] {
  return [
    project.frontendLogChannelId,
    project.backendLogChannelId,
    project.calendarChannelId,
    project.scrumChannelId,
    project.figmaChannelId,
    project.notionChannelId,
  ].filter((value): value is string => Boolean(value));
}

/**
 * Pure lookup. `chain` is the channel id followed by its ancestors (parent, grandparent).
 * A category match wins over a stored-channel match; the nearest ancestor wins first.
 */
export function findProjectForChannelChain(
  projects: StoredProject[],
  guildId: string,
  chain: string[],
): StoredProject | null {
  const inGuild = projects.filter((project) => project.guildId === guildId);
  for (const id of chain) {
    const byCategory = inGuild.find((project) => project.categoryId === id);
    if (byCategory) return byCategory;
  }
  for (const id of chain) {
    const byChannel = inGuild.find((project) => projectChannelIds(project).includes(id));
    if (byChannel) return byChannel;
  }
  return null;
}

/** Builds [channel, parent, grandparent] ids, fetching ancestors when needed. */
export async function channelAncestry(
  source: ProjectContextSource,
  fetchChannel: (id: string) => Promise<ChannelNode | null>,
): Promise<string[]> {
  const chain: string[] = [];
  let current: ChannelNode | null = source.channel
    ?? (source.channelId ? await fetchChannel(source.channelId).catch(() => null) : null);
  if (!current && source.channelId) chain.push(source.channelId);

  while (current && chain.length < MAX_DEPTH) {
    chain.push(current.id);
    const parentId = current.parentId ?? null;
    if (!parentId || chain.includes(parentId)) break;
    const parent: ChannelNode | null = await fetchChannel(parentId).catch(() => null);
    current = parent ?? { id: parentId, parentId: null };
  }
  return chain;
}

type GuildChannelLookup = {
  guild?: {
    channels: {
      cache: { get(id: string): ChannelNode | undefined };
      fetch(id: string): Promise<ChannelNode | null>;
    };
  } | null;
};

function defaultFetchChannel(interaction: GuildChannelLookup): (id: string) => Promise<ChannelNode | null> {
  return async (id) => {
    const channels = interaction.guild?.channels;
    if (!channels) return null;
    return channels.cache.get(id) ?? await channels.fetch(id).catch(() => null);
  };
}

/**
 * Resolves the project for an interaction's channel. Returns null outside a project
 * (DM, server-wide channels, or channels of a deleted project).
 */
export async function resolveProjectFromChannel(
  interaction: ProjectContextSource & GuildChannelLookup,
  deps: ProjectContextDeps = {},
): Promise<StoredProject | null> {
  if (!interaction.guildId) return null;
  const fetchChannel = deps.fetchChannel ?? defaultFetchChannel(interaction);
  const chain = await channelAncestry(interaction, fetchChannel);
  if (chain.length === 0) return null;
  const projects = await (deps.listProjects ?? listProjects)();
  return findProjectForChannelChain(projects, interaction.guildId, chain);
}
