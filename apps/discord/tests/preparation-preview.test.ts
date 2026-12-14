import assert from "node:assert/strict";
import test from "node:test";
import type { ChatInputCommandInteraction } from "discord.js";
import { contestCommandV2, handleContestCommandV2 } from "../src/commands/contest-v2.js";
import { fetchPreparationPreview } from "../src/services/preparation-preview.js";

const input = {
  opportunityId: "OPP-2",
  revision: 4,
  deadlineId: "DL-application",
  stages: "research:45;draft:90:research;submit:15:draft",
  bufferMinutes: 10,
};

const env = {
  CONTEST_LEDGER_API_URL: "http://127.0.0.1:5186",
  CONTEST_LEDGER_API_TOKEN: "a".repeat(32),
};

test("encodes stages, calls the loopback preview, and adapts embeds without mentions", async () => {
  const reply = await fetchPreparationPreview(input, env, async (path, init) => {
    const url = new URL(path);
    assert.equal(url.origin, env.CONTEST_LEDGER_API_URL);
    assert.equal(url.pathname, "/v1/opportunities/OPP-2/preparation-plan");
    assert.equal(url.searchParams.get("format"), "discord");
    assert.equal(url.searchParams.get("revision"), "4");
    assert.equal(url.searchParams.get("bufferMinutes"), "10");
    assert.equal(url.searchParams.get("deadlineId"), input.deadlineId);
    assert.deepEqual(JSON.parse(url.searchParams.get("tasks")!), [
      { id: "research", durationMinutes: 45, predecessors: [] },
      { id: "draft", durationMinutes: 90, predecessors: ["research"] },
      { id: "submit", durationMinutes: 15, predecessors: ["draft"] },
    ]);
    assert.equal(init.redirect, "error");
    assert.equal(init.headers.Authorization, "Bearer " + env.CONTEST_LEDGER_API_TOKEN);
    return {
      status: 200,
      text: async () => JSON.stringify({
        embeds: [{ title: "준비 일정", description: "준비 마감", fields: [{ name: "research", value: "45분" }] }],
        allowed_mentions: { parse: ["everyone"] },
      }),
    };
  });
  assert.deepEqual(reply.allowedMentions, { parse: [] });
  assert.equal(reply.embeds[0]?.fields[0]?.name, "research");
});

test("refuses malformed input or non-loopback configuration without calling fetch", async () => {
  const request = async () => { throw new Error("unexpected HTTP call"); };
  await assert.rejects(fetchPreparationPreview({ ...input, stages: "research:+45" }, env, request), /단계 형식/);
  await assert.rejects(fetchPreparationPreview(input, { ...env, CONTEST_LEDGER_API_URL: "https://example.invalid" }, request), /127.0.0.1/);
});

test("keeps stale revision and malformed payload messages short", async () => {
  await assert.rejects(fetchPreparationPreview(input, env, async () => ({
    status: 409, text: async () => "untrusted",
  })), /공고가 수정/);
  await assert.rejects(fetchPreparationPreview(input, env, async () => ({
    status: 200, text: async () => '{"embeds":[{"title":"invalid","fields":[]}]}',
  })), /응답 형식/);
});

test("the contest command uses a private reply with the selected opportunity and stages", async () => {
  const replies: unknown[] = [];
  const strings = { opportunity: input.opportunityId, deadline: input.deadlineId, stages: input.stages };
  const integers = { revision: input.revision, buffer: input.bufferMinutes };
  const interaction = {
    options: {
      getSubcommand: () => "prep-plan",
      getString: (name: keyof typeof strings) => strings[name],
      getInteger: (name: keyof typeof integers) => integers[name],
    },
    deferReply: async (reply: unknown) => { replies.push(reply); },
    editReply: async (reply: unknown) => { replies.push(reply); },
  } as unknown as ChatInputCommandInteraction;
  const preview = { embeds: [], allowedMentions: { parse: [] as [] } };
  await handleContestCommandV2(interaction, async (selected) => {
    assert.deepEqual(selected, input);
    return preview;
  });
  assert.ok(contestCommandV2.toJSON().options?.some(option => option.name === "prep-plan"));
  assert.ok(contestCommandV2.toJSON().options?.some(option => option.name === "status"));
  assert.deepEqual(replies, [{ ephemeral: true }, preview]);
});
