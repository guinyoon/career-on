import assert from "node:assert/strict";
import test from "node:test";
import { ChannelType, type ChatInputCommandInteraction } from "discord.js";
import { handleProjectCommand, parseProjectDeleteId, projectCommand } from "../src/commands/project.js";
import type { StoredProject } from "../src/services/projects.js";
import {
  channelAncestry,
  findProjectForChannelChain,
  resolveProjectFromChannel,
  type ChannelNode,
} from "../src/ux/project-context.js";

function project(overrides: Partial<StoredProject>): StoredProject {
  return {
    id: "p1",
    name: "Rain GJ",
    guildId: "guild1",
    categoryId: "cat1",
    organization: "rain-gj",
    frontend: { owner: "rain-gj", repo: "front", url: "https://github.com/rain-gj/front" },
    backend: { owner: "rain-gj", repo: "back", url: "https://github.com/rain-gj/back" },
    ...overrides,
  };
}

const rain = project({ scrumChannelId: "scrum-moved" });
const snow = project({ id: "p2", name: "Snow", categoryId: "cat2" });
const otherGuild = project({ id: "p3", name: "Elsewhere", guildId: "guild2", categoryId: "cat3" });
const projects = [rain, snow, otherGuild];

// Synthetic channel tree: cat1 > text1 > thread1, cat2 > text2, lobby (no parent).
const channels: Record<string, ChannelNode> = {
  cat1: { id: "cat1", parentId: null },
  text1: { id: "text1", parentId: "cat1" },
  thread1: { id: "thread1", parentId: "text1" },
  cat2: { id: "cat2", parentId: null },
  text2: { id: "text2", parentId: "cat2" },
  lobby: { id: "lobby", parentId: null },
  "scrum-moved": { id: "scrum-moved", parentId: "misc" },
};
const fetchChannel = async (id: string) => channels[id] ?? null;
const contextDeps = { listProjects: async () => projects, fetchChannel };

test("pure lookup prefers the nearest category and ignores other guilds", () => {
  assert.equal(findProjectForChannelChain(projects, "guild1", ["text1", "cat1"])?.id, "p1");
  assert.equal(findProjectForChannelChain(projects, "guild1", ["text2", "cat2"])?.id, "p2");
  assert.equal(findProjectForChannelChain(projects, "guild1", ["x", "cat3"]), null);
  assert.equal(findProjectForChannelChain(projects, "guild2", ["cat3"])?.id, "p3");
  // A stored project channel that was moved out of the category still resolves.
  assert.equal(findProjectForChannelChain(projects, "guild1", ["scrum-moved", "misc"])?.id, "p1");
  assert.equal(findProjectForChannelChain(projects, "guild1", ["lobby"]), null);
});

test("ancestry climbs from a thread to its category", async () => {
  assert.deepEqual(await channelAncestry({ guildId: "guild1", channelId: "thread1" }, fetchChannel), ["thread1", "text1", "cat1"]);
  assert.deepEqual(await channelAncestry({ guildId: "guild1", channelId: "unknown" }, fetchChannel), ["unknown"]);
});

test("resolveProjectFromChannel resolves channel, thread and category; null outside", async () => {
  const at = (channelId: string, guildId: string | null = "guild1") =>
    resolveProjectFromChannel({ guildId, channelId }, contextDeps);
  assert.equal((await at("text1"))?.id, "p1");
  assert.equal((await at("thread1"))?.id, "p1");
  assert.equal((await at("cat2"))?.id, "p2");
  assert.equal(await at("lobby"), null);
  assert.equal(await at("text1", null), null);
  // The interaction's own channel object is used without a fetch.
  assert.equal((await resolveProjectFromChannel(
    { guildId: "guild1", channelId: "text2", channel: { id: "text2", parentId: "cat2" } },
    { listProjects: async () => projects, fetchChannel: async () => null },
  ))?.id, "p2");
});

test("/project delete name option is optional and create takes no options", () => {
  const json = projectCommand.toJSON();
  const remove = json.options?.find((option) => option.name === "delete") as { options?: Array<{ name: string; required?: boolean; autocomplete?: boolean }> };
  const name = remove.options?.find((option) => option.name === "name");
  assert.equal(name?.required ?? false, false);
  assert.equal(name?.autocomplete, true);
  const create = json.options?.find((option) => option.name === "create") as { options?: unknown[] };
  assert.deepEqual(create.options ?? [], []);
});

type Reply = { content?: string; ephemeral?: boolean; components?: Array<{ toJSON(): { components: Array<{ custom_id?: string }> } }> };

function deleteInteraction(channelId: string, name: string | null) {
  const replies: Reply[] = [];
  const interaction = {
    guildId: "guild1",
    channelId,
    guild: {
      id: "guild1",
      channels: {
        fetch: async (id: string) => channels[id] && {
          type: ChannelType.GuildCategory,
          permissionsFor: () => ({ has: () => id === "cat1" }),
        },
      },
    },
    user: { id: "actor" },
    memberPermissions: { has: () => true },
    inGuild: () => true,
    options: {
      getSubcommand: () => "delete",
      getString: (option: string) => (option === "name" ? name : null),
    },
    reply: async (payload: Reply) => { replies.push(payload); },
    deferReply: async () => { throw new Error("context path must not defer a public reply"); },
  };
  return { interaction: interaction as unknown as ChatInputCommandInteraction, replies };
}

test("/project delete without a name inside a project channel asks for confirmation", async () => {
  const { interaction, replies } = deleteInteraction("thread1", null);
  await handleProjectCommand(interaction, { context: contextDeps });
  assert.equal(replies.length, 1);
  const reply = replies[0]!;
  assert.equal(reply.ephemeral, true);
  assert.match(reply.content ?? "", /Rain GJ.*삭제할까요/);
  const ids = reply.components?.flatMap((row) => row.toJSON().components.map((item) => item.custom_id)) ?? [];
  assert.deepEqual(ids, ["project_delete:confirm:p1", "project_delete:cancel:p1"]);
  assert.deepEqual(parseProjectDeleteId(ids[0]!), { action: "confirm", projectId: "p1" });
});

test("/project delete without a name outside project channels explains what to do", async () => {
  const { interaction, replies } = deleteInteraction("lobby", null);
  await handleProjectCommand(interaction, { context: contextDeps });
  assert.equal(replies[0]?.ephemeral, true);
  assert.match(replies[0]?.content ?? "", /프로젝트 채널이 아니에요/);
  assert.equal(replies[0]?.components, undefined);
});

test("/project delete with a name also confirms before changing anything", async () => {
  const { interaction, replies } = deleteInteraction("lobby", "cat1");
  await handleProjectCommand(interaction, { context: contextDeps });
  assert.equal(replies[0]?.ephemeral, true);
  assert.match(replies[0]?.content ?? "", /Rain GJ.*삭제할까요/);
});

test("/project delete denies a target where the actor cannot manage channels", async () => {
  const { interaction, replies } = deleteInteraction("lobby", "cat2");
  await handleProjectCommand(interaction, { context: contextDeps });
  assert.match(replies[0]?.content ?? "", /권한/);
  assert.equal(replies[0]?.components, undefined);
});
