import assert from "node:assert/strict";
import test from "node:test";
import { ChannelType, type Client } from "discord.js";
import { createRoleTaskDiscordPublisher } from "../src/services/role-task-discord-publisher.js";
import type { RoleTaskWorkerTask } from "../src/services/role-task-worker.js";

test("role publisher sends a readable Markdown attachment under the role's bot identity", async () => {
  let sent: Record<string, unknown> | undefined;
  const channel = {
    type: ChannelType.GuildText,
    messages: { fetch: async () => new Map() },
    send: async (payload: Record<string, unknown>) => { sent = payload; return { id: "12345678901234567" }; },
  };
  const client = {
    user: { id: "23456789012345678" },
    channels: { fetch: async () => channel },
  } as unknown as Client;
  const task = {
    id: "task-12345678", role: "iseol", kind: "discord.publish", workflowId: "workflow", workflowVersion: 819,
    payload: { channelId: "34567890123456789", eventMarker: "workflow:abc:iseol:readable-markdown-v1",
      content: "이설 · 최종 기획안", attachmentName: "iseol-final-plan.md", attachmentText: "# 이어봄\n\n최종 문서" },
    expiresAt: Date.now() + 60_000, attempts: 1, leaseToken: "lease", leaseUntil: Date.now() + 60_000,
  } as RoleTaskWorkerTask;
  const result = await createRoleTaskDiscordPublisher(client)(task, new AbortController().signal);
  assert.deepEqual(result, { messageId: "12345678901234567", duplicate: false });
  assert.match(String(sent?.content), /이설 · 최종 기획안/u);
  const files = sent?.files as Array<{ attachment: Buffer; name: string }>;
  assert.equal(files[0]?.name, "iseol-final-plan.md");
  assert.equal(files[0]?.attachment.toString("utf8"), "# 이어봄\n\n최종 문서");
});

test("role publisher rejects an incomplete attachment before sending", async () => {
  let sent = false;
  const channel = { type: ChannelType.GuildText, messages: { fetch: async () => new Map() }, send: async () => { sent = true; return { id: "1" }; } };
  const client = { user: { id: "23456789012345678" }, channels: { fetch: async () => channel } } as unknown as Client;
  const task = { payload: { channelId: "34567890123456789", eventMarker: "workflow:abc:iseol:readable-markdown-v1",
    content: "문서", attachmentName: "iseol-final-plan.md" } } as unknown as RoleTaskWorkerTask;
  await assert.rejects(createRoleTaskDiscordPublisher(client)(task, new AbortController().signal), /invalid_discord_publish_task/u);
  assert.equal(sent, false);
});
