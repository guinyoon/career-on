import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { ChannelType } from "discord.js";
import { provisionProjectWorkflowSpace, validateWorkflowSpaceForReset, type ProjectWorkflowDiscordPort } from "../src/services/project-workflow-discord.js";
import { SQLiteProjectWorkflowStore } from "../src/services/project-workflow.js";

function withStore(run: (store: SQLiteProjectWorkflowStore) => void | Promise<void>): Promise<void> {
  const directory = mkdtempSync(join(tmpdir(), "project-workflow-discord-"));
  const store = new SQLiteProjectWorkflowStore(join(directory, "workflow.sqlite"));
  return Promise.resolve().then(() => run(store)).finally(() => { store.close(); rmSync(directory, { recursive: true, force: true }); });
}

class FakeDiscordPort implements ProjectWorkflowDiscordPort {
  categories = new Map<string, string>();
  channels = new Map<string, string>();
  createdCategories = 0;
  createdChannels = 0;

  async ensureCategory(input: { workflowId: string; name: string; existingId?: string }): Promise<string> {
    const prior = this.categories.get(input.workflowId);
    if (prior) return prior;
    const id = `category-${input.workflowId}`;
    this.categories.set(input.workflowId, id);
    this.createdCategories += 1;
    return id;
  }

  async ensureTextChannel(input: { workflowId: string; categoryId: string; key: string; name: string; existingId?: string; marker: string }): Promise<string> {
    const prior = this.channels.get(`${input.workflowId}:${input.key}`);
    if (prior) return prior;
    const id = `channel-${input.workflowId}-${input.key}-${this.createdChannels + 1}`;
    this.channels.set(`${input.workflowId}:${input.key}`, id);
    this.createdChannels += 1;
    return id;
  }
}

function create(store: SQLiteProjectWorkflowStore) {
  return store.create({ id: "workflow-a1b2c3", idempotencyKey: "brief:1", ownerId: "owner", guildId: "guild", title: "안전한 공공서비스", source: { kind: "brief", ref: "attachment:1" }, now: 1_000 });
}

test("workflow space follows Iseol project conventions and is idempotent", () => withStore(async (store) => {
  const workflow = create(store);
  const port = new FakeDiscordPort();
  const first = await provisionProjectWorkflowSpace({ store, port, workflowId: workflow.id, guildId: workflow.guildId, actorId: workflow.ownerId, now: 2_000 });
  const second = await provisionProjectWorkflowSpace({ store, port, workflowId: workflow.id, guildId: workflow.guildId, actorId: workflow.ownerId, now: 3_000 });
  assert.equal(first.categoryName, "📁 안전한 공공서비스 · a1b2c3");
  assert.ok(first.channels.overview && first.channels.research && first.channels.discussion && first.channels.security);
  assert.equal(port.createdCategories, 1);
  assert.equal(port.createdChannels, Object.keys(first.channels).length);
  assert.deepEqual(second.channels, first.channels);
  assert.equal(store.get(workflow.id)?.categoryId, first.categoryId);
}));

test("workflow space is owner-only and bound to its original guild", () => withStore(async (store) => {
  const workflow = create(store);
  const port = new FakeDiscordPort();
  await assert.rejects(() => provisionProjectWorkflowSpace({ store, port, workflowId: workflow.id, guildId: "other-guild", actorId: workflow.ownerId }), /workflow_guild_mismatch/u);
  await assert.rejects(() => provisionProjectWorkflowSpace({ store, port, workflowId: workflow.id, guildId: workflow.guildId, actorId: "other-owner" }), /owner_only/u);
  assert.equal(port.createdCategories, 0);
}));

test("partial Discord provisioning resumes missing channels without duplicating existing IDs", () => withStore(async (store) => {
  const workflow = create(store);
  const port = new FakeDiscordPort();
  const first = await provisionProjectWorkflowSpace({ store, port, workflowId: workflow.id, guildId: workflow.guildId, actorId: workflow.ownerId });
  const saved = store.get(workflow.id)!;
  const deletedKey = "security";
  port.channels.delete(`${workflow.id}:${deletedKey}`);
  const second = await provisionProjectWorkflowSpace({ store, port, workflowId: workflow.id, guildId: workflow.guildId, actorId: workflow.ownerId });
  assert.equal(port.createdCategories, 1);
  assert.equal(port.createdChannels, Object.keys(first.channels).length + 1);
  assert.equal(second.categoryId, first.categoryId);
  assert.notEqual(second.channels[deletedKey], saved.channels?.[deletedKey]);
}));

test("workflow room reset preflights ownership and refuses any unmanaged child before deletion", () => {
  const category = { id: "category-1", type: ChannelType.GuildCategory, guildId: "guild", name: "📁 안전한 공공서비스 · a1b2c3" };
  const managed = { id: "text-1", type: ChannelType.GuildText, parentId: category.id, topic: "career-project-workflow:workflow-a1b2c3:overview" };
  assert.deepEqual(validateWorkflowSpaceForReset({ workflowId: "workflow-a1b2c3", guildId: "guild", categoryId: category.id,
    category, expectedCategoryName: category.name, children: [managed] }), [managed]);
  assert.throws(() => validateWorkflowSpaceForReset({ workflowId: "workflow-a1b2c3", guildId: "guild", categoryId: category.id,
    category, expectedCategoryName: category.name, children: [managed, { ...managed, id: "foreign", topic: null }] }), /workflow_space_contains_unmanaged_channel/u);
  assert.throws(() => validateWorkflowSpaceForReset({ workflowId: "workflow-a1b2c3", guildId: "other-guild", categoryId: category.id,
    category, expectedCategoryName: category.name, children: [managed] }), /workflow_category_binding_conflict/u);
});
