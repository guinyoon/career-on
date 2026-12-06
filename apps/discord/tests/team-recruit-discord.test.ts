import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import type { StoredProject } from "../src/services/projects.js";
import { TeamRecruitStore, type IdSource } from "../src/services/team-recruit.js";
import {
  buildRecruitId,
  handleRecruitButton,
  handleRecruitCommand,
  handleRecruitModal,
  handleRecruitSelect,
  parseRecruitId,
  recruitCommand,
  runTeamRecruitSweep,
  type TeamRecruitDeps,
} from "../src/services/team-recruit-discord.js";

// F-13 Discord flow with stubbed interactions. No bot token, no Discord login, no real users.
const workDir = mkdtempSync(join(tmpdir(), "team-recruit-discord-"));
after(() => rmSync(workDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));

const NOW = Date.parse("2026-12-05T00:00:00Z");
const project: StoredProject = {
  id: "proj-a",
  name: "Synthetic Project",
  guildId: "guild-a",
  categoryId: "category-a",
  organization: "synthetic-org",
  frontend: { owner: "synthetic-org", repo: "web", url: "https://example.invalid/web" },
  backend: { owner: "synthetic-org", repo: "api", url: "https://example.invalid/api" },
};
const env = {
  TEAM_RECRUIT_API_URL: "http://127.0.0.1:5186",
  TEAM_RECRUIT_API_TOKEN: "T".repeat(40),
  TEAM_RECRUIT_ACTOR_BINDINGS: JSON.stringify([{ guildId: "guild-a", userId: "member-1", actorRef: "opaque:actor-1" }]),
};

function toJson(value: any): any {
  if (value && typeof value.toJSON === "function") return value.toJSON();
  if (Array.isArray(value)) return value.map(toJson);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, toJson(item)]));
  return value;
}

type Call = { method: string; payload: any };

function harness(name: string, options: { fetchStatus?: number } = {}) {
  let n = 0;
  const nextId: IdSource = (prefix) => `${prefix}_${(++n).toString(16).padStart(12, "0")}`;
  const fetchCalls: string[] = [];
  const posts: any[] = [];
  const refreshed: any[] = [];
  let clock = NOW;
  const deps: TeamRecruitDeps = {
    store: new TeamRecruitStore(join(workDir, `${name}.json`)),
    clock: () => clock,
    env,
    nextId,
    fetchImpl: async (url, init) => {
      fetchCalls.push(String(url) + " " + JSON.stringify(init?.body ?? null));
      const status = options.fetchStatus ?? 200;
      return new Response(JSON.stringify({ schemaVersion: 1, projectId: "PRJ-1", tasks: [], nextCursor: null }), { status });
    },
    context: { listProjects: async () => [project], fetchChannel: async (id) => ({ id, parentId: id === "channel-a" ? "category-a" : null }) },
    findProject: async (id) => (id === project.id ? project : null),
    canLead: async (interaction) => (interaction.user as { id: string }).id === "lead-a",
    refreshPost: async (_client, recruitment, state) => {
      const { recruitPostPayload } = await import("../src/services/team-recruit-discord.js");
      refreshed.push(toJson(recruitPostPayload(recruitment, state)));
    },
  };
  return { deps, fetchCalls, posts, refreshed, setClock: (value: number) => { clock = value; } };
}

function interaction(customIdOrCommand: { customId?: string; subcommand?: string }, userId: string, extra: Record<string, unknown> = {}) {
  const calls: Call[] = [];
  const record = (method: string) => async (payload?: unknown) => { calls.push({ method, payload: toJson(payload) }); };
  const value = {
    customId: customIdOrCommand.customId,
    commandName: "recruit",
    guildId: "guild-a",
    guild: { id: "guild-a" },
    channelId: "channel-a",
    channel: { id: "channel-a", parentId: "category-a" },
    client: null,
    user: { id: userId },
    values: [] as string[],
    inGuild: () => true,
    options: { getSubcommand: () => customIdOrCommand.subcommand ?? "" },
    reply: record("reply"),
    showModal: record("showModal"),
    deferReply: record("deferReply"),
    editReply: record("editReply"),
    update: record("update"),
    ...extra,
  };
  return { interaction: value as any, calls };
}

function modal(customId: string, userId: string, fields: Record<string, string>, posts: any[] = []) {
  return interaction({ customId }, userId, {
    fields: { getTextInputValue: (key: string) => fields[key] ?? "" },
    channel: {
      id: "channel-a",
      send: async (payload: unknown) => { posts.push(toJson(payload)); return { id: `message-${posts.length}` }; },
    },
  });
}

async function openRecruitment(h: ReturnType<typeof harness>, fields: Record<string, string> = {}) {
  const submit = modal(buildRecruitId({ action: "open", projectId: "proj-a" }), "lead-a", {
    roles: "프론트엔드, 디자이너", skills: "React", deadline: "2026-12-20 18:00", slots: "2", backend_project: "PRJ-1", ...fields,
  }, h.posts);
  assert.equal(await handleRecruitModal(submit.interaction, h.deps), true);
  return submit.calls;
}

test("slash command has open, mine and forget and custom ids round-trip under 100 chars", () => {
  const json = recruitCommand.toJSON();
  assert.equal(json.name, "recruit");
  assert.deepEqual((json.options ?? []).map((option: any) => option.name), ["open", "mine", "forget"]);
  const ids = [
    { action: "open", projectId: "proj-a" },
    { action: "apply", recruitmentId: "rc_000000000001" },
    { action: "note", recruitmentId: "rc_000000000001", roleIndex: 3 },
    { action: "decide", recruitmentId: "rc_000000000001", applicationId: "ap_000000000002", decision: "decline" },
  ] as const;
  for (const id of ids) {
    const built = buildRecruitId(id);
    assert.ok(built.length <= 100);
    assert.deepEqual(parseRecruitId(built), id);
  }
  for (const bad of ["team_recruit:apply:../x", "team_recruit:decide:rc_000000000001:ap_1:accept", "team_recruit:note:rc_000000000001:10", "other:apply:rc_000000000001"]) {
    assert.equal(parseRecruitId(bad), null, bad);
  }
});

test("open: only a lead inside a project channel gets the modal", async () => {
  const h = harness("open-gate");
  const outside = interaction({ subcommand: "open" }, "lead-a", { channelId: "lobby", channel: { id: "lobby", parentId: null } });
  await handleRecruitCommand(outside.interaction, h.deps);
  assert.match(outside.calls[0]!.payload.content, /프로젝트 채널 안에서/);
  const member = interaction({ subcommand: "open" }, "member-1");
  await handleRecruitCommand(member.interaction, h.deps);
  assert.match(member.calls[0]!.payload.content, /리드만/);
  const lead = interaction({ subcommand: "open" }, "lead-a");
  await handleRecruitCommand(lead.interaction, h.deps);
  assert.equal(lead.calls[0]!.method, "showModal");
  assert.equal(lead.calls[0]!.payload.custom_id, "team_recruit:open:proj-a");
  assert.equal(lead.calls[0]!.payload.components.length, 5);
});

test("open modal verifies the backend project, posts counts only and stores the message id", async () => {
  const h = harness("open-post");
  const calls = await openRecruitment(h);
  assert.deepEqual(calls.map((call) => call.method), ["deferReply", "editReply"]);
  assert.match(calls[1]!.payload.content, /모집 글을 올렸어요/);
  assert.equal(h.fetchCalls.length, 1);
  assert.match(h.fetchCalls[0]!, /\/v1\/projects\/PRJ-1\/tasks\?limit=1 null$/);
  assert.equal(h.posts.length, 1);
  assert.match(h.posts[0].content, /PRJ-1 \(확인됨\)/);
  assert.match(h.posts[0].content, /지원 0명 · 합류 0명/);
  assert.deepEqual(h.posts[0].allowedMentions, { parse: [] });
  const state = await h.deps.store!.read();
  assert.equal(state.recruitments[0]!.messageId, "message-1");

  const notFound = harness("open-404", { fetchStatus: 404 });
  const rejected = await openRecruitment(notFound);
  assert.match(rejected[1]!.payload.content, /찾을 수 없거나/);
  assert.equal(notFound.posts.length, 0);
  assert.equal((await notFound.deps.store!.read()).recruitments.length, 0);

  const invalid = harness("open-invalid");
  const bad = await openRecruitment(invalid, { deadline: "어제" });
  assert.equal(bad[0]!.method, "reply");
  assert.equal(invalid.fetchCalls.length, 0);
});

test("apply → role picker → note modal; note stays out of the public post; lead-only review shows it", async () => {
  const h = harness("apply");
  await openRecruitment(h);
  const rid = (await h.deps.store!.read()).recruitments[0]!.id;

  const apply = interaction({ customId: buildRecruitId({ action: "apply", recruitmentId: rid }) }, "member-1");
  assert.equal(await handleRecruitButton(apply.interaction, h.deps), true);
  const select = apply.calls[0]!.payload.components[0].components[0];
  assert.equal(select.custom_id, `team_recruit:role:${rid}`);
  assert.deepEqual(select.options.map((option: any) => option.label), ["프론트엔드", "디자이너"]);

  const pick = interaction({ customId: select.custom_id }, "member-1", { values: ["1"] });
  assert.equal(await handleRecruitSelect(pick.interaction, h.deps), true);
  assert.equal(pick.calls[0]!.payload.custom_id, `team_recruit:note:${rid}:1`);

  const note = modal(`team_recruit:note:${rid}:1`, "member-1", { note: "비공개 소개 문장" });
  await handleRecruitModal(note.interaction, h.deps);
  assert.match(note.calls[0]!.payload.content, /디자이너\(으\)로 지원했어요/);
  assert.equal(h.refreshed.length, 1);
  assert.match(h.refreshed[0].content, /지원 1명/);
  assert.ok(!JSON.stringify(h.refreshed).includes("비공개 소개 문장"));
  assert.ok(!JSON.stringify(h.refreshed).includes("member-1"));

  const leadApply = interaction({ customId: buildRecruitId({ action: "apply", recruitmentId: rid }) }, "lead-a");
  await handleRecruitButton(leadApply.interaction, h.deps);
  assert.match(leadApply.calls[0]!.payload.content, /리드는 지원할 수 없어요/);

  const peek = interaction({ customId: buildRecruitId({ action: "review", recruitmentId: rid }) }, "member-2");
  await handleRecruitButton(peek.interaction, h.deps);
  assert.match(peek.calls[0]!.payload.content, /리드만/);
  assert.ok(!JSON.stringify(peek.calls).includes("비공개 소개 문장"));

  const review = interaction({ customId: buildRecruitId({ action: "review", recruitmentId: rid }) }, "lead-a");
  await handleRecruitButton(review.interaction, h.deps);
  assert.equal(review.calls[0]!.payload.ephemeral, true);
  assert.match(review.calls[0]!.payload.content, /비공개 소개 문장/);
  assert.equal(review.calls[0]!.payload.components.length, 1);
});

test("accept is lead-only and idempotent, links with an opaque actorRef and never calls the backend with Discord ids", async () => {
  const h = harness("accept");
  await openRecruitment(h);
  const rid = (await h.deps.store!.read()).recruitments[0]!.id;
  await handleRecruitModal(modal(`team_recruit:note:${rid}:0`, "member-1", { note: "메모" }).interaction, h.deps);
  const appId = (await h.deps.store!.read()).applications[0]!.id;
  const acceptId = buildRecruitId({ action: "decide", recruitmentId: rid, applicationId: appId, decision: "accept" });
  const fetchesBefore = h.fetchCalls.length;

  const intruder = interaction({ customId: acceptId }, "member-1");
  await handleRecruitButton(intruder.interaction, h.deps);
  assert.match(intruder.calls[0]!.payload.content, /리드만/);

  const first = interaction({ customId: acceptId }, "lead-a");
  await handleRecruitButton(first.interaction, h.deps);
  assert.equal(first.calls[0]!.method, "update");
  assert.match(first.calls[0]!.payload.content, /합류 확정/);
  assert.match(first.calls[0]!.payload.content, /Needs backend/);
  const second = interaction({ customId: acceptId }, "lead-a");
  await handleRecruitButton(second.interaction, h.deps);
  assert.match(second.calls[0]!.payload.content, /이미 합류가 확정된/);

  const state = await h.deps.store!.read();
  assert.equal(state.memberships.length, 1);
  assert.deepEqual(state.memberships[0]!.backendLink, { status: "needs_backend", actorRef: "opaque:actor-1" });
  assert.equal(state.applications[0]!.note, null);
  assert.equal(h.fetchCalls.length, fetchesBefore, "accept sends nothing to the backend");
  assert.ok(!h.fetchCalls.join("\n").includes("member-1"));
});

test("withdraw, mine, close and forget act on the caller's own records only", async () => {
  const h = harness("self-service");
  await openRecruitment(h);
  const rid = (await h.deps.store!.read()).recruitments[0]!.id;
  await handleRecruitModal(modal(`team_recruit:note:${rid}:0`, "member-1", { note: "메모 1" }).interaction, h.deps);
  await handleRecruitModal(modal(`team_recruit:note:${rid}:1`, "member-2", { note: "메모 2" }).interaction, h.deps);

  const mine = interaction({ subcommand: "mine" }, "member-1");
  await handleRecruitCommand(mine.interaction, h.deps);
  assert.equal(mine.calls[0]!.payload.ephemeral, true);
  assert.match(mine.calls[0]!.payload.content, /프론트엔드 · 검토 대기/);
  assert.ok(!mine.calls[0]!.payload.content.includes("member-2"));
  assert.ok(!mine.calls[0]!.payload.content.includes("메모 2"));

  const closeByMember = interaction({ customId: buildRecruitId({ action: "close", recruitmentId: rid }) }, "member-1");
  await handleRecruitButton(closeByMember.interaction, h.deps);
  assert.match(closeByMember.calls[0]!.payload.content, /리드만/);

  const withdraw = interaction({ customId: buildRecruitId({ action: "withdraw", recruitmentId: rid }) }, "member-1");
  await handleRecruitButton(withdraw.interaction, h.deps);
  assert.match(withdraw.calls[0]!.payload.content, /삭제했어요/);
  let state = await h.deps.store!.read();
  assert.deepEqual(state.applications.map((item) => item.userId), ["member-2"]);

  const close = interaction({ customId: buildRecruitId({ action: "close", recruitmentId: rid }) }, "lead-a");
  await handleRecruitButton(close.interaction, h.deps);
  assert.match(close.calls[0]!.payload.content, /마감했어요/);
  assert.match(h.refreshed.at(-1).content, /마감 사유: 리드가 마감/);
  assert.equal(h.refreshed.at(-1).components[0].components[0].disabled, true);

  const forget = interaction({ subcommand: "forget" }, "member-2");
  await handleRecruitCommand(forget.interaction, h.deps);
  assert.match(forget.calls[0]!.payload.content, /지원 1건/);
  state = await h.deps.store!.read();
  assert.equal(state.applications.length, 0);
  assert.ok(!readFileSync(h.deps.store!.path, "utf8").includes("메모"));
});

test("sweep closes at the deadline, refreshes the post and purges after retention", async () => {
  const h = harness("sweep");
  await openRecruitment(h);
  const recruitment = (await h.deps.store!.read()).recruitments[0]!;
  h.setClock(Date.parse(recruitment.deadlineAt) - 1);
  assert.deepEqual(await runTeamRecruitSweep(h.deps), { closed: 0, purged: 0 });
  h.setClock(Date.parse(recruitment.deadlineAt));
  assert.deepEqual(await runTeamRecruitSweep(h.deps), { closed: 1, purged: 0 });
  assert.match(h.refreshed.at(-1).content, /마감 사유: 마감 시각 도래/);
  const apply = interaction({ customId: buildRecruitId({ action: "apply", recruitmentId: recruitment.id }) }, "member-1");
  await handleRecruitButton(apply.interaction, h.deps);
  assert.match(apply.calls[0]!.payload.content, /마감된 모집/);
  h.setClock(Date.parse(recruitment.deadlineAt) + 30 * 86_400_000);
  assert.deepEqual(await runTeamRecruitSweep(h.deps), { closed: 0, purged: 1 });
  assert.equal((await h.deps.store!.read()).recruitments.length, 0);
});
