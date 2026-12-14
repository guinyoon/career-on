import assert from "node:assert/strict";
import test from "node:test";
import { contestPublicationHoldReason, contestVoteComponents, hasLegacyContestVoteButton } from "../src/services/contest-feed.js";
import { executeContestPlanning, type ContestPlanningDependencies } from "../src/services/contest-planning.js";
import { startContestAudienceFeedPolling } from "../src/services/contest-audience-feed.js";
import { safeErrorType } from "../src/services/safe-error.js";
import { handleContestApplicationButton, handleContestPlanButton, handleContestVoteButton } from "../src/commands/contest.js";

const contest = {
  id: "contest-1",
  title: "청소년 AI 아이디어 공모전",
  url: "https://example.org/notice/1",
  homepage: "https://example.org/apply/1",
  field: "AI",
  target: "고등학생",
  host: "공공기관",
  period: "2026-12-20",
  status: "접수 중",
  totalPrize: "100만원",
  attachments: [],
  planningStatus: undefined,
};

test("manual founder-submitted contest intake leaves audience crawler polling disabled by default", () => {
  const previousFlag = process.env.CONTEST_AUTO_COLLECTOR_ENABLED;
  const previousSetInterval = globalThis.setInterval;
  let timers = 0;
  process.env.CONTEST_AUTO_COLLECTOR_ENABLED = "false";
  globalThis.setInterval = (() => { timers += 1; return 0 as unknown as NodeJS.Timeout; }) as typeof setInterval;
  try {
    startContestAudienceFeedPolling({} as never);
    assert.equal(timers, 0);
  } finally {
    globalThis.setInterval = previousSetInterval;
    if (previousFlag === undefined) delete process.env.CONTEST_AUTO_COLLECTOR_ENABLED;
    else process.env.CONTEST_AUTO_COLLECTOR_ENABLED = previousFlag;
  }
});

test("expired contest cards disable planning and application actions but keep the official link", () => {
  const buttons = contestVoteComponents("vote-1", "https://example.org/apply", false, undefined, false, true)
    .flatMap((row) => row.toJSON().components);
  assert.equal(buttons.length, 3);
  assert.equal(buttons[0]?.disabled, true);
  assert.equal(buttons[1]?.disabled, true);
  assert.equal(buttons[2]?.style, 5, "the link to the original notice stays available");
});

test("old collector cards cannot start a project without the current research revision digest", async () => {
  const calls: string[] = [];
  const vote = { ...contest, id: "unresearched-old-card", guildId: "guild-1", channelId: "feed-1", messageId: "message-1",
    deadlineDate: "2099-01-01", submissionDetails: "아이디어 제안서 제출", voterIds: [], finalized: false,
    createdAt: "2026-12-01T00:00:00.000Z" } as const;
  const interaction = {
    customId: `contest_plan:${vote.id}`, guildId: "guild-1", guild: { channels: { fetch: async () => { calls.push("channel-fetch"); return null; } } },
    user: { id: "owner-1" }, message: { id: "message-1", edit: async () => { calls.push("message-edit"); } }, inGuild: () => true,
    deferUpdate: async () => undefined, followUp: async (message: { content: string }) => { calls.push(message.content); },
  } as never;
  await handleContestPlanButton(interaction, {
    workflow: { store: {} as never, enabled: true, isOwner: () => true }, findVote: async () => vote as never,
    researchPromotionRequired: true, getResearchPromotionDigest: () => "a".repeat(64),
  });
  assert.equal(calls.includes("channel-fetch"), false);
  assert.ok(calls.some((message) => message.includes("revision의 공식자료 조사 결과가 없어")));
});

test("expired contest buttons are rejected server-side before vote, workflow, or schedule side effects", async () => {
  const expiredVote = {
    id: "expired-action-regression", guildId: "guild-1", channelId: "source-1", messageId: "message-1",
    title: "마감된 공모전", url: "https://example.org/notice", deadlineDate: "2000-01-01",
    voterIds: [], finalized: false, createdAt: "2000-01-01T00:00:00.000Z",
  } as const;
  const calls: string[] = [];
  const interaction = (customId: string) => ({
    customId,
    guildId: "guild-1",
    guild: { channels: { fetch: async () => { calls.push("channel-fetch"); return null; } } },
    user: { id: "owner-1" },
    message: { id: "message-1", edit: async () => { calls.push("message-edit"); } },
    inGuild: () => true,
    deferUpdate: async () => { calls.push("defer-update"); },
    deferReply: async () => { calls.push("defer-reply"); },
    followUp: async (message: { content: string }) => { calls.push(`follow-up:${message.content}`); },
    editReply: async (message: string) => { calls.push(`edit-reply:${message}`); },
    reply: async () => { calls.push("reply"); },
  }) as never;
  const findVote = async () => expiredVote as never;

  await handleContestVoteButton(interaction("contest_vote:expired-action-regression"), { findVote });
  await handleContestPlanButton(interaction("contest_plan:expired-action-regression"), {
    workflow: { store: {} as never, enabled: true, isOwner: () => true }, findVote,
  });
  let registerCalls = 0;
  await handleContestApplicationButton(interaction("contest_apply:expired-action-regression"), {
    store: { register: () => { registerCalls += 1; throw new Error("must not register"); } } as never,
    isOwner: () => true,
    findVote,
  });

  assert.equal(registerCalls, 0);
  assert.equal(calls.includes("channel-fetch"), false);
  assert.equal(calls.includes("message-edit"), false);
  assert.ok(calls.some((call) => call.startsWith("follow-up:") && call.includes("마감일이 지났거나")));
  assert.ok(calls.some((call) => call.includes("workflow를 시작하지 않았습니다")));
  assert.ok(calls.some((call) => call.includes("contest_action_held:deadline_passed")));
});

test("stale out-of-scope cards cannot start planning after the policy changes", async () => {
  const blockedContests = [
    { title: "BAGELJAM AI 게임잼", field: "AI·게임 개발", submissionDetails: "게임 프로토타입 제출" },
    { title: "AI 작곡 해커톤", field: "AI·음악", submissionDetails: "음원 파일 제출" },
    { title: "친환경 제품 디자인 공모전", field: "산업디자인", submissionDetails: "시제품 제작과 실물 제출" },
  ];
  const calls: string[] = [];
  const interaction = (customId: string) => ({
    customId, guildId: "guild-1", guild: { channels: { fetch: async () => { calls.push("channel-fetch"); return null; } } },
    user: { id: "owner-1" }, message: { id: "message-1", edit: async () => { calls.push("message-edit"); } },
    inGuild: () => true, deferUpdate: async () => undefined,
    followUp: async (message: { content: string }) => { calls.push(`follow-up:${message.content}`); },
  }) as never;

  for (const [index, details] of blockedContests.entries()) {
    const vote = { id: `old-scope-${index}`, guildId: "guild-1", channelId: "source-1", messageId: "message-1",
      ...details, url: "https://example.org/notice", deadlineDate: "2099-01-01", voterIds: [], finalized: false,
      createdAt: "2026-12-01T00:00:00.000Z" } as const;
    await handleContestPlanButton(interaction(`contest_plan:${vote.id}`), {
      workflow: { store: {} as never, enabled: true, isOwner: () => true }, findVote: async () => vote as never,
    });
  }

  assert.equal(calls.filter((call) => call === "channel-fetch").length, 0, "blocked cards must stop before workspace lookup");
  assert.equal(calls.filter((call) => call === "message-edit").length, 0);
  assert.equal(calls.filter((call) => call.includes("현재 GUINYOON 공모전 범위에 맞지 않아")).length, 3);
});

test("in-scope planning-only ideas pass the contest card scope gate", () => {
  assert.equal(contestPublicationHoldReason({ ...contest, submissionDetails: "아이디어 제안서와 운영 기획서 제출" }, new Date("2026-12-15T00:00:00.000Z")), null);
});

test("safe error diagnostics expose only the error class, never request details", () => {
  const failure = Object.assign(new Error("Authorization: Bearer top-secret"), {
    name: "RequestError",
    headers: { authorization: "Bearer top-secret" },
  });
  assert.equal(safeErrorType(failure), "RequestError");
  assert.equal(safeErrorType(new Error("Authorization: Bearer top-secret")).includes("top-secret"), false);
  assert.equal(safeErrorType("Authorization: Bearer top-secret"), "unknown");
});

function createDependencies(overrides: Partial<ContestPlanningDependencies> = {}) {
  const saved: Array<Record<string, unknown>> = [];
  const prompts: string[] = [];
  const published: string[] = [];
  const dependencies: ContestPlanningDependencies = {
    actorId: "owner-1",
    save: async (updates) => { saved.push(updates); },
    ensureRoom: async () => ({ categoryId: "category-1", ideaChannelId: "idea-1" }),
    generate: async (prompt) => { prompts.push(prompt); return { modelName: "GPT", text: "초안\n다음 행동" }; },
    publish: async (_room, text) => { published.push(text); return "message-1"; },
    ...overrides,
  };
  return { dependencies, saved, prompts, published };
}

test("planning button starts a single durable draft using the official contest facts", async () => {
  const { dependencies, saved, prompts, published } = createDependencies();
  const result = await executeContestPlanning(contest, dependencies);

  assert.equal(result.status, "complete");
  assert.match(prompts[0] ?? "", /청소년 AI 아이디어 공모전/u);
  assert.match(prompts[0] ?? "", /https:\/\/example\.org\/notice\/1/u);
  assert.match(prompts[0] ?? "", /고등학생/u);
  assert.match(prompts[0] ?? "", /모르는 조건은 미확인/u);
  assert.deepEqual(published, ["**공모전 기획 초안 · GPT**\n\n초안\n다음 행동"]);
  assert.equal(saved[0]?.planningStatus, "in_progress");
  assert.equal(saved.at(-1)?.planningStatus, "complete");
  assert.equal(saved.at(-1)?.planningMessageId, "message-1");
});

test("duplicate clicks do not run another plan while it is active or complete", async () => {
  const { dependencies, prompts, published } = createDependencies();
  const active = await executeContestPlanning({ ...contest, planningStatus: "in_progress" }, dependencies);
  const complete = await executeContestPlanning({ ...contest, planningStatus: "complete" }, dependencies);

  assert.equal(active.status, "in_progress");
  assert.equal(complete.status, "complete");
  assert.equal(prompts.length, 0);
  assert.equal(published.length, 0);
});

test("a planning run left active by a server restart becomes retryable after its lease expires", async () => {
  const now = new Date("2026-12-11T03:00:00.000Z");
  const { dependencies, prompts } = createDependencies({ now });
  const result = await executeContestPlanning({
    ...contest,
    planningStatus: "in_progress",
    planningStartedAt: new Date(now.getTime() - 16 * 60_000).toISOString(),
  }, dependencies);
  assert.equal(result.status, "complete");
  assert.equal(prompts.length, 1);
});

test("planning failure is recorded and can be retried", async () => {
  const { dependencies, saved } = createDependencies({ generate: async () => { throw new Error("provider unavailable"); } });
  await assert.rejects(() => executeContestPlanning(contest, dependencies), /provider unavailable/u);
  assert.equal(saved.at(-1)?.planningStatus, "failed");
});

test("existing contest cards with vote controls are detected for button migration", () => {
  assert.equal(hasLegacyContestVoteButton([{ components: [{ customId: "contest_vote:abc123" }] }]), true);
  assert.equal(hasLegacyContestVoteButton([{ components: [{ customId: "contest_plan:abc123" }] }]), false);
});
